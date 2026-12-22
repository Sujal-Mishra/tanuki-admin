export function createPostgresAdminStore(pool) {
  return {
    async list(scope) {
      const { rows } = await pool.query(
        "SELECT participant, case_id, review, updated_at, reviewer_id FROM tanuki_admin.reviews WHERE scope=$1",
        [scope],
      );
      return rows.map((row) => ({
        participant: row.participant,
        caseId: row.case_id,
        ...row.review,
        updatedAt: Number(row.updated_at),
        reviewedBy: row.reviewer_id,
      }));
    },
    async put(scope, key, caseId, review, reviewerId) {
      const updatedAt = Date.now();
      await pool.query(
        `INSERT INTO tanuki_admin.reviews(scope,participant,case_id,review,updated_at,reviewer_id)
          VALUES($1,$2,$3,$4,$5,$6)
          ON CONFLICT (scope,participant,case_id) DO UPDATE SET
          review=EXCLUDED.review,updated_at=EXCLUDED.updated_at,reviewer_id=EXCLUDED.reviewer_id`,
        [scope, key, caseId, review, updatedAt, reviewerId],
      );
      return {
        participant: key,
        caseId,
        ...review,
        updatedAt,
        reviewedBy: reviewerId,
      };
    },
    async consumeLogin(key) {
      const now = Date.now();
      const { rows } = await pool.query(
        `INSERT INTO tanuki_admin.login_throttle(key,window_start,attempts)
          VALUES($1,$2,1)
          ON CONFLICT(key) DO UPDATE SET
          attempts=CASE WHEN login_throttle.window_start <= $3 THEN 1 ELSE least(9,login_throttle.attempts+1) END,
          window_start=CASE WHEN login_throttle.window_start <= $3 THEN $2 ELSE login_throttle.window_start END
          RETURNING attempts`,
        [key, now, now - 15 * 60000],
      );
      return rows[0].attempts <= 8;
    },
    async clearLogin(key) {
      await pool.query(
        "DELETE FROM tanuki_admin.login_throttle WHERE key=$1 OR window_start<$2",
        [key, Date.now() - 24 * 3600000],
      );
    },
  };
}
