import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { createApp } from "./app.js";
import { demoPlayers, DEMO_SCOPE } from "./demo.js";
import { createReviewStore, validateReview } from "./reviews.js";
import { caseScore, criteria, summarize } from "../shared/cases.js";

const accessCode = "fixture-only-admin-portal-access";
const secret = "fixture-only-session-secret-for-local-tests-00000000";
const fixture = demoPlayers()[0];
const liveScope = "test:event";
const sampleScores = Object.fromEntries(criteria.map((c) => [c.key, c.max]));
test("CTF score uses the same per-case hint deductions; incomplete cases earn zero", () => {
  assert.equal(caseScore({ id: 1, solved: true, hints: 2 }), 310);
  assert.equal(caseScore({ id: 6, solved: true, hints: 3 }), 645);
  assert.equal(caseScore({ id: 4, solved: false, hints: 0 }), 0);
  assert.equal(summarize(fixture).main, 5);
});
test("Review scores are bounded and feedback is validated", () => {
  assert.deepEqual(
    validateReview({ scores: sampleScores, status: "reviewed" }).scores,
    sampleScores,
  );
  assert.throws(() =>
    validateReview({
      scores: { ...sampleScores, viva: 21 },
      status: "reviewed",
    }),
  );
  assert.throws(() =>
    validateReview({
      scores: { ...sampleScores, methodology: "30" },
      status: "reviewed",
    }),
  );
  assert.throws(() => validateReview({ scores: sampleScores, status: "done" }));
});
test("Admin login, protected event data, review persistence and source isolation", async (t) => {
  const db = {
    defaultScope: liveScope,
    scopes: async () => [{ scope: liveScope, entrants: 1 }],
    players: async () => [fixture],
    participantDetails: async (scope, key) =>
      scope === liveScope && key === fixture.key
        ? [
            {
              id: 1,
              notes: "Organizer-only fixture notebook",
              submissions: [
                { value: "fixture-response", at: 123, correct: false },
              ],
            },
          ]
        : null,
  };
  const reviews = createReviewStore();
  const app = createApp({
    database: db,
    reviews,
    accessCode,
    secret,
    serveStatic: false,
  });
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    server.close();
    reviews.close();
  });
  const base = "http://127.0.0.1:" + server.address().port + "/api/";
  let cookie = "";
  async function call(path, body, status = 200) {
    const r = await fetch(base + path, {
      method: body === undefined ? "GET" : "POST",
      headers: { "Content-Type": "application/json", cookie },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    assert.equal(r.status, status, path);
    const set = r.headers.get("set-cookie");
    if (set) cookie = set.split(";")[0];
    return r.json();
  }
  assert.equal((await call("session")).authenticated, false);
  await call("snapshot", undefined, 401);
  await call(
    "participant?source=live&scope=test:event&key=" + fixture.key,
    undefined,
    401,
  );
  await call("reviews", {}, 401);
  await call("login", { code: "incorrect" }, 401);
  await call("login", { code: accessCode });
  assert.ok(cookie.startsWith("tanuki_admin_preview="));
  assert.equal((await call("session")).authenticated, true);
  const live = await call("snapshot?source=live");
  assert.equal(live.scope, liveScope);
  assert.equal(live.players.length, 1);
  assert(!JSON.stringify(live).includes("Organizer-only fixture notebook"));
  const detail = await call(
    "participant?source=live&scope=test:event&key=" + fixture.key,
  );
  assert.equal(detail.details[0].notes, "Organizer-only fixture notebook");
  assert.equal(detail.details[0].submissions[0].value, "fixture-response");
  await call(
    "participant?source=live&scope=other:event&key=" + fixture.key,
    undefined,
    404,
  );
  const demo = await call("snapshot?source=demo");
  assert.equal(demo.scope, DEMO_SCOPE);
  assert.ok(demo.players.length > 10);
  const p = demo.players[0],
    c = p.cases.find((c) => c.reportFiled);
  const sample = await call(
    "participant?source=demo&scope=" + DEMO_SCOPE + "&key=" + p.key,
  );
  assert.equal(sample.details.length, 6);
  assert.ok(sample.details[0].submissions.length);
  const payload = {
    source: "demo",
    scope: DEMO_SCOPE,
    key: p.key,
    caseId: c.id,
    scores: sampleScores,
    status: "reviewed",
    notes: "Fixture review",
    viva: "Fixture viva",
    followUp: false,
  };
  const saved = await call("reviews", payload);
  assert.equal(saved.review.status, "reviewed");
  assert.equal(
    (await call("snapshot?source=demo")).reviews.find(
      (r) => r.participant === p.key && r.caseId === c.id,
    ).notes,
    payload.notes,
  );
  assert.equal((await call("snapshot?source=live")).reviews.length, 0);
  await call("reviews", { ...payload, key: "unknown" }, 404);
  await call(
    "reviews",
    { ...payload, scores: { ...sampleScores, viva: 999 } },
    400,
  );
  await call("logout", {});
  assert.equal((await call("session")).authenticated, false);
});
