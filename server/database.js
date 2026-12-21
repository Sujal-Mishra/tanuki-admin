import pg from "pg";
import { summarize } from "../shared/cases.js";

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

// This projection deliberately excludes the player's token, notes, flag values and hint text.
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

export function createDatabase(url, defaultScope) {
  if (!url || !eventScope.test(defaultScope))
    throw new Error("Configure DATABASE_URL and an event CTF_SCOPE.");
  const pool = new pg.Pool({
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
  return {
    defaultScope,
    async scopes() {
      const rows = await read(
        "SELECT scope, count(*)::int AS entrants FROM public.tanuki_players WHERE scope ~ '^[A-Za-z0-9_-]{1,64}:(event|event-google)$' GROUP BY scope ORDER BY scope",
      );
      if (!rows.some((row) => row.scope === defaultScope))
        rows.unshift({ scope: defaultScope, entrants: 0 });
      return rows;
    },
    async players(scope) {
      if (!eventScope.test(scope)) throw new Error("Invalid event scope");
      const rows = await read(projection, [scope]);
      return rows.map((row) =>
        summarize({
          key: row.key,
          id: /^[\w-]{1,32}$/.test(row.id ?? "") ? row.id : "Unassigned",
          name: String(row.name || "Unnamed investigator").slice(0, 64),
          entered: stamp(row.entered),
          cases: row.cases.map((item) => ({
            id: item.id,
            solved: item.solved === true || !!stamp(item.solved),
            solvedAt: stamp(item.solved),
            attempts: integer(item.attempts),
            hints: integer(item.hints, 3),
            reportFiled: typeof item.link === "string" && !!item.link.trim(),
            reportUrl: docs.test(item.link ?? "") ? item.link : null,
            filedAt: stamp(item.filed),
          })),
        }),
      );
    },
    close: () => pool.end(),
  };
}
