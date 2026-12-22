import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes, createHash } from "node:crypto";
import fs from "node:fs";
import pg from "pg";
import { provisionAdminRole } from "../scripts/admin-schema.js";
import { createPostgresAdminStore } from "./postgres-reviews.js";
import { createDatabase } from "./database.js";
import { createApp } from "./app.js";
import { rewrittenAdminUrl } from "./admin-route.js";
import { once } from "node:events";

test("Admin Vercel rewrite preserves query strings", () => {
  assert.equal(
    rewrittenAdminUrl(
      "/api/admin?route=participant&source=live&scope=x%3Aevent&key=test",
    ),
    "/api/participant?source=live&scope=x%3Aevent&key=test",
  );
  assert.equal(
    rewrittenAdminUrl("/api/admin?route=../x"),
    "/api/admin?route=../x",
  );
});

test(
  "Restricted Postgres projections, durable grading, rate limiting and organizer login",
  { skip: !process.env.TEST_DATABASE_URL },
  async (t) => {
    const ownerUrl = new URL(process.env.TEST_DATABASE_URL);
    const owner = new pg.Client({ connectionString: ownerUrl.toString() });
    await owner.connect();
    t.after(() => owner.end());
    await owner.query(
      "CREATE TABLE IF NOT EXISTS public.tanuki_players(scope text NOT NULL,token text NOT NULL,data jsonb NOT NULL,PRIMARY KEY(scope,token))",
    );
    const role = "tanuki_admin_app_" + randomBytes(6).toString("hex"),
      password = randomBytes(32).toString("base64url");
    await provisionAdminRole(owner, role, password);
    const scope = "admin-test-" + randomBytes(4).toString("hex") + ":event-google";
    const token = randomBytes(32).toString("hex");
    await owner.query(
      "INSERT INTO public.tanuki_players(scope,token,data) VALUES($1,$2,$3)",
      [
        scope,
        token,
        {
          id: "FIXTURE",
          name: "Fixture investigator",
          organizerGoogleName: "Fixture Verified Name",
          start: Date.now(),
          cases: [
            {
              attempts: 1,
              solved: Date.now(),
              hints: [],
              notes: "Private fixture note",
              flagSubmissions: [
                { value: "fixture-flag", correct: true, at: Date.now() },
              ],
              link: "https://docs.google.com/document/d/fixture/edit",
              filed: Date.now(),
            },
          ],
        },
      ],
    );
    const userUrl = new URL(ownerUrl);
    userUrl.username = role;
    userUrl.password = password;
    const pool = new pg.Pool({ connectionString: userUrl.toString(), max: 2 });
    t.after(() => pool.end());
    const db = createDatabase(userUrl.toString(), scope, {
      restricted: true,
      pool,
    });
    const store = createPostgresAdminStore(pool);
    const players = await db.players(scope);
    assert.equal(players.length, 1);
    assert.equal(players[0].main, 1);
    assert.equal(players[0].studentName, undefined);
    assert.equal((await db.players(scope, { verifiedNames: true }))[0].studentName,
      "Fixture Verified Name");
    assert.equal(players[0].cases[0].notes, undefined);
    assert.equal(
      (await db.participantDetails(scope, players[0].key))[0].notes,
      "Private fixture note",
    );
    await assert.rejects(
      () => pool.query("SELECT data FROM public.tanuki_players"),
      (error) => error.code === "42501",
    );
    await assert.rejects(
      () =>
        pool.query(
          "UPDATE public.tanuki_players SET data='{}'::jsonb WHERE false",
        ),
      (error) => error.code === "42501",
    );
    const code = "fixture-admin-access-code-12345";
    const observer = "fixture-observer-access-12345";
    const app = createApp({
      database: db,
      reviews: store,
      accounts: [
        {
          id: "fixture-admin",
          name: "Fixture admin",
          role: "admin",
          codeHash: createHash("sha256").update(code).digest("hex"),
        },
        {
          id: "fixture-observer",
          name: "Fixture observer",
          role: "observer",
          codeHash: createHash("sha256").update(observer).digest("hex"),
        },
      ],
      secret: "fixture-only-session-secret-1234567890",
      serveStatic: false,
    });
    const server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
    t.after(() => server.close());
    const base = "http://127.0.0.1:" + server.address().port + "/api/";
    const request = async (path, body, cookie = "") => {
      const r = await fetch(base + path, {
        method: body ? "POST" : "GET",
        headers: { "content-type": "application/json", cookie },
        body: body ? JSON.stringify(body) : undefined,
      });
      return {
        status: r.status,
        body: await r.json(),
        cookie: r.headers.get("set-cookie")?.split(";")[0],
      };
    };
    assert.equal((await request("snapshot")).status, 401);
    const member = await request("login", { code });
    assert.equal(member.status, 200);
    const key = players[0].key;
    const payload = {
      source: "live",
      scope,
      key,
      caseId: 1,
      status: "reviewed",
      scores: { methodology: 28, understanding: 25, evidence: 18, viva: 19 },
      notes: "Fixture only",
      viva: "",
      followUp: false,
    };
    const saved = await request("reviews", payload, member.cookie);
    assert.equal(saved.status, 200);
    assert.equal(
      (await createPostgresAdminStore(pool).list(scope))[0].reviewedBy,
      "fixture-admin",
    );
    const watcher = await request("login", { code: observer });
    assert.equal(watcher.status, 200);
    const limited = await request(
      "snapshot?source=live&scope=" + scope,
      undefined,
      watcher.cookie,
    );
    assert.equal(limited.body.players[0].cases[0].reportUrl, null);
    assert.equal(limited.body.players[0].studentName, undefined);
    assert.equal(limited.body.reviews.length, 0);
    assert.equal(
      (
        await request(
          "participant?source=live&scope=" + scope + "&key=" + key,
          undefined,
          watcher.cookie,
        )
      ).status,
      403,
    );
    assert.equal(
      (await request("reviews", payload, watcher.cookie)).status,
      403,
    );
    const throttleKey = randomBytes(32).toString("hex");
    for (let i = 0; i < 8; i++)
      assert.equal(await store.consumeLogin(throttleKey), true);
    assert.equal(
      await createPostgresAdminStore(pool).consumeLogin(throttleKey),
      false,
    );
    await store.clearLogin(throttleKey);
    assert.equal(await store.consumeLogin(throttleKey), true);
  },
);
