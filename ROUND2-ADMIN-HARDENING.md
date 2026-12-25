# Admin authentication hardening (audit H-01, M-01, admin M-02)

The approved release must apply participant migration `011_admin_auth_hardening.sql` to the **isolated Round 2 database only**, not historical databases. New admin sessions are durable server-side grants keyed by the SHA-256 digest of a high-entropy signed-cookie nonce. Every protected request requires a nonexpired session and current active staff identity/role generation. Logout deletes that nonce before clearing the cookie. The session has eight-hour absolute and 30-minute idle expiry (last-seen updates coalesced across five-minute intervals). Existing pre-migration cookies have no durable grant; one new Google sign-in is required.

On the Vercel adapter the login start accepts only the platform-provided single-IP `x-vercel-forwarded-for` header; arbitrary forwarded headers are ignored. IPv6 privacy addresses share a /64 budget, while IPv4 and mapped IPv6 addresses share a v4 budget. Store only HMAC digests, not raw client IPs. Shared SQL admission limits are 12 accepted starts per client per minute, 20 per client per rolling ten minutes, 120 global per minute and 600 global per ten minutes. Broker open-flow allocation additionally caps six outstanding flows per client and 1000 globally. Starting again from the same verified flow cookie replaces the prior unconsumed attempt after successful admission. Completed flows are removed immediately, expired/consumed rows reclaimed at start. The limits are defense-in-depth, not a guarantee against distributed denial-of-service; additionally configure a dedicated edge rate-limit rule if supported by the deployment plan.

Failed callbacks and denied starts do not delete the previous valid session or outstanding flow cookie. A verified successful sign-in durably grants the fresh nonce and revokes the previous signed nonce before sending replacement cookie headers.

## Least-privilege rollout

After applying migration 011, grant these functions to the active Round 2 **admin runtime** (replace the role if the environment uses a different name). Existing grant on consume_admin_flow remains required.

```sql
GRANT EXECUTE ON FUNCTION tanuki_staff.start_admin_flow(uuid,text,text,uuid,text),
 tanuki_staff.open_admin_session(text,uuid,text,bigint,text),
 tanuki_staff.current_admin_session(text,uuid,text,bigint),
 tanuki_staff.revoke_admin_session(text)
 TO round2_admin_runtime;
```

The production broker uses the internal consume_admin_start(text) function inside the migration owner's SECURITY DEFINER start function; no runtime permission on that helper is needed. A direct-Google nonbroker test role also requires EXECUTE on consume_admin_start(text). Player and worker must not receive any new grants, and the runtime must not read the session/admission tables.

Keep the old admin-only EXECUTE grant on start_admin_flow(uuid,text) **until after** the verified new admin deployment is promoted. Then remove the bypass path on old source:

```sql
REVOKE EXECUTE ON FUNCTION tanuki_staff.start_admin_flow(uuid,text)
 FROM round2_admin_runtime;
```

If rollback to the old application is approved and necessary, first restore the old grant; recognize this temporarily restores the old weaker admission/session behavior. Prefer rollback to a compatible fixed source deployment instead.

Run the disposable fixture `node --test server/admin-hardening-test.js server/round2-admin-test.js` with `TANUKI_ADMIN_HARDENING_TEST_DATABASE_URL` and `TANUKI_ROUND2_ADMIN_TEST_DATABASE_URL` pointing to separate loopback-only databases named `tanuki_admin_hardening_fixture` and `tanuki_round2_admin_fixture`. Set `TANUKI_PARTICIPANT_TEST_ROOT` to the participant source checkout. Focused broker test checks two application instances sharing budgets and sessions, 60 concurrent distinct-source starts, same-source cap, global cap, trusted header normalization, callback preservation, ticket replay, logout across instances, idle expiry, and least-privilege denial. Signed direct OAuth and enrollment/staff regression are also covered by the Round 2 test.
