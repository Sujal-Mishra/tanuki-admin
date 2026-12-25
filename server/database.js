import pg from "pg";
import { summarize, catalogForScope } from "../shared/cases.js";

const eventScope = /^[A-Za-z0-9_-]{1,64}:(?:event|event-google)$/;
const docs =
  /^https:\/\/docs\.google\.com\/document\/(?:u\/\d+\/)?d\/[A-Za-z0-9_-]+(?:[/?#][^\s]*)?$/;
const integer = (value, limit = 2147483647) =>
  typeof value === "number" && Number.isFinite(value)
    ? Math.min(limit, Math.max(0, Math.trunc(value)))
    : 0;
const stamp = (value) =>
  typeof value === "number" && value > 0 && value <= 253402300799999
    ? value
    : null;

// The list projection excludes tokens, notes, submitted flags and hint text.
// The hash is an opaque row identifier used to attach evaluations to the correct participant.
const projection = `
  SELECT md5(p.token) AS key,
    p.data->>'id' AS id, p.data->>'name' AS name, p.data->'start' AS entered,
    jsonb_agg(jsonb_build_object(
      'id', slot.n, 'solved', item.value->'solved',
      'attempts', item.value->'attempts',
      'hints', CASE WHEN jsonb_typeof(item.value->'hints') = 'array'
        THEN jsonb_array_length(item.value->'hints') ELSE 0 END,
      'link', CASE WHEN jsonb_typeof(item.value->'link') = 'string'
        AND length(item.value->>'link') <= 800 THEN item.value->>'link' END,
      'filed', item.value->'filed'
    ) ORDER BY slot.n) AS cases
  FROM public.tanuki_players p
  CROSS JOIN LATERAL generate_series(1, 6) AS slot(n)
  CROSS JOIN LATERAL (SELECT p.data->'cases'->(slot.n - 1) AS value) AS item
  WHERE p.scope = $1
  GROUP BY p.token, p.data->>'id', p.data->>'name', p.data->'start'
  ORDER BY p.data->'start' NULLS LAST, p.token
`;
const detailProjection = `
  SELECT slot.n AS id, item.value->'notes' AS notes, item.value->'flagSubmissions' AS submissions
  FROM public.tanuki_players p
  CROSS JOIN LATERAL generate_series(1, 6) AS slot(n)
  CROSS JOIN LATERAL (SELECT p.data->'cases'->(slot.n - 1) AS value) AS item
  WHERE p.scope = $1 AND md5(p.token) = $2
  ORDER BY slot.n
`;

export function createDatabase(
  url,
  defaultScope,
  { restricted = false, pool: providedPool } = {},
) {
  if (!url || !eventScope.test(defaultScope))
    throw new Error("Configure DATABASE_URL and an event CTF_SCOPE.");
  const pool =
    providedPool ||
    new pg.Pool({
      connectionString: url,
      max: 3,
      connectionTimeoutMillis: 12000,
      idleTimeoutMillis: 20000,
      application_name: "tanuki-admin-preview",
    });
  pool.on("error", () => console.error("Idle database connection closed"));
  async function read(query, params = []) {
    const client = await pool.connect();
    try {
      await client.query("BEGIN READ ONLY");
      await client.query("SET LOCAL statement_timeout = '12s'");
      const result = await client.query(query, params);
      await client.query("COMMIT");
      return result.rows;
    } catch (error) {
      await client.query("ROLLBACK").catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  }
  function timerRound(row) {
    if (!row) throw Error("Missing round timer state");
    return { deadline: row.deadline == null ? null : Number(row.deadline),
      serverNow: Number(row.server_now), revision: Number(row.revision), closed: row.closed === true };
  }
  return {
    defaultScope,
    async timer() {
      const [row] = await read("SELECT * FROM tanuki_admin.round_timer_status($1)", [defaultScope]);
      return timerRound(row);
    },
    async changeTimer({ expectedRevision, action, durationMinutes, deadline }) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        await client.query("SET LOCAL statement_timeout = '12s'");
        const { rows } = await client.query(
          action === "set_deadline"
            ? "SELECT * FROM tanuki_admin.set_round_deadline($1,$2,$3)"
            : "SELECT * FROM tanuki_admin.change_round_timer($1,$2,$3,$4)",
          action === "set_deadline"
            ? [defaultScope, expectedRevision, deadline]
            : [defaultScope, expectedRevision, action, durationMinutes ?? null],
        );
        await client.query("COMMIT");
        return { round: timerRound(rows[0]), conflict: rows[0].conflict };
      } catch (error) {
        await client.query("ROLLBACK").catch(() => {});
        throw error;
      } finally {
        client.release();
      }
    },
    async scopes() {
      const rows = await read(
        restricted
          ? "SELECT scope,entrants FROM tanuki_admin.event_scopes ORDER BY scope"
          : "SELECT scope, count(*)::int AS entrants FROM public.tanuki_players WHERE scope ~ '^[A-Za-z0-9_-]{1,64}:(event|event-google)$' GROUP BY scope ORDER BY scope",
      );
      if (!rows.some((row) => row.scope === defaultScope))
        rows.unshift({ scope: defaultScope, entrants: 0 });
      return rows;
    },
    async players(scope, { verifiedNames = false } = {}) {
      if (!eventScope.test(scope)) throw new Error("Invalid event scope");
      const rows = await read(
        restricted
          ? "SELECT key,id,name,entered,cases FROM tanuki_admin.participants WHERE scope=$1 ORDER BY entered NULLS LAST,key"
          : projection,
        [scope],
      );
      const verified = new Map();
      if (verifiedNames && scope.endsWith(":event-google")) {
        try {
          const names = await read(restricted
            ? "SELECT key,student_name FROM tanuki_admin.organizer_student_names WHERE scope=$1"
            : "SELECT md5(token) AS key,data->>'organizerGoogleName' AS student_name FROM public.tanuki_players WHERE scope=$1 AND jsonb_typeof(data->'organizerGoogleName')='string'",
          [scope]);
          for (const { key, student_name: name } of names) {
            if (typeof name === "string" && Array.from(name).length <= 96 &&
                /^\p{L}[\p{L}\p{M}\p{Pd} .'’·‌‍]*$/u.test(name))
              verified.set(key, name);
          }
        } catch (error) {
          // Code can run before the additive migration or its private role grant.
          if (!["42P01", "42501"].includes(error.code)) throw error;
        }
      }
      const catalog = catalogForScope(scope);
      return rows.map((row) => {
        if (!Array.isArray(row.cases) || row.cases.length !== catalog.length)
          throw Error("Case projection does not match the configured round");
        return summarize({
          key: row.key,
          ...(verified.has(row.key) && { studentName: verified.get(row.key) }),
          id: /^[\w-]{1,32}$/.test(row.id ?? "") ? row.id : "Unassigned",
          name: String(row.name || "Unnamed investigator").slice(0, 64),
          entered: stamp(row.entered),
          cases: row.cases.map((item, index) => ({
            id: catalog[index].id,
            documentNumber: catalog[index].documentNumber ?? catalog[index].id,
            solved: item.solved === true || !!stamp(item.solved),
            solvedAt: stamp(item.solved),
            attempts: integer(item.attempts),
            hints: integer(item.hints, 3),
            reportFiled: typeof item.link === "string" && !!item.link.trim(),
            reportUrl: docs.test(item.link ?? "") ? item.link : null,
            filedAt: stamp(item.filed),
            ...(catalog.length === 10 && index >= 5 && {
              instanceId: typeof item.instanceId === "string" && /^MA[0-9A-F]{16}$/.test(item.instanceId) ? item.instanceId : null,
              actionsUsed: integer(item.actionsUsed, catalog[index].actionsLimit ?? 0),
              actionsLimit: catalog[index].actionsLimit ?? 0,
              retiredInstances: integer(item.retiredInstances),
            }),
          })),
        });
      });
    },
    async participantDetails(scope, key) {
      if (!eventScope.test(scope) || !/^[a-f0-9]{32}$/.test(key)) return null;
      const rows = await read(
        restricted
          ? "SELECT id,notes,submissions FROM tanuki_admin.participant_details WHERE scope=$1 AND key=$2 ORDER BY id"
          : detailProjection,
        [scope, key],
      );
      if (!rows.length) return null;
      return rows.map((row) => ({
        id: row.id,
        notes: typeof row.notes === "string" ? row.notes.slice(0, 4000) : "",
        submissions: Array.isArray(row.submissions)
          ? row.submissions
              .filter(
                (item) =>
                  item &&
                  typeof item.correct === "boolean" &&
                  (typeof item.value === "string" ||
                    (typeof item.valueDigest === "string" && /^[a-f0-9]{64}$/.test(item.valueDigest))),
              )
              .slice(-100)
              .map((item) => ({
                ...(typeof item.value === "string"
                  ? { value: item.value.slice(0, 256) }
                  : { proofRecorded: true }),
                at: stamp(item.at),
                correct: item.correct,
              }))
          : [],
      }));
    },
    close: () => pool.end(),
  };
}
