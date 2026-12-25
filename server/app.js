import express from "express";
import {
  createHash,
  createHmac,
  timingSafeEqual,
  randomBytes,
} from "node:crypto";
import {
  demoPlayers,
  demoReviews,
  demoParticipantDetails,
  DEMO_SCOPE,
} from "./demo.js";
import { validateReview } from "./reviews.js";
import { createAdminGoogle } from "./admin-google.js";
import { canonicalEmail } from "./staff.js";
import { normalizeParticipantEmail } from "./enrollment.js";
import { catalogForScope } from "../shared/cases.js";

const digest = (value) => createHash("sha256").update(value).digest();
const equal = (a, b) => timingSafeEqual(digest(a), digest(b));
const sessionDuration = 8 * 3600000;
const roles = ["admin", "reviewer", "observer"];

function configuredAccounts(accounts, accessCode) {
  const values =
    accounts ??
    (typeof accessCode === "string" && accessCode.length >= 16
      ? [
          {
            id: "local-organizer",
            name: "Organizer",
            role: "admin",
            codeHash: digest(accessCode).toString("hex"),
          },
        ]
      : []);
  if (
    !Array.isArray(values) ||
    !values.length ||
    values.some(
      (account) =>
        !account ||
        typeof account.id !== "string" ||
        !/^[a-z0-9_-]{1,48}$/i.test(account.id) ||
        typeof account.name !== "string" ||
        !account.name.trim() ||
        account.name.length > 64 ||
        !roles.includes(account.role) ||
        typeof account.codeHash !== "string" ||
        !/^[a-f0-9]{64}$/.test(account.codeHash),
    ) ||
    new Set(values.map((account) => account.id)).size !== values.length ||
    new Set(values.map((account) => account.codeHash)).size !== values.length
  ) {
    throw new Error("Configure distinct administrator accounts.");
  }
  return values;
}

