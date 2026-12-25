# CSI Tanuki Round 2 staff access (local rehearsal)

This is a **local-only release candidate**, not deployed. Existing GitHub repositories, hosted services, historical rounds, player data, timers and review records are untouched.

## Roles and identity

- Super administrator: the single owner email specified by the organizer; bootstrap it via a private, parameterized owner-only SQL call.
- Administrator: exact Google email granted by the super administrator; all normal review, inspection and active-round deadline controls. No staff-management access.
- Unlisted accounts: denied, including normal competition entrants.
- Staff members may sign into the participant interface for organizer preview, not competitive standings. The two sites share the private membership table, but distinct OAuth session cookies/secrets. Both must verify Google ID tokens and derive lowercase hex SHA-256 of the UTF-8 Google subject. Raw subjects are never stored.
- Google login binds the first verified subject permanently to the granted email. Revocation is immediate on the next protected request and regrant rotates a monotonic session generation. Old sessions cannot return after regrant. Audit records preserve grant/revoke and binding events. The owner cannot be removed or replaced via API.

## Deployment prerequisites (require explicit approval)

1. Create an isolated Round 2 database, with existing participant migrations 001–006. Apply the participant migration `007_round2_staff.sql` **once to the same new DB** (the identical file in this admin checkout is a reference copy). Apply admin migrations `003_absolute_deadline.sql` and `005_round2_evaluator.sql` to the same new DB. Do not run these migrations on existing historical databases.
2. From an owner-only SQL session, use a **parameterized** query with the authorized owner email supplied from a private operator input, not committed into code, migration, build, or logs:

   ```js
   await ownerClient.query('SELECT tanuki_staff.bootstrap($1)', [privateOwnerEmail]);
   ```

   The bootstrap cannot replace an existing owner. A second call with the same email returns its UUID. No runtime role should have bootstrap permission. The earlier prepared-case snapshot does not contain staff grants; bootstrap separately on a truly fresh isolated release target.
3. Use separate database runtime roles. The following is illustrative SQL, with `round2_admin_runtime` and `round2_player_runtime` replaced by the actual **dedicated** role identifiers. Apply only to approved fresh isolated Round 2 database; no broad table grants to the admin role:

   ```sql
   GRANT USAGE ON SCHEMA tanuki_staff TO round2_admin_runtime, round2_player_runtime;
   GRANT EXECUTE ON FUNCTION tanuki_staff.login(text,text),
     tanuki_staff.current_member(text)
     TO round2_admin_runtime, round2_player_runtime;
   GRANT EXECUTE ON FUNCTION tanuki_staff.list_members(text,bigint),
     tanuki_staff.set_admin(text,bigint,text,boolean)
     TO round2_admin_runtime;
   GRANT USAGE ON SCHEMA tanuki_admin TO round2_admin_runtime;
   GRANT SELECT ON tanuki_admin.event_scopes,tanuki_admin.participants,
     tanuki_admin.participant_details,tanuki_admin.organizer_student_names
     TO round2_admin_runtime;
   GRANT SELECT,INSERT,UPDATE ON tanuki_admin.reviews TO round2_admin_runtime;
   GRANT EXECUTE ON FUNCTION tanuki_admin.round_timer_status(text),
     tanuki_admin.change_round_timer(text,integer,text,integer),
     tanuki_admin.set_round_deadline(text,integer,bigint)
     TO round2_admin_runtime;
   INSERT INTO tanuki_admin.round_timer_permissions(role_name,scope)
     VALUES('round2_admin_runtime','csi-round2-stage2:event-google')
     ON CONFLICT DO NOTHING;
   ```

   Admin role should have no raw access to player data, roster, seeds, jobs, staff tables, assignments or deadlines; not a DB owner, superuser or inherited owner role. Participant role must not have staff list/set or bootstrap privileges. The new admin views filter **only** the competition scope; staff preview/practice scopes do not appear. The separate historical connections remain available for viewing and existing reviews, while new mode blocks all historical writes at the API. For stronger infrastructure isolation, use new read-only restricted historical database role credentials instead of reusing write-capable historical credentials.
