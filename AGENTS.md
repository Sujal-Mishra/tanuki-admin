# Tanuki Admin

The administrator portal lives in this checkout for [Sujal-Mishra/tanuki-admin](https://github.com/Sujal-Mishra/tanuki-admin). The player site remains in `C:/projects/tanuki`. The user requested a local preview before any deployment.

## Preview and verification

- Use Node 24. Run `npm ci`, `npm test`, and `npm run dev`.
- Local address is http://127.0.0.1:4192. The access code is in the ignored `private/preview-access.txt`.
- The server reads `.env.local` with a Neon connection string and event scope. The configured scope is `rehearsal:event`. Use Live for actual event records and Demo for fictional participants and review examples.
- The parchment-style preview provides two screens, Overview and Participants. The participant record has six case files with submitted flags, notebook and report, plus optional evaluations. It refreshes live data every 30 seconds.

## Data boundaries

- `server/database.js` uses read-only queries. The bulk snapshot excludes answer text and notebooks. An authenticated on-demand participant endpoint reads those fields for the selected investigator and case slots. Never expose raw tokens, hint text, or flag keys.
- The older player-site version counted attempts without retaining answer text. Future flag-history capture and participant disclosure are prepared in the separate player worktree `.tools/tanuki-release-briefing`. They have not been deployed.
- `server/reviews.js` saves separate evaluations to the ignored local SQLite database for this review. Review scores remain independent from the CTF score.
- Keep `.env.local`, `private/`, database credentials, participant data and review exports out of Git.
- Before hosting the admin portal, implement individual administrator identities and reviewer roles, shared persistent review storage with attribution, and restricted database permissions. Keep production changes within the user's approved scope.
