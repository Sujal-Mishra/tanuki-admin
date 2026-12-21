# Tanuki Admin

A private organizer console for The Midnight Archive. This local preview uses the same event records as the CTF, projected through read-only SQL, and stores evaluator reviews separately in an ignored local SQLite file.

## Local preview

Use Node 24, run `npm install`, and configure `.env.local` using `.env.example`. Keep the Neon connection string, administrator access code and session secret server-only. Run `npm run dev` and open http://127.0.0.1:4192.

The source selector distinguishes the actual Neon event from fictional sample data. The preview reads only event scopes and never changes player progress. It preserves the original point values and hint deductions. Local evaluation records are excluded from Git. No cloud deployment is configured for this review.

## Review workflow

Open Participants to inspect progress or Submissions to review a Google Doc. Score methodology, technical understanding, supporting evidence and viva separately from CTF points. The portal records reviewer observations and follow-up flags; organizers still make decisions manually.

## Production follow-up

Before hosted deployment, set up explicit administrator identity and role authorization, a restricted database connection, and a separate shared review table with reviewer attribution and audit history. The local access-code preview and SQLite review storage are suitable for a single organizer on this machine. Do not expose the preview server to the public internet.
