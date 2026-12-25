-- Additional absolute-deadline setter. Existing timer table, participant
-- database trigger, authorized scope mapping and old admin API are unchanged.
CREATE OR REPLACE FUNCTION tanuki_admin.set_round_deadline(
  p_scope text, p_revision integer, p_deadline bigint
)
RETURNS TABLE(deadline bigint, server_now bigint, revision integer, closed boolean, conflict text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, tanuki_admin, pg_temp AS $$
DECLARE
  existing_deadline timestamptz;
  existing_revision integer;
  now_at timestamptz;
  next_deadline timestamptz;
  problem text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM tanuki_admin.round_timer_permissions permission
                 WHERE permission.role_name = session_user AND permission.scope = p_scope) THEN
    RAISE EXCEPTION 'Timer scope not authorized' USING ERRCODE = '42501';
  END IF;
  IF p_revision IS NULL OR p_revision < 0 OR p_deadline IS NULL OR p_deadline <= 0
      OR p_deadline > 253402300799999 OR p_deadline % 60000 <> 0 THEN
    RAISE EXCEPTION 'Invalid absolute deadline' USING ERRCODE = '22023';
  END IF;
  -- Same scope lock as the database's flag/report submission guard. The
  -- selected minute is already UTC epoch millis; never round relative time.
  PERFORM pg_advisory_xact_lock(hashtextextended(p_scope, 557513437));
  SELECT timer.deadline_at, timer.revision INTO existing_deadline, existing_revision
    FROM public.tanuki_round_deadlines timer WHERE timer.scope = p_scope;
  existing_revision := coalesce(existing_revision, 0);
  now_at := clock_timestamp();
  next_deadline := to_timestamp((p_deadline / 1000)::double precision);
  IF p_revision <> existing_revision THEN
    problem := 'ROUND_CHANGED';
  ELSIF next_deadline <= now_at THEN
    problem := 'DEADLINE_PAST';
  ELSIF next_deadline > now_at + interval '7 days' THEN
    problem := 'DEADLINE_LIMIT';
  ELSIF next_deadline IS DISTINCT FROM existing_deadline THEN
    INSERT INTO public.tanuki_round_deadlines(scope, deadline_at, revision, updated_at)
    VALUES (p_scope, next_deadline, existing_revision + 1, now_at)
    ON CONFLICT (scope) DO UPDATE SET deadline_at = EXCLUDED.deadline_at,
      revision = EXCLUDED.revision, updated_at = EXCLUDED.updated_at;
  END IF;
  RETURN QUERY SELECT status.deadline, status.server_now, status.revision, status.closed, problem
    FROM public.tanuki_round_status(p_scope) status;
END
$$;
REVOKE ALL ON FUNCTION tanuki_admin.set_round_deadline(text,integer,bigint) FROM PUBLIC;