const minute = 60_000;

export function durationMinutes(hours, minutes) {
  if (!/^\d+$/.test(hours) || !/^\d+$/.test(minutes)) return null;
  const h = Number(hours);
  const m = Number(minutes);
  const total = h * 60 + m;
  return Number.isSafeInteger(total) && m < 60 && h <= 168 &&
    total >= 1 && total <= 10_080 ? total : null;
}

export function roundPhase(round, now) {
  if (round.deadline === null) return "unset";
  return round.closed || now >= round.deadline ? "closed" : "running";
}

export function countdown(deadline, now) {
  const seconds = Math.max(0, Math.ceil((deadline - now) / 1000));
  const pad = (n) => String(n).padStart(2, "0");
  return pad(Math.floor(seconds / 3600)) + ":" +
    pad(Math.floor(seconds / 60) % 60) + ":" + pad(seconds % 60);
}

export function cutoffPreview(round, action, duration, now) {
  if (action === "clear") return null;
  return (action === "extend" ? round.deadline : now) + duration * minute;
}

const istFormatter = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  year: "numeric",
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
  second: "2-digit",
  hour12: true,
});
export const formatIST = (stamp) => istFormatter.format(stamp) + " IST";