export function createApp({
  database,
  reviews,
  accessCode,
  accounts,
  secret,
  secure = false,
  serveStatic = true,
  google, staff, googleFetcher, healthToken, enrollment,
}) {
  if (!secret || secret.length < 32)
    throw new Error(
      "Configure a strong administrator access code and session secret.",
    );
  const app = express();
  if (google && (!secure || !staff || accounts || accessCode)) throw Error("Google administrator mode requires HTTPS and a private staff store only.");
  const operators = google ? [] : configuredAccounts(accounts, accessCode);
  const googleAuth = google && createAdminGoogle(google, secret, staff, {fetcher:googleFetcher});
  const cookieName = secure ? "__Host-tanuki-admin" : "tanuki_admin_preview";
  app.disable("x-powered-by");
  const signature = (value) =>
    createHmac("sha256", secret).update(value).digest("base64url");
  const cookieOptions = {
    httpOnly: true,
    secure,
    sameSite: "strict",
    path: "/",
  };
  const auth = async (req) => {
    if(googleAuth) return googleAuth.session(req);
    const token = req.headers.cookie
      ?.split(";")
      .map((s) => s.trim())
      .find((s) => s.startsWith(cookieName + "="))
      ?.slice(cookieName.length + 1);
    if (!token || token.length > 200) return false;
    const [expires, id, nonce, sig, more] = token.split(".");
    if (
      more ||
      !expires ||
      !id ||
      !nonce ||
      !sig ||
      !/^\d+$/.test(expires) ||
      Number(expires) < Date.now()
    )
      return false;
    return equal(signature(expires + "." + id + "." + nonce), sig)
      ? operators.find((account) => account.id === id) || false
      : false;
  };
  const attempts = new Map();
  function session(account) {
    return account
      ? {
          authenticated: true,
          name: account.name,
          role: account.role,
          hosted: secure,
          auth: googleAuth ? "google" : "code",
        }
      : { authenticated: false, hosted: secure, auth: googleAuth ? "google" : "code" };
  }
  app.use((req, res, next) => {
    res.set("X-Content-Type-Options", "nosniff");
    res.set("Referrer-Policy", "no-referrer");
    res.set("X-Frame-Options", "DENY");
    res.set("Cross-Origin-Resource-Policy", "same-origin");
    res.set("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
    if (secure) res.set("Strict-Transport-Security", "max-age=31536000");
    res.set(
      "Content-Security-Policy",
      "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
    );
    next();
  });
  if(googleAuth&&typeof healthToken==="string"&&healthToken.length>=43){
    app.get("/api/round2-ready",async(req,res)=>{
      res.set("Cache-Control","private,no-store");
      if(!equal(req.get("authorization")??"","Bearer "+healthToken))return res.sendStatus(404);
      try{
        const scopes=await database.scopes(),round=await database.timer();
        const active=scopes.some(x=>x.scope===database.defaultScope&&!x.unavailable);
        const histories=scopes.filter(x=>x.scope!==database.defaultScope&&!x.unavailable).length;
        const brokerReady=!google.broker||await staff.brokerReady();
        const enrollmentReady=!!enrollment&&await enrollment.ready();
        const ready=active&&histories>=2&&brokerReady&&(!enrollment||enrollmentReady);
        return res.status(ready?200:503).json({ready,active,historicalRounds:histories,brokerReady,enrollmentReady,deadlineSet:round.deadline!==null});
      }catch{return res.status(503).json({ready:false});}
    });
  }
  googleAuth?.mount(app);
  app.use("/api", (req, res, next) => {
    if(googleAuth && req.get("host") !== new URL(google.origin).host) return res.status(400).json({error:"Invalid administrator origin."});
    res.set("Cache-Control", "private, no-store");
    const site = req.get("sec-fetch-site");
    if ((site && !["same-origin","none"].includes(site)) ||
        !["GET","HEAD","POST"].includes(req.method) ||
        (req.method === "POST" && (!req.is("application/json") || site === "none")))
      return res.status(403).json({ error: "Request not accepted." });
    const origin = req.get("origin");
    if (
      origin &&
      origin !== (secure ? "https://" : "http://") + req.get("host")
    )
      return res.status(403).json({ error: "Request not accepted." });
    next();
  }, express.json({limit:"24kb",inflate:false}), (req,res,next)=> {
    if(req.method==="POST" && (!req.body || typeof req.body!=="object" || Array.isArray(req.body))) return res.status(400).json({error:"Expected a JSON object."});
    next();
  });
  app.get("/api/session", async (req, res) => {
    const account = await auth(req);
    if(!account && googleAuth) googleAuth.clearSession(res);
    res.json(session(account));
  });
  app.post("/api/login", async (req, res) => {
    if(googleAuth) return res.status(403).json({error:"Use Google sign-in."});
    const ip = secure
      ? req.get("x-forwarded-for")?.split(",")[0]?.trim() || req.ip
      : req.ip;
    const key = createHmac("sha256", secret)
      .update("login:" + (ip || "unknown"))
      .digest("hex");
    const now = Date.now();
    let allowed;
    if (reviews.consumeLogin) {
      allowed = await reviews.consumeLogin(key);
    } else {
      for (const [id, record] of attempts)
        if (record.until < now) attempts.delete(id);
      let record = attempts.get(key);
      if (!record) {
        record = { count: 0, until: now + 15 * 60000 };
        attempts.set(key, record);
      }
      allowed = ++record.count <= 8;
    }
    if (!allowed)
      return res
        .status(429)
        .json({ error: "Too many attempts. Try again in 15 minutes." });
    const code =
      typeof req.body?.code === "string" && req.body.code.length <= 256
        ? req.body.code
        : "";
    const hash = digest(code);
    let account;
    for (const operator of operators) {
      if (timingSafeEqual(hash, Buffer.from(operator.codeHash, "hex")))
        account = operator;
    }
    if (!account) {
      return res
        .status(401)
        .json({ error: "Check your administrator access code." });
    }
    if (reviews.clearLogin) await reviews.clearLogin(key);
    else attempts.delete(key);
    const payload =
      now +
      sessionDuration +
      "." +
      account.id +
      "." +
      randomBytes(18).toString("base64url");
    res.cookie(cookieName, payload + "." + signature(payload), {
      ...cookieOptions,
      maxAge: sessionDuration,
    });
    res.json(session(account));
  });
  app.use("/api", async (req, res, next) => {
    req.admin = await auth(req);
    if(!req.admin && googleAuth) googleAuth.clearSession(res);
    return req.admin
      ? next()
      : res.status(401).json({ error: "Sign in to the admin portal." });
  });
  app.post("/api/logout", async (req, res) => {
    if(googleAuth){
      try{await googleAuth.logout(req,res);}
      catch{return res.status(503).json({error:"Sign-out is temporarily unavailable. Try again."});}
    }
    else res.clearCookie(cookieName,cookieOptions);
    res.json({ok:true});
  });
  if(googleAuth){
    app.post("/api/enrollment",async(req,res)=>{
      if(req.admin.role!=="superadmin")return res.status(403).json({error:"Only the super administrator can enroll participants."});
      if(!enrollment)return res.status(503).json({error:"Participant enrollment is not configured."});
      const email=normalizeParticipantEmail(req.body.email),action=req.body.action;
      if(!email||!["enroll","status"].includes(action)||Object.keys(req.body).some(k=>!["email","action"].includes(k)))
        return res.status(400).json({error:"Enter a valid VIT student email and action."});
      try{return res.json(await enrollment.check(req.admin,email,action==="enroll"));}
      catch(error){
        if(error.code==="42501")return res.status(403).json({error:"Only the super administrator can enroll participants."});
        if(error.code==="23514")return res.status(409).json({error:"This email has staff access, not competitive access."});
        return res.status(503).json({error:"Enrollment is temporarily unavailable. Try again."});
      }
    });
    function staffError(error,res){
      return res.status(error.code==="42501"?403:error.code==="22023"?400:503)
        .json({error:error.code==="42501"?"Only the super administrator can manage staff.":
          error.code==="22023"?"Invalid administrator email or state.":"Administrator access is temporarily unavailable."});
    }
    app.get("/api/staff",async(req,res)=>{
      if(req.admin.role!=="superadmin")return res.status(403).json({error:"Only the super administrator can manage staff."});
      try{return res.json({members:await staff.list(req.admin)});}catch(error){return staffError(error,res);}
    });
    app.post("/api/staff",async(req,res)=>{
      if(req.admin.role!=="superadmin")return res.status(403).json({error:"Only the super administrator can manage staff."});
      const email=canonicalEmail(req.body.email),active=req.body.active;
      if(!email||typeof active!=="boolean"||Object.keys(req.body).some(k=>!["email","active"].includes(k)))
        return res.status(400).json({error:"Enter a valid Google email address and access state."});
      try{
        const member=await staff.set(req.admin,email,active);
        return member?res.json({member}):res.status(404).json({error:"Administrator not found."});
      }catch(error){return staffError(error,res);}
    });
  }
  async function data(source, scope, verifiedNames = false) {
    if (source === "demo")
      return {
        scope: DEMO_SCOPE,
        players: demoPlayers(),
        scopes: [{ scope: DEMO_SCOPE, entrants: demoPlayers().length }],
      };
    if (source !== "live") throw new Error("Invalid data source");
    const scopes = await database.scopes();
    const selected = scope || database.defaultScope;
    if (!scopes.some((item) => item.scope === selected))
      throw new Error("Unknown event scope");
    return {
      scope: selected,
      scopes,
      players: await database.players(selected, { verifiedNames }),
    };
  }
  app.get("/api/timer", async (req, res) => {
    try {
      // Timer is always for the server-configured live round, not the demo
      // or another requested event. Reads reveal only time/status.
      const scope = database.defaultScope;
      if (req.query.scope !== undefined && req.query.scope !== scope)
        return res.status(400).json({ error: "Invalid timer round." });
      res.json({ scope, round: await database.timer() });
    } catch (error) {
      console.error("Round timer read failed:", error.code || error.name);
      res.status(503).json({ error: "The round timer is currently unavailable." });
    }
  });
  app.post("/api/timer", async (req, res) => {
    if (!["admin","superadmin"].includes(req.admin.role))
      return res.status(403).json({ error: "Only an administrator can change the round timer." });
    const { scope, expectedRevision, action, durationMinutes, deadline } = req.body || {};
    const validAbsolute = action === "set_deadline" && durationMinutes === undefined &&
      Number.isSafeInteger(deadline) && deadline > 0 && deadline <= 253402300799999 && deadline % 60000 === 0;
    const validLegacy = deadline === undefined && ["start","extend","reopen","clear"].includes(action) &&
      (action === "clear" ? durationMinutes === undefined :
        Number.isInteger(durationMinutes) && durationMinutes >= 1 && durationMinutes <= 10080);
    if (scope !== database.defaultScope || !Number.isInteger(expectedRevision) ||
        expectedRevision < 0 || expectedRevision > 2147483647 || !(validAbsolute || validLegacy))
      return res.status(400).json({ error: "Invalid timer round, revision or deadline." });
    try {
      const { round, conflict } = await database.changeTimer({ expectedRevision, action, durationMinutes, deadline });
      if (conflict)
        return res.status(conflict === "DEADLINE_PAST" ? 400 : 409).json({
          error: conflict === "DEADLINE_PAST" ? "Choose a deadline in the future." :
            conflict === "DEADLINE_LIMIT" ? "The deadline cannot exceed seven days from now." :
            "The round changed or this action no longer applies. Review the new deadline and save again.",
          code: conflict, scope, round,
        });
      res.json({ scope, round });
    } catch (error) {
      console.error("Round timer change failed:", error.code || error.name);
      res.status(503).json({ error: "Could not change the round timer." });
    }
  });
  app.get("/api/snapshot", async (req, res) => {
    try {
      const source = req.query.source || "live";
      const observer = req.admin.role === "observer";
      const result = await data(source, req.query.scope, !observer);
      const saved = await reviews.list(result.scope);
      const combined =
        source === "demo"
          ? [
              ...demoReviews().filter(
                (sample) =>
                  !saved.some(
                    (entry) =>
                      entry.participant === sample.participant &&
                      entry.caseId === sample.caseId,
                  ),
              ),
              ...saved,
            ]
          : saved;
      res.json({
        ...result,
        players: observer
          ? result.players.map(({ studentName: _privateName, ...player }) => ({
              ...player,
              cases: player.cases.map((record) => ({
                ...record,
                reportUrl: null,
                instanceId: null,
              })),
            }))
          : result.players,
        source,
        activeScope: database.defaultScope,
        reviews: observer ? [] : combined,
        refreshedAt: Date.now(),
      });
    } catch (error) {
      console.error("Snapshot failed:", error.code || error.name);
      res.status(503).json({
        error:
          "Could not load event data. Check the database connection or try again.",
      });
    }
  });
  app.get("/api/participant", async (req, res) => {
    if (req.admin.role === "observer")
      return res
        .status(403)
        .json({
          error:
            "Observer access does not include private participant answers and notes.",
        });
    const { source, scope, key } = req.query;
    if (
      typeof key !== "string" ||
      !["demo", "live"].includes(source) ||
      typeof scope !== "string"
    ) {
      return res.status(400).json({ error: "Invalid participant request." });
    }
    try {
      const details =
        source === "demo"
          ? scope === DEMO_SCOPE
            ? demoParticipantDetails(key)
            : null
          : await database.participantDetails(scope, key);
      if (!details)
        return res.status(404).json({ error: "Participant not found." });
      res.json({ details });
    } catch (error) {
      console.error("Participant detail failed:", error.code || error.name);
      res.status(503).json({
        error: "Could not retrieve the participant's notebook and responses.",
      });
    }
  });
  app.post("/api/reviews", async (req, res) => {
    if (req.admin.role === "observer")
      return res
        .status(403)
        .json({ error: "Observer access does not include evaluations." });
    const body = req.body;
    if (googleAuth && (body.source !== "live" || body.scope !== database.defaultScope))
      return res.status(403).json({error:"Historical rounds are read-only."});
    try {
      const review = validateReview(body);
      if (
        !Number.isInteger(body.caseId) ||
        body.caseId < 1 ||
        body.caseId > 10 ||
        typeof body.key !== "string"
      )
        return res.status(400).json({ error: "Invalid participant or case." });
      const result = await data(body.source, body.scope);
      const player = result.players.find((player) => player.key === body.key);
      if (!player)
        return res.status(404).json({ error: "Participant not found." });
      if (body.caseId > catalogForScope(result.scope).length)
        return res.status(400).json({error:"Case does not belong to this round."});
      if (!player.cases[body.caseId - 1]?.reportFiled)
        return res.status(400).json({
          error: "A submitted report is required to grade this case.",
        });
      res.json({
        review: await reviews.put(
          result.scope,
          player.key,
          body.caseId,
          review,
          req.admin.id,
        ),
      });
    } catch (error) {
      res
        .status(400)
        .json({ error: error.message || "Could not save review." });
    }
  });
  app.use("/api", (_, res) =>
    res.status(404).json({ error: "Unknown request." }),
  );
  if (serveStatic) app.use(express.static("dist", { index: "index.html" }));
  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    res.status(500).json({ error: "The request could not be completed." });
  });
  return app;
}
