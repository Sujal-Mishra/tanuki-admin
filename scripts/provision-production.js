import fs from "node:fs";
import { randomBytes, createHash } from "node:crypto";
import { parseEnv } from "node:util";
import pg from "pg";
import { provisionAdminRole } from "./admin-schema.js";

const local = parseEnv(fs.readFileSync(".env.local", "utf8"));
const ownerUrl = new URL(local.DATABASE_URL);
const directOwner = new URL(ownerUrl);
directOwner.hostname = directOwner.hostname.replace("-pooler.", ".");
fs.mkdirSync("private", { recursive: true });
const settingsPath = "private/production-settings.json";
const accessPath = "private/production-access.txt";
let settings;
if (fs.existsSync(settingsPath)) {
  settings = JSON.parse(fs.readFileSync(settingsPath, "utf8"));
  if (!fs.existsSync(accessPath))
    throw new Error("Production access file missing.");
} else {
  const role = "tanuki_admin_app_" + randomBytes(6).toString("hex");
  const password = randomBytes(32).toString("base64url");
  const connection = new URL(ownerUrl);
  connection.username = role;
  connection.password = password;
  const code = "archive-" + randomBytes(24).toString("base64url");
  const operator = {
    id: "organizer",
    name: "Organizer",
    role: "admin",
    codeHash: createHash("sha256").update(code).digest("hex"),
  };
  settings = {
    DATABASE_URL: connection.toString(),
    CTF_SCOPE: local.CTF_SCOPE,
    ADMIN_ACCOUNTS: JSON.stringify([operator]),
    ADMIN_SESSION_SECRET: randomBytes(32).toString("hex"),
  };
  fs.writeFileSync(settingsPath, JSON.stringify(settings, null, 2) + "\n", {
    flag: "wx",
    mode: 0o600,
  });
  fs.writeFileSync(accessPath, code + "\n", { flag: "wx", mode: 0o600 });
}
const userUrl = new URL(settings.DATABASE_URL);
if (
  userUrl.hostname !== ownerUrl.hostname ||
  userUrl.pathname !== ownerUrl.pathname
)
  throw new Error("The prepared role belongs to a different database.");
const role = decodeURIComponent(userUrl.username);
const password = decodeURIComponent(userUrl.password);
const owner = new pg.Client({
  connectionString: directOwner.toString(),
  connectionTimeoutMillis: 25000,
});
try {
  await owner.connect();
  await provisionAdminRole(owner, role, password);
} catch (error) {
  console.error(
    "Admin schema provisioning failed:",
    error.code || error.name,
    ["42501", "42P01"].includes(error.code)
      ? error.message
      : "Check the database role and migration.",
  );
  process.exitCode = 1;
} finally {
  await owner.end();
}
if (process.exitCode) process.exit(process.exitCode);
const restricted = new pg.Client({
  connectionString: userUrl.toString(),
  connectionTimeoutMillis: 25000,
});
try {
  await restricted.connect();
  const result = await restricted.query(
    "SELECT scope,entrants FROM tanuki_admin.event_scopes ORDER BY scope",
  );
  const denied = await restricted.query(
    "SELECT has_table_privilege(current_user,'public.tanuki_players','SELECT') AS raw_select,has_table_privilege(current_user,'public.tanuki_players','UPDATE') AS raw_update",
  );
  if (denied.rows[0].raw_select || denied.rows[0].raw_update)
    throw new Error("Raw participant access is enabled.");
  console.log(
    "Dedicated role verified. Event scopes:",
    result.rows.map((row) => ({ scope: row.scope, entrants: row.entrants })),
  );
  console.log("Production settings and organizer access code saved privately.");
} catch (error) {
  console.error(
    "Restricted role verification failed:",
    error.code || error.name,
  );
  process.exitCode = 1;
} finally {
  await restricted.end();
}
