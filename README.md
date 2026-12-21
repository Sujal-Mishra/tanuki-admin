# Tanuki Admin

A private organizer console for The Midnight Archive. The parchment-style interface has two sections, Overview and Participants. It reads the same event records as the CTF through read-only SQL and stores evaluator reviews separately in an ignored local SQLite file.

## Local preview

Use Node 24, run `npm install`, and configure `.env.local` using `.env.example`. Keep the Neon connection string, administrator access code and session secret server-only. Run `npm run dev` and open http://127.0.0.1:4192.

The source selector distinguishes the actual Neon event from fictional sample data. The preview reads only event scopes and never changes player progress. It preserves the original point values and hint deductions. Local evaluation records are excluded from Git. No cloud deployment is configured for this review.

## Review workflow

Open Participants and select an investigator. Each case displays the verified flag status, attempts, hints, saved notebook entries, available submitted flag history and Google Docs link. An optional evaluation remains available under the submitted report.

The original CTF retained attempt counts and solve timestamps without saving answer text. Older answers therefore show their status and counts. A prepared player-site change records up to the 100 most recent scored attempts per case for future organizer review and informs participants about notebook and response access. It requires its own approved player-site deployment.

## Production follow-up

Before hosted deployment, set up explicit administrator identity and role authorization, a restricted database connection, and a separate shared review table with reviewer attribution and audit history. The local access-code preview and SQLite review storage are suitable for a single organizer on this machine. Do not expose the preview server to the public internet.
