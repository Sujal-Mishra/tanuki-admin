import fs from "node:fs";
const migrations = ["001_hosted_admin.sql", "002_organizer_student_names.sql"]
  .map((file) => fs.readFileSync(new URL("../server/migrations/" + file, import.meta.url), "utf8"));

export async function provisionAdminRole(client, role, password) {
  if (
    !/^tanuki_admin_app_[a-f0-9]{12}$/.test(role) ||
    !/^[A-Za-z0-9_-]{32,64}$/.test(password)
  ) {
    throw new Error("Invalid dedicated role settings.");
  }
  const roleSql = '"' + role + '"';
  await client.query("BEGIN");
  try {
    for (const migration of migrations) await client.query(migration);
    const found = await client.query(
      "SELECT 1 FROM pg_roles WHERE rolname=$1",
      [role],
    );
    if (!found.rowCount) {
      await client.query(
        `CREATE ROLE ${roleSql} LOGIN NOINHERIT NOSUPERUSER NOCREATEROLE NOCREATEDB NOREPLICATION PASSWORD '${password}'`,
      );
    }
    const { rows } = await client.query(
      "SELECT format('GRANT CONNECT ON DATABASE %I TO %I',current_database(),$1::text) AS statement",
      [role],
    );
    await client.query(rows[0].statement);
    await client.query(`GRANT USAGE ON SCHEMA tanuki_admin TO ${roleSql}`);
    await client.query(
      `GRANT SELECT ON tanuki_admin.event_scopes,tanuki_admin.participants,tanuki_admin.participant_details,tanuki_admin.organizer_student_names TO ${roleSql}`,
    );
    await client.query(
      `GRANT SELECT,INSERT,UPDATE ON tanuki_admin.reviews TO ${roleSql}`,
    );
    await client.query(
      `GRANT SELECT,INSERT,UPDATE,DELETE ON tanuki_admin.login_throttle TO ${roleSql}`,
    );
    const check = await client.query(
      `
      SELECT has_table_privilege($1,'public.tanuki_players','SELECT') AS read_raw,
             has_table_privilege($1,'public.tanuki_players','INSERT') AS insert_raw,
             has_table_privilege($1,'public.tanuki_players','UPDATE') AS update_raw,
             has_table_privilege($1,'public.tanuki_players','DELETE') AS delete_raw,
             has_schema_privilege($1,'public','CREATE') AS create_public
      `,
      [role],
    );
    if (Object.values(check.rows[0]).some(Boolean))
      throw new Error(
        "The dedicated role unexpectedly has broader participant access.",
      );
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  }
}
