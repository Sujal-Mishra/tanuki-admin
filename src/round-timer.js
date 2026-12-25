const istOffset = 330 * 60_000;
const maxAhead = 7 * 24 * 60 * 60_000;

// Native date/time fields are calendar values, not device-local timestamps.
// Indian Standard Time is UTC+05:30 and has no seasonal clock changes.
export function deadlineFromIST(date, time) {
  if (!/^\d{4}-\d\d-\d\d$/.test(date) || !/^\d\d:\d\d$/.test(time)) return null;
  const [year, month, day] = date.split("-").map(Number);
  const [hour, minute] = time.split(":").map(Number);
  if (year < 1000 || month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59) return null;
  const stamp = Date.UTC(year, month - 1, day, hour, minute);
  const actual = new Date(stamp);
  if (actual.getUTCFullYear() !== year || actual.getUTCMonth() !== month - 1 || actual.getUTCDate() !== day ||
      actual.getUTCHours() !== hour || actual.getUTCMinutes() !== minute) return null;
  return stamp - istOffset;
}

export function fieldsFromDeadline(stamp) {
  if (stamp === null) return { date: "", time: "" };
  const iso = new Date(stamp + istOffset).toISOString();
  return { date: iso.slice(0, 10), time: iso.slice(11, 16) };
}

export function deadlineError(stamp, now) {
  if (stamp === null) return "Choose a valid date and time.";
  if (!Number.isFinite(now) || stamp <= now) return "Choose a future deadline.";
  if (stamp - now > maxAhead) return "Choose a deadline within the next 7 days.";
  return "";
}

const formatMinute = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata", year: "numeric", month: "short", day: "numeric",
  hour: "numeric", minute: "2-digit", hour12: true,
});
const formatSecond = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata", year: "numeric", month: "short", day: "numeric",
  hour: "numeric", minute: "2-digit", second: "2-digit", hour12: true,
});
export const formatIST = (stamp) => (stamp % 60_000 === 0 ? formatMinute : formatSecond).format(stamp) + " IST";