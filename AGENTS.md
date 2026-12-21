# Tanuki Admin

The administrator portal lives in this checkout for [Sujal-Mishra/tanuki-admin](https://github.com/Sujal-Mishra/tanuki-admin). The player site remains in `C:/projects/tanuki`. The user requested a local preview before any deployment.

## Preview and verification

- Use Node 24. Run `npm ci`, `npm test`, and `npm run dev`.
- Local address is http://127.0.0.1:4192. The access code is in the ignored `private/preview-access.txt`.
- The server reads `.env.local` with a Neon connection string and event scope. The configured scope is `rehearsal:event`. Use Live for actual event records and Demo for fictional participants and review examples.
- The preview provides an access-code login with an HTTP-only session, event overview, participant case matrix, detail drawer, submission queue, review rubric, viva notes, standings, and CSV export. It refreshes live data every 30 seconds.

## Data boundaries

- `server/database.js` reads selected columns from the existing player table in read-only transactions. It excludes flags, hints' text, raw tokens and private player notes.
- `server/reviews.js` saves separate evaluations to the ignored local SQLite database for this review. Review scores remain independent from the CTF score.
- Keep `.env.local`, `private/`, database credentials, participant data and review exports out of Git.
- Before hosting the admin portal, implement individual administrator identities and reviewer roles, shared persistent review storage with attribution, and restricted database permissions. Keep production changes within the user's approved scope.
