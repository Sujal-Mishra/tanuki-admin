import assert from "node:assert/strict";
import test from "node:test";
import { deadlineFromIST, fieldsFromDeadline, deadlineError, formatIST } from "./round-timer.js";

test("IST selection is independent of device time zone, exact to a minute", () => {
  for (const zone of ["America/Los_Angeles", "UTC", "Asia/Kolkata", "Pacific/Auckland"]) {
    process.env.TZ = zone;
    assert.equal(deadlineFromIST("2026-12-23", "00:00"), Date.parse("2026-12-22T18:30:00Z"));
    assert.equal(deadlineFromIST("2026-12-23", "23:59"), Date.parse("2026-12-23T18:29:00Z"));
    assert.deepEqual(fieldsFromDeadline(Date.parse("2026-12-22T18:30:00Z")), { date: "2026-12-23", time: "00:00" });
    assert.match(formatIST(Date.parse("2026-12-22T18:30:00Z")), /23 Dec 2026.*12:00 am.*IST/i);
  }
  assert.deepEqual(fieldsFromDeadline(null), { date: "", time: "" });
});
test("invalid dates and time rollover are rejected", () => {
  for (const value of [
    ["2027-02-29", "12:30"], ["2026-02-30", "09:00"], ["2026-13-01", "09:00"],
    ["2026-12-00", "00:00"], ["2026-12-01", "24:00"], ["2026-12-01", "12:60"],
    ["2026-12-01", "12:00:01"], ["2026-1-01", "12:00"], ["", "12:00"],
    ["2026-12-01", ""], ["0001-01-01", "12:00"],
  ]) assert.equal(deadlineFromIST(...value), null, value.join(" "));
  assert.equal(deadlineFromIST("2028-02-29", "12:30"), Date.parse("2028-02-29T07:00:00Z"));
});
test("server-clock past and seven-day horizons are enforced", () => {
  const now = Date.parse("2026-12-22T18:30:00Z");
  assert.ok(deadlineError(null, now));
  assert.ok(deadlineError(now - 60_000, now));
  assert.ok(deadlineError(now, now));
  assert.equal(deadlineError(now + 60_000, now), "");
  assert.equal(deadlineError(now + 7 * 86400000, now), "");
  assert.ok(deadlineError(now + 7 * 86400000 + 60_000, now));
});