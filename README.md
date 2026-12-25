> **Round 2 rehearsal:** Hosted mode now requires Google administrator accounts and an isolated active Round 2 database. See [ROUND2-ADMIN-REHEARSAL.md](ROUND2-ADMIN-REHEARSAL.md) before any deployment. Historical access-code behavior below applies only to the legacy/local demo workflow. No live deployment has been performed.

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

Overview contains the event timer for the active round. Administrators can set an exact date and time in IST, extend or reopen a round by changing its deadline, or clear the cutoff. All changes use the current revision and an explicit confirmation step; reviewers and observers can view but cannot change it. The server enforces the cutoff for every case. Historical round timers are read-only.

## Expanded 10-case CSI round

The original database connection and evaluation records remain unchanged. Configure a separate restricted role on the new player database and add server-only Production settings `STAGE2_DATABASE_URL` and `STAGE2_SCOPE` (the exact scope `rehearsal-stage2:event-google`). The active round is the default; historical rounds remain selectable. Do not use the database owner connection for the dashboard.

After the participant schema migrations, apply additive admin migrations `003_absolute_deadline.sql` and `004_stage2_evaluator.sql` on the new database only. Grant the dedicated app role CONNECT, schema USAGE, SELECT on the organizer projections, SELECT/INSERT/UPDATE on the scoped review table, and EXECUTE on the scoped timer functions. Insert the one active scope in the timer permission table. Do not grant raw player, assignment, timer or request-limit table access. The new organizer views expose progress, report links, action counts and instance references, not private generated flags, solutions, proof contents or generator data.

The 10-case round scores a maximum of 8,300 points before deductions, with laboratory eligibility based on Cases 01–06. The final internal case ID 10 is presented as Case 13 to match the evidence pack. Deployment leaves the new deadline unset. Never set a live timer as a smoke test.

Run `npm test` for unit/HTTP regressions. For isolated PostgreSQL tests, provide distinct disposable databases via `TEST_DATABASE_URL`, `TANUKI_ABSOLUTE_TEST_DATABASE_URL`, and `TANUKI_STAGE2_ADMIN_TEST_DATABASE_URL`, plus `TANUKI_PARTICIPANT_TEST_ROOT` pointing to the participant source. Run `npm run test:hosted`. Never point test databases at a real event.