4. Set server environment variables from `.env.example`. Set `ADMIN_PUBLIC_ORIGIN` to the exact HTTPS admin origin. Configure the authorized redirect URI in Google's web OAuth client for that origin plus `/api/auth/google/callback`; use external audience so an explicitly approved non-VIT Google account can sign in. Do not authorize wildcard redirect URLs. OAuth client secret and dedicated strong `ADMIN_SESSION_SECRET` stay private. Hosted Round 2 mode fails closed without its separate three database connections and Google config, and does not accept legacy access codes. Google test-mode restrictions may require approval/publishing; not exercised on actual Google or Vercel.
5. Preserve both historical database connections (`DATABASE_URL`/`CTF_SCOPE` and `STAGE2_DATABASE_URL`/`STAGE2_SCOPE`), connect new active `ROUND2_DATABASE_URL`/`ROUND2_SCOPE`, then test using synthetic staff/participant accounts on isolated hosted staging before approval to promote. Old database schemas/roles remain unmodified until explicit authorization.

## Login, authorization and safety

Authorization code + PKCE S256, nonce, state and verified RS256 ID-token claims. Exact configured host, signed expiring host-only Secure HttpOnly SameSite=Lax cookies; private response caching; no old code login in hosted mode. Same-origin JSON POST requests only, no role claims supplied by browser. Individual signed sessions carry staff membership UUID and generation, checked against DB before each protected request. Staff management SQL rechecks owner authority within the mutation. No raw roster emails are retained or shown by the admin implementation. Staff emails appear only in superadmin's explicitly private management list. No account email or OAuth payload in public build or logs.

## Local verification

`npm run build`, `npm test`, plus `npm run test:round2` with a disposable local PostgreSQL DB named `tanuki_round2_admin_fixture` on 127.0.0.1 and `TANUKI_PARTICIPANT_TEST_ROOT` pointing to the participant rehearsal checkout. OAuth was exercised through state/nonce/PKCE and actual RSA-signed synthetic Google ID tokens; **not actual hosted Google account login**. The test grants a narrowly scoped admin role and checks against real PostgreSQL. It covers allowlisted owner/member sign-in, verified Gmail account, unlisted account, owner takeover attempt, wrong subject on regrant, invalid signature/state, unverified email, no old access code, no escalation, owner immutable, explicit grant/revoke, old-cookie rejection after revoke and restore, timer/review authority, historical read-only scopes, excluded staff preview and no raw roster/seed/table access.

Browser verification also passed at desktop 1440px and mobile 390px: Google-only login, denial message, superadmin-only management navigation, grant/revoke/restore, no horizontal overflow and no page errors. Run `npm run test:browser` with `TANUKI_BROWSER_DRIVER` and `TANUKI_CHROME_EXECUTABLE` set to local Playwright module and Chromium executable. The browser uses mock staff HTTP responses; the separate signed OIDC and real PostgreSQL integration exercises the actual server routes and authorization.

## Brokered production Google sign-in
If the separate admin callback is not registered with Google, keep the participant site's existing authorized Google OAuth client and choose `ADMIN_AUTH_BROKER=1` with the exact admin HTTPS origin. The admin portal starts a private, expiring DB flow; CSI receives that flow, verifies Google's authentication and current staff membership, and sends a single-use ticket. The signed admin-only verifier cookie must match the flow and the staff grant must still be active to redeem. The participant site never creates a player account during broker sign-in. No participant Google client secret is copied into the admin project.
Apply migration 009 from the participant repository and grant its start/consume functions to the admin DB role and begin/complete functions to the participant role only. Local actual PostgreSQL/synthetic signed Google cross-app tests verified one-time redemption, copied ticket rejection, staff revocation before redemption, unlisted denial, wrong-subject denial and unchanged competition rows. Direct OAuth remains supported if properly configured.
