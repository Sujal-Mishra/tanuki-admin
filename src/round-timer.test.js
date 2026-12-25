import assert from "node:assert/strict";
import test from "node:test";
import { countdown, cutoffPreview, durationMinutes, formatIST, roundPhase } from "./round-timer.js";

test("duration is a bounded whole number of minutes", () => {
  assert.equal(durationMinutes("2", "30"), 150);
  assert.equal(durationMinutes("0", "1"), 1);
  assert.equal(durationMinutes("168", "0"), 10080);
  for (const input of [["0", "0"], ["1", "60"], ["168", "1"], ["-1", "0"], ["1.5", "0"], ["1e2", "0"], ["", "1"]]) {
    assert.equal(durationMinutes(...input), null);
  }
});
test("round cutoff and countdown respect the server clock", () => {
  assert.equal(roundPhase({ deadline: null, closed: false }, 100), "unset");
  assert.equal(roundPhase({ deadline: 200, closed: false }, 199), "running");
  assert.equal(roundPhase({ deadline: 200, closed: false }, 200), "closed");
  assert.equal(roundPhase({ deadline: 200, closed: true }, 199), "closed");
  assert.equal(countdown(3600001, 0), "01:00:01");
  assert.equal(countdown(1000, 2000), "00:00:00");
  assert.equal(countdown(604800000, 0), "168:00:00");
});
test("start, extend, reopen and clear previews use the correct reference", () => {
  const round = { deadline: 100000 };
  assert.equal(cutoffPreview(round, "start", 1, 2000), 62000);
  assert.equal(cutoffPreview(round, "reopen", 1, 120000), 180000);
  assert.equal(cutoffPreview(round, "extend", 1, 2000), 160000);
  assert.equal(cutoffPreview(round, "clear", null, 0), null);
  assert.match(formatIST(Date.parse("2026-12-22T18:30:00Z")), /23 Dec 2026.*12:00:00 am.*IST/i);
});