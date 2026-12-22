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
const entries = names.map((key) => ({
  key,
  value: settings[key],
  target: ["production"],
  type: key === "CTF_SCOPE" ? "encrypted" : "sensitive",
}));
const response = spawnSync(
  process.execPath,
  [
    cli,
    "api",
    "/v10/projects/" + project.projectId + "/env?upsert=true",
    "--method",
    "POST",
    "--input",
    "-",
    "--non-interactive",
  ],
  { input: JSON.stringify(entries), encoding: "utf8", windowsHide: true },
);
if (response.status !== 0) {
  console.error(
    "Vercel environment setup failed",
    response.stderr?.match(/(?:HTTP |status code |\[)(4\d\d|5\d\d)/)?.[1] ||
      "check project configuration",
  );
  process.exit(1);
}
const result = JSON.parse(response.stdout);
if (result.failed?.length)
  throw new Error("Vercel rejected one or more settings.");
console.log("Production settings configured:", names.join(", "));
