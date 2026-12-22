export const participantLabel = (player) => player.studentName || player.name;
const fold = (value) => String(value ?? "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
export function matchParticipant(player, value) {
  return fold([player.studentName, player.name, player.id].filter(Boolean).join(" "))
    .includes(fold(value.trim()));
}
export function scopeLabel(scope) {
  const [round = "Event", audience] = (scope || "Event").split(":");
  const title = round.replace(/[-_]/g, " ").replace(/^./, (first) => first.toUpperCase());
  if (audience === "event-google") return title + " · Google";
  if (audience === "event") return title + " · Invite";
  return title;
}
