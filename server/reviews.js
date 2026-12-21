import { DatabaseSync } from "node:sqlite";
import { criteria } from "../shared/cases.js";

export function validateReview(body) {
  if (!body || !["pending", "in_review", "reviewed"].includes(body.status))
    throw new Error("Invalid review status");
  const scores = {};
  for (const item of criteria) {
    const value = body.scores?.[item.key];
    if (!Number.isInteger(value) || value < 0 || value > item.max)
      throw new Error(item.label + " must be between 0 and " + item.max);
    scores[item.key] = value;
  }
  const notes = typeof body.notes === "string" ? body.notes.trim() : "";
  const viva = typeof body.viva === "string" ? body.viva.trim() : "";
  if (notes.length > 4000 || viva.length > 4000)
    throw new Error("Review text must be under 4,000 characters.");
  return {
    status: body.status,
    scores,
    notes,
    viva,
    followUp: body.followUp === true,
  };
}
export function createReviewStore(path = ":memory:") {
  const db = new DatabaseSync(path);
  db.exec(`PRAGMA journal_mode=WAL;
    CREATE TABLE IF NOT EXISTS reviews (
      scope TEXT NOT NULL, participant TEXT NOT NULL, case_id INTEGER NOT NULL,
      review TEXT NOT NULL, updated_at INTEGER NOT NULL,
      PRIMARY KEY(scope, participant, case_id)
    )`);
  const all = db.prepare(
    "SELECT participant, case_id, review, updated_at FROM reviews WHERE scope = ?",
  );
  const save =
    db.prepare(`INSERT INTO reviews(scope, participant, case_id, review, updated_at) VALUES(?,?,?,?,?)
    ON CONFLICT(scope,participant,case_id) DO UPDATE SET review=excluded.review,updated_at=excluded.updated_at`);
  return {
    list(scope) {
      return all
        .all(scope)
        .map((row) => ({
          participant: row.participant,
          caseId: row.case_id,
          ...JSON.parse(row.review),
          updatedAt: row.updated_at,
        }));
    },
    put(scope, key, caseId, review) {
      const updatedAt = Date.now();
      save.run(scope, key, caseId, JSON.stringify(review), updatedAt);
      return { participant: key, caseId, ...review, updatedAt };
    },
    close() {
      db.close();
    },
  };
}
