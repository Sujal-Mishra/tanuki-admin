export const cases = [
  {
    id: 1,
    title: "The Capybara Conspiracy",
    short: "Capybara",
    category: "Image forensics",
    points: 350,
    costs: [15, 25, 35],
  },
  {
    id: 2,
    title: "Nothing to See Here",
    short: "Cat portrait",
    category: "Image forensics",
    points: 250,
    costs: [15, 20, 35],
  },
  {
    id: 3,
    title: "Flight Unknown",
    short: "Flight",
    category: "OSINT",
    points: 250,
    costs: [15, 20, 30],
  },
  {
    id: 4,
    title: "The Silent Transmission",
    short: "Transmission",
    category: "Network forensics",
    points: 250,
    costs: [15, 25, 35],
  },
  {
    id: 5,
    title: "A Frequency Beyond Silence",
    short: "Frequency",
    category: "Audio forensics",
    points: 200,
    costs: [10, 20, 30],
  },
  {
    id: 6,
    title: "The Final Case",
    short: "Finale",
    category: "Multi-stage",
    points: 750,
    costs: [20, 35, 50],
  },
];
export const expandedCases = [
  ...cases.slice(0, 5),
  { ...cases[5], costs: [], category: "Assigned incident" },
  { id: 7, title: "Afterimage", short: "Afterimage", category: "Witness desk", points: 1000, costs: [], actionsLimit: 13 },
  { id: 8, title: "Carbon Copy", short: "Carbon", category: "Recorder experiment", points: 1250, costs: [], actionsLimit: 25 },
  { id: 9, title: "The Last Veto", short: "Last Veto", category: "Review board", points: 1500, costs: [], actionsLimit: 5 },
  { id: 10, documentNumber: 13, title: "The Butterfly Effect", short: "Butterfly", category: "Replay room", points: 2500, costs: [], actionsLimit: 15 },
];
export const isExpandedScope = (scope) => /-stage2:event-google$/.test(scope || "");
export const catalogForScope = (scope) => isExpandedScope(scope) ? expandedCases : cases;
export const catalogForPlayer = (player) => player?.cases?.length === 10 ? expandedCases : cases;

export const criteria = [
  {
    key: "methodology",
    label: "Methodology",
    max: 30,
    detail: "Logical, reproducible investigation steps.",
  },
  {
    key: "understanding",
    label: "Technical understanding",
    max: 30,
    detail: "Understands the evidence and why the technique works.",
  },
  {
    key: "evidence",
    label: "Supporting evidence",
    max: 20,
    detail: "Relevant screenshots, commands and source links.",
  },
  {
    key: "viva",
    label: "Viva explanation",
    max: 20,
    detail: "Can explain or reproduce their approach independently.",
  },
];
export function caseScore(record, catalog = cases) {
  if (!record?.solved) return 0;
  const challenge = catalog[record.id - 1];
  if (!challenge) return 0;
  return (
    challenge.points -
    challenge.costs.slice(0, record.hints).reduce((sum, n) => sum + n, 0)
  );
}
export function summarize(player) {
  const records = player.cases;
  const main = records.slice(0, 5).filter((c) => c.solved).length;
  const finale = !!records[5]?.solved;
  const reports = records.filter((c) => c.reportFiled).length;
  const attempts = records.reduce((n, c) => n + c.attempts, 0);
  const hints = records.reduce((n, c) => n + c.hints, 0);
  const catalog = catalogForPlayer(player);
  const labSolved = records.slice(6).filter((c) => c.solved).length;
  const totalSolved = main + Number(finale) + labSolved;
  const labUnlocked = catalog.length === 10 && main === 5 && finale;
  const score = records.reduce((n, c) => n + caseScore(c, catalog), 0);
  const status = totalSolved === catalog.length
    ? (catalog.length === 10 ? "All cases complete" : "Finale complete")
    : labUnlocked ? "Forensics Lab unlocked"
    : finale
    ? "Finale complete"
    : main === 5
      ? "Main complete"
      : attempts || hints || reports || main
        ? "In progress"
        : "Entered";
  return { ...player, main, finale, reports, attempts, hints, score, status, labSolved, labUnlocked, totalSolved };
}
export const reviewScore = (review) =>
  criteria.reduce((n, c) => n + (Number(review?.scores?.[c.key]) || 0), 0);
export function stateOf(c) {
  if (c.solved) return "solved";
  if (c.attempts || c.hints || c.reportFiled) return "trying";
  return "untouched";
}
