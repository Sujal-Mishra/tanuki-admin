import pg from "pg";
import { attachDatabasePool } from "@vercel/functions";
import { createDatabase } from "./database.js";
import { createPostgresAdminStore } from "./postgres-reviews.js";
import { createApp } from "./app.js";
import { combineRounds } from "./rounds.js";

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
  let database = createDatabase(env.DATABASE_URL, env.CTF_SCOPE, {
    restricted: true,
    pool,
  });
  let reviews = createPostgresAdminStore(pool);
  if (env.STAGE2_DATABASE_URL || env.STAGE2_SCOPE) {
    if (!env.STAGE2_DATABASE_URL || env.STAGE2_SCOPE !== "rehearsal-stage2:event-google" ||
        env.CTF_SCOPE === env.STAGE2_SCOPE || env.DATABASE_URL === env.STAGE2_DATABASE_URL)
      throw new Error("Configure a separate expanded event database and scope.");
    const activePool = new pg.Pool({connectionString:env.STAGE2_DATABASE_URL,max:3,
      connectionTimeoutMillis:12000,idleTimeoutMillis:15000,application_name:"tanuki-admin-stage2"});
    attachDatabasePool(activePool);
    const active = createDatabase(env.STAGE2_DATABASE_URL,env.STAGE2_SCOPE,{restricted:true,pool:activePool});
    ({database,reviews}=combineRounds(database,active,reviews,createPostgresAdminStore(activePool)));
  }
  return createApp({
    database,
    reviews,
    accounts: JSON.parse(env.ADMIN_ACCOUNTS),
    secret: env.ADMIN_SESSION_SECRET,
    secure: true,
    serveStatic: false,
  });
}
