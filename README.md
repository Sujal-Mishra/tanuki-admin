# Tanuki Admin

A private organizer console for The Midnight Archive. The parchment-style interface has two sections, Overview and Participants. It reads the same event records as the CTF through read-only SQL and stores evaluator reviews separately from participant progress.

## Local preview

Use Node 24, run `npm install`, and configure `.env.local` using `.env.example`. Keep the Neon connection string, administrator access code and session secret server-only. Run `npm run dev` and open http://127.0.0.1:4192.

The portal displays actual Neon event records and preserves the original point values and hint deductions. Fictional fixtures are used for isolated tests. Local evaluation records in the ignored SQLite file are excluded from Git.

## Review workflow

Open Participants and select an investigator. Each case displays the verified flag status, attempts, hints, saved notebook entries, available submitted flag history and Google Docs link. An optional evaluation remains available under the submitted report.

The original CTF retained attempt counts and solve timestamps without saving answer text. Older answers therefore show their status and counts. The updated player site records up to the 100 most recent scored attempts per case for organizer review and informs participants about notebook and response access.

## Hosted administration

The Vercel API uses the restricted Neon role created by `node scripts/provision-production.js` using the owner connection in the ignored local configuration. The migration creates organizer projections and separate PostgreSQL review and login-throttle tables. The production role has no direct permission to read or modify player rows.

Set `DATABASE_URL`, `CTF_SCOPE`, `ADMIN_ACCOUNTS` and `ADMIN_SESSION_SECRET` as Production environment variables on the separate Tanuki Admin project. The first two select the dedicated connection and round. The account list contains distinct IDs, names, roles (`admin`, `reviewer`, `observer`) and SHA-256 hashes of high-entropy access codes. The provisioning script writes the generated settings and organizer code to ignored private files. Each reviewer can have an individual account; observers see aggregate progress only. Evaluation writes in hosted mode are persistent and attributed to the signed-in operator. The local preview remains isolated.

After linking the `tanuki-admin` Vercel project, `node scripts/publish-production-env.js` configures the four Production settings from the ignored settings file. The GitHub-connected production branch is `main`.

Run `npm test` and `npm run test:hosted`. Set `TEST_DATABASE_URL` to a disposable PostgreSQL database for the hosted test. The Vercel project builds with `npm run build`; the function entry point is `api/admin.js`.

## Verified Google participant names

When the player app has enabled disclosed name storage, organizers and reviewers
see the verified Google name above the call sign. The name is searchable in the
private participant list, not exposed to observers or added to CSV exports.
Legacy invite participants and Google participants who have not signed in again
keep their usual call sign. The round selector distinguishes Google and invite
cohorts.

For an existing restricted admin installation, apply the additive
server/migrations/002_organizer_student_names.sql on the current player database,
then grant SELECT on its one new view to the exact configured restricted app
role. Do not rotate its credentials or grant raw player table access. Older
deployments remain compatible; without this view or its grant, the new UI falls
back to call signs. No name backfill or review migration is needed.

## Event timer

Overview contains the event timer for the configured live CTF_SCOPE. Administrators can start a whole-minute duration, extend an open round, reopen an expired round, or clear the cutoff indefinitely. All changes use the current revision and a confirmation step. Reviewers and observers can see the time/status but cannot modify it. The timer does not apply to other or demo scopes.

The canonical additive database migration and rollout instructions live in the participant Tanuki repository (server/migrations/002_round_deadline.sql and ROUND-DEADLINE.md). Apply it before deploying these controls; the existing dedicated admin role receives only function execution for exactly its configured event scope, never raw player or timer-table writes. Deployment leaves the timer unset. Never start a live timer as a smoke test; use the participant repository's loopback synthetic cross-repository test.