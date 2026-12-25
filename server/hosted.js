import pg from "pg";
import { attachDatabasePool } from "@vercel/functions";
import { createDatabase } from "./database.js";
import { createPostgresAdminStore } from "./postgres-reviews.js";
import { createStaffStore } from "./staff.js";
import { enrollmentFromEnv } from "./enrollment.js";
import { adminGoogleSettings } from "./admin-google.js";
import { createApp } from "./app.js";
import { combineRounds } from "./rounds.js";

const ROUND2 = "csi-round2-stage2:event-google";
const OLD_STAGE2 = "rehearsal-stage2:event-google";
const pgUrl = x => typeof x==="string" && /^postgres(?:ql)?:\/\//.test(x);
export function hostedApp(env) {
  if (!pgUrl(env.DATABASE_URL) || !env.CTF_SCOPE ||
      !pgUrl(env.ROUND2_DATABASE_URL) || env.ROUND2_SCOPE !== ROUND2 ||
      !pgUrl(env.STAGE2_DATABASE_URL) || env.STAGE2_SCOPE !== OLD_STAGE2 ||
      [ROUND2,OLD_STAGE2].includes(env.CTF_SCOPE) ||
      new Set([env.DATABASE_URL,env.STAGE2_DATABASE_URL,env.ROUND2_DATABASE_URL]).size!==3 ||
      typeof env.ADMIN_SESSION_SECRET !== 'string' || env.ADMIN_SESSION_SECRET.length<32)
    throw Error("Configure separate historical and Round 2 databases and Google administrator authentication.");
  const google={...adminGoogleSettings(env),requireHardening:true,vercel:true};
  const create=(url,scope,name,max)=>{
    const pool=new pg.Pool({
      connectionString:url,max,connectionTimeoutMillis:12000,idleTimeoutMillis:15000,application_name:name,
    });
    attachDatabasePool(pool);
    return {pool,database:createDatabase(url,scope,{restricted:true,pool}),reviews:createPostgresAdminStore(pool)};
  };
  const legacy=create(env.DATABASE_URL,env.CTF_SCOPE,'tanuki-admin-historical',2);
  const expanded=create(env.STAGE2_DATABASE_URL,env.STAGE2_SCOPE,'tanuki-admin-stage2-history',2);
  const active=create(env.ROUND2_DATABASE_URL,ROUND2,'tanuki-admin-round2',4);
  const old=combineRounds(legacy.database,expanded.database,legacy.reviews,expanded.reviews);
  const {database,reviews}=combineRounds(old.database,active.database,old.reviews,active.reviews);
  return createApp({
    database,reviews,google,staff:createStaffStore(active.pool),enrollment:enrollmentFromEnv(active.pool,env),
    healthToken:env.ADMIN_ROUND2_HEALTH_TOKEN,secret:env.ADMIN_SESSION_SECRET,secure:true,serveStatic:false,
  });
}
