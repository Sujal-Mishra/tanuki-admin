import { existsSync, mkdirSync } from "node:fs";
import { createDatabase } from "./database.js";
import { createReviewStore } from "./reviews.js";
import { createApp } from "./app.js";
if (existsSync(".env.local")) process.loadEnvFile(".env.local");
const env = process.env;
const database = createDatabase(
  env.DATABASE_URL,
  env.CTF_SCOPE || "rehearsal:event",
);
mkdirSync("private", { recursive: true });
const reviews = createReviewStore("private/admin-reviews.sqlite");
const app = createApp({
  database,
  reviews,
  accessCode: env.ADMIN_ACCESS_CODE,
  secret: env.ADMIN_SESSION_SECRET,
  secure: env.ADMIN_SECURE === "1",
});
const server = app.listen(Number(env.PORT || 4192), "127.0.0.1", () =>
  console.log(
    "Tanuki Admin preview at http://127.0.0.1:" + server.address().port,
  ),
);
async function finish() {
  server.close();
  await database.close();
  reviews.close();
}
process.on("SIGINT", finish);
process.on("SIGTERM", finish);
