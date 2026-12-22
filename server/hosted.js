import pg from "pg";
import { attachDatabasePool } from "@vercel/functions";
import { createDatabase } from "./database.js";
import { createPostgresAdminStore } from "./postgres-reviews.js";
import { createApp } from "./app.js";

export function hostedApp(env) {
  if (
    !env.DATABASE_URL ||
    !env.CTF_SCOPE ||
    !env.ADMIN_ACCOUNTS ||
    !env.ADMIN_SESSION_SECRET
  ) {
    throw new Error("Missing production administrator settings.");
  }
  const pool = new pg.Pool({
    connectionString: env.DATABASE_URL,
    max: 4,
    connectionTimeoutMillis: 12000,
    idleTimeoutMillis: 15000,
    application_name: "tanuki-admin-production",
  });
  attachDatabasePool(pool);
  const database = createDatabase(env.DATABASE_URL, env.CTF_SCOPE, {
    restricted: true,
    pool,
  });
  const reviews = createPostgresAdminStore(pool);
  return createApp({
    database,
    reviews,
    accounts: JSON.parse(env.ADMIN_ACCOUNTS),
    secret: env.ADMIN_SESSION_SECRET,
    secure: true,
    serveStatic: false,
  });
}
