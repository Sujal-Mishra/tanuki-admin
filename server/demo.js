import { summarize } from "../shared/cases.js";
export const DEMO_SCOPE = "sample:event";
const names = [
  "Aanya Mehta",
  "Arjun Rao",
  "Mira Shah",
  "Rohan Verma",
  "Diya Nair",
  "Ishaan Kapoor",
  "Sana Iyer",
  "Kavya Singh",
  "Dev Joshi",
  "Anika Das",
  "Neil Patel",
  "Tara Menon",
  "Nikhil Roy",
  "Aditi Sen",
  "Vihaan Bose",
  "Riya Gupta",
  "Zoya Khan",
  "Kabir Jain",
  "Meera Reddy",
  "Aarav Sethi",
  "Lara Thomas",
  "Neha Bhat",
  "Rishi Gill",
  "Avni Pillai",
];
const start = Date.now() - 5 * 3600000;
const solvedCounts = [
  6, 5, 5, 4, 4, 4, 3, 3, 3, 2, 2, 2, 2, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0,
];
const players = names.map((name, i) => {
  const entered = start + i * 285000;
  const count = solvedCounts[i];
  return summarize({
    key: "demo-" + (i + 1),
    id: "DEMO-" + String(i + 1).padStart(3, "0"),
    name,
    entered,
    cases: Array.from({ length: 6 }, (_, j) => {
      const rank = j === 5 ? 5 : (j + (i % 5)) % 5;
      const solved = rank < count;
      const attempts = solved
        ? 1 + ((i + j * 3) % 5)
        : i < 21 && j !== 5 && (i + j) % 4 === 0
          ? 2 + j
          : 0;
      const hints = attempts ? (i + j) % 3 : 0;
      const solvedAt = solved
        ? Math.min(
            Date.now() - 30000,
            entered + (rank + 1) * (28 + ((i * 3) % 15)) * 60000,
          )
        : null;
      const reportFiled =
        (solved && (i + j) % 4 !== 1) ||
        (attempts > 0 && !solved && (i + j) % 7 === 0);
      return {
        id: j + 1,
        solved,
        solvedAt,
        attempts,
        hints,
        reportFiled,
        reportUrl: null,
        filedAt: reportFiled
          ? Math.min(
              Date.now() - 10000,
              (solvedAt ?? entered + 18 * 60000) + 11 * 60000,
            )
          : null,
      };
    }),
  });
});
export const demoPlayers = () => players;
export function demoParticipantDetails(key) {
  const player = players.find((item) => item.key === key);
  if (!player) return null;
  return player.cases.map((record) => ({
    id: record.id,
    notes: record.attempts
      ? "Sample notebook entry. Recorded initial observations, tested an interpretation of the evidence, and documented the result for verification."
      : "",
    submissions: Array.from({ length: record.attempts }, (_, index) => ({
      value: "FLAG{DEMO_" + record.id + "_ATTEMPT_" + (index + 1) + "}",
      at:
        (record.solvedAt || player.entered + 1200000) -
        (record.attempts - index - 1) * 90000,
      correct: record.solved && index === record.attempts - 1,
    })),
  }));
}
export function demoReviews() {
  const filed = players.flatMap((player) =>
    player.cases
      .filter((record) => record.reportFiled)
      .map((record) => ({ player, record })),
  );
  return filed.slice(0, 15).map(({ player, record }, index) => ({
    participant: player.key,
    caseId: record.id,
    status: index < 11 ? "reviewed" : "in_review",
    scores: {
      methodology: 19 + (index % 11),
      understanding: 17 + (index % 13),
      evidence: 13 + (index % 8),
      viva: 10 + (index % 11),
    },
    notes: "Fictional evaluation for demonstration.",
    viva: "",
    followUp: index % 5 === 0,
    updatedAt: record.filedAt,
  }));
}
