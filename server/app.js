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

const cookieName = "tanuki_admin_preview";
const digest = (value) => createHash("sha256").update(value).digest();
const equal = (a, b) => timingSafeEqual(digest(a), digest(b));
const sessionDuration = 8 * 3600000;

export function createApp({
  database,
  reviews,
  accessCode,
  secret,
  secure = false,
  serveStatic = true,
}) {
  if (!accessCode || accessCode.length < 16 || !secret || secret.length < 32)
    throw new Error(
      "Configure a strong administrator access code and session secret.",
    );
  const app = express();
  app.disable("x-powered-by");
  const signature = (value) =>
    createHmac("sha256", secret).update(value).digest("base64url");
  const cookieOptions = {
    httpOnly: true,
    secure,
    sameSite: "strict",
    path: "/",
  };
  const auth = (req) => {
    const token = req.headers.cookie
      ?.split(";")
      .map((s) => s.trim())
      .find((s) => s.startsWith(cookieName + "="))
      ?.slice(cookieName.length + 1);
    if (!token || token.length > 200) return false;
    const [expires, nonce, sig, more] = token.split(".");
    if (
      more ||
      !expires ||
      !nonce ||
      !sig ||
      !/^\d+$/.test(expires) ||
      Number(expires) < Date.now()
    )
      return false;
    return equal(signature(expires + "." + nonce), sig);
  };
  const attempts = new Map();
  app.use((req, res, next) => {
    res.set("X-Content-Type-Options", "nosniff");
    res.set("Referrer-Policy", "no-referrer");
    res.set(
      "Content-Security-Policy",
      "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
    );
    next();
  });
  app.use("/api", express.json({ limit: "24kb" }), (req, res, next) => {
    res.set("Cache-Control", "private, no-store");
    if (
      req.method !== "GET" &&
      (!req.is("application/json") ||
        req.get("sec-fetch-site") === "cross-site")
    )
      return res.status(403).json({ error: "Request not accepted." });
    const origin = req.get("origin");
    if (
      req.method !== "GET" &&
      origin &&
      origin !== (secure ? "https://" : "http://") + req.get("host")
    )
      return res.status(403).json({ error: "Request not accepted." });
    next();
  });
  app.get("/api/session", (req, res) => res.json({ authenticated: auth(req) }));
  app.post("/api/login", (req, res) => {
    const key = req.ip;
    const now = Date.now();
    for (const [ip, record] of attempts)
      if (record.until < now) attempts.delete(ip);
    let record = attempts.get(key);
    if (!record) {
      record = { count: 0, until: now + 15 * 60000 };
      attempts.set(key, record);
    }
    if (record.count >= 8)
      return res
        .status(429)
        .json({ error: "Too many attempts. Try again in 15 minutes." });
    if (
      typeof req.body?.code !== "string" ||
      !equal(req.body.code, accessCode)
    ) {
      record.count++;
      return res
        .status(401)
        .json({ error: "Check your administrator access code." });
    }
    attempts.delete(key);
    const payload =
      now + sessionDuration + "." + randomBytes(18).toString("base64url");
    res.cookie(cookieName, payload + "." + signature(payload), {
      ...cookieOptions,
      maxAge: sessionDuration,
    });
    res.json({ authenticated: true });
  });
  app.use("/api", (req, res, next) =>
    auth(req)
      ? next()
      : res.status(401).json({ error: "Sign in to the admin portal." }),
  );
  app.post("/api/logout", (_, res) =>
    res.clearCookie(cookieName, cookieOptions).json({ ok: true }),
  );
  async function data(source, scope) {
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
      players: await database.players(selected),
    };
  }
  app.get("/api/snapshot", async (req, res) => {
    try {
      const source = req.query.source || "live";
      const result = await data(source, req.query.scope);
      const saved = reviews.list(result.scope);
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
        source,
        reviews: combined,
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
      res
        .status(503)
        .json({
          error: "Could not retrieve the participant's notebook and responses.",
        });
    }
  });
  app.post("/api/reviews", async (req, res) => {
    const body = req.body;
    try {
      const review = validateReview(body);
      if (
        !Number.isInteger(body.caseId) ||
        body.caseId < 1 ||
        body.caseId > 6 ||
        typeof body.key !== "string"
      )
        return res.status(400).json({ error: "Invalid participant or case." });
      const result = await data(body.source, body.scope);
      const player = result.players.find((player) => player.key === body.key);
      if (!player)
        return res.status(404).json({ error: "Participant not found." });
      if (!player.cases[body.caseId - 1]?.reportFiled)
        return res.status(400).json({
          error: "A submitted report is required to grade this case.",
        });
      res.json({
        review: reviews.put(result.scope, player.key, body.caseId, review),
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
