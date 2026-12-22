import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

const project = JSON.parse(fs.readFileSync(".vercel/project.json", "utf8"));
if (
  project.projectName !== "tanuki-admin" ||
  !/^prj_[A-Za-z0-9]+$/.test(project.projectId)
)
  throw new Error("Unexpected Vercel project.");
const settings = JSON.parse(
  fs.readFileSync("private/production-settings.json", "utf8"),
);
const names = [
  "DATABASE_URL",
  "CTF_SCOPE",
  "ADMIN_ACCOUNTS",
  "ADMIN_SESSION_SECRET",
];
if (names.some((name) => typeof settings[name] !== "string" || !settings[name]))
  throw new Error("Missing production settings.");
const cli = path.join(
  process.env.APPDATA,
  "npm/node_modules/vercel/dist/vc.js",
);
for (const key of names) {
  // Pass the value over stdin, never as a command-line argument or log entry.
  const args = [
    cli,
    "env",
    "add",
    key,
    "production",
    "--force",
    "--yes",
    "--scope",
    "sujalmishra0306-8127s-projects",
    "--non-interactive",
  ];
  if (key !== "CTF_SCOPE") args.push("--sensitive");
  const response = spawnSync(process.execPath, args, {
    input: settings[key],
    encoding: "utf8",
    windowsHide: true,
  });
  if (response.status !== 0) {
    // Do not print CLI output, which could contain the submitted value.
    console.error("Production environment setup failed for", key);
    process.exit(1);
  }
  console.log("Configured Production setting:", key);
}
