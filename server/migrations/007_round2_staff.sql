-- Install only on the new isolated Round 2 database. No roster or score writes.
-- Grant schema/function access explicitly to the two server runtime roles.
CREATE SCHEMA IF NOT EXISTS tanuki_staff;
REVOKE ALL ON SCHEMA tanuki_staff FROM PUBLIC;
CREATE TABLE IF NOT EXISTS tanuki_staff.members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL UNIQUE CHECK (email=lower(btrim(email)) AND length(email)<=254 AND email ~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$'),
  role text NOT NULL CHECK (role IN ('superadmin','admin')),
  subject_digest text UNIQUE CHECK (subject_digest ~ '^[a-f0-9]{64}$'),
  active boolean NOT NULL DEFAULT true,
  generation bigint NOT NULL DEFAULT 1 CHECK (generation>0),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK (role <> 'superadmin' OR active)
);
CREATE UNIQUE INDEX IF NOT EXISTS tanuki_staff_one_superadmin ON tanuki_staff.members(role) WHERE role='superadmin';
CREATE TABLE IF NOT EXISTS tanuki_staff.audit (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor uuid REFERENCES tanuki_staff.members(id),
  target uuid NOT NULL REFERENCES tanuki_staff.members(id),
  action text NOT NULL CHECK (action IN ('bootstrap','grant','revoke','bind')),
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
REVOKE ALL ON ALL TABLES IN SCHEMA tanuki_staff FROM PUBLIC;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA tanuki_staff FROM PUBLIC;
-- Owner-only bootstrap. Same email is idempotent. Never replace existing owner.
CREATE OR REPLACE FUNCTION tanuki_staff.bootstrap(p_email text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE target tanuki_staff.members%ROWTYPE; canonical text := lower(btrim(p_email));
BEGIN
  IF canonical IS NULL OR length(canonical)>254 OR canonical !~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$' THEN
    RAISE EXCEPTION 'Invalid owner email' USING ERRCODE='22023';
  END IF;
  PERFORM pg_advisory_xact_lock(271851234,7);
  SELECT m.* INTO target FROM tanuki_staff.members m WHERE m.role='superadmin' FOR UPDATE;
  IF FOUND THEN
    IF target.email <> canonical THEN RAISE EXCEPTION 'Owner already configured' USING ERRCODE='42501'; END IF;
    RETURN target.id;
  END IF;
  INSERT INTO tanuki_staff.members(email,role) VALUES(canonical,'superadmin') RETURNING * INTO target;
  INSERT INTO tanuki_staff.audit(actor,target,action) VALUES(target.id,target.id,'bootstrap');
  RETURN target.id;
END $$;
-- Called only by hosted servers after verifying signed Google ID token and email.
-- Binding is permanent, including after revocation; an email takeover cannot
-- replace the original account's Google subject.
CREATE OR REPLACE FUNCTION tanuki_staff.login(p_email text,p_digest text)
RETURNS TABLE(id uuid,role text,generation bigint)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE target tanuki_staff.members%ROWTYPE;
BEGIN
  IF p_email IS NULL OR p_digest IS NULL OR p_digest !~ '^[a-f0-9]{64}$' THEN RETURN; END IF;
  SELECT m.* INTO target FROM tanuki_staff.members m WHERE m.email=lower(btrim(p_email)) AND m.active FOR UPDATE;
  IF NOT FOUND THEN RETURN; END IF;
  IF target.subject_digest IS NOT NULL AND target.subject_digest <> p_digest THEN RETURN; END IF;
  IF target.subject_digest IS NULL THEN
    BEGIN
      UPDATE tanuki_staff.members m SET subject_digest=p_digest WHERE m.id=target.id;
    EXCEPTION WHEN unique_violation THEN RETURN;
    END;
    INSERT INTO tanuki_staff.audit(actor,target,action) VALUES(target.id,target.id,'bind');
  END IF;
  RETURN QUERY SELECT target.id,target.role,target.generation;
END $$;
-- FOR SHARE ensures an in-flight privileged write can hold this authorization
-- until its transaction commits. A revoke/regrant waits, then rotates the epoch.
CREATE OR REPLACE FUNCTION tanuki_staff.current_member(p_digest text)
RETURNS TABLE(id uuid,role text,generation bigint)
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
  SELECT m.id,m.role,m.generation FROM tanuki_staff.members m
  WHERE m.subject_digest=p_digest AND m.active FOR SHARE
$$;
CREATE OR REPLACE FUNCTION tanuki_staff.list_members(p_actor text,p_generation bigint)
RETURNS TABLE(id uuid,email text,role text,active boolean,bound boolean,created_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
BEGIN
  PERFORM 1 FROM tanuki_staff.members m WHERE m.subject_digest=p_actor AND m.active
    AND m.role='superadmin' AND m.generation=p_generation FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Not authorized' USING ERRCODE='42501'; END IF;
  RETURN QUERY SELECT m.id,m.email,m.role,m.active,m.subject_digest IS NOT NULL,m.created_at
    FROM tanuki_staff.members m ORDER BY (m.role='superadmin') DESC,m.created_at,m.id;
END $$;
CREATE OR REPLACE FUNCTION tanuki_staff.set_admin(p_actor text,p_generation bigint,p_email text,p_active boolean)
RETURNS TABLE(id uuid,email text,role text,active boolean,bound boolean,created_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor_id uuid; target tanuki_staff.members%ROWTYPE; canonical text := lower(btrim(p_email));
BEGIN
  SELECT m.id INTO actor_id FROM tanuki_staff.members m WHERE m.subject_digest=p_actor AND m.active
    AND m.role='superadmin' AND m.generation=p_generation FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Not authorized' USING ERRCODE='42501'; END IF;
  IF canonical IS NULL OR length(canonical)>254 OR canonical !~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$' OR p_active IS NULL THEN
    RAISE EXCEPTION 'Invalid staff email or state' USING ERRCODE='22023';
  END IF;
  SELECT m.* INTO target FROM tanuki_staff.members m WHERE m.email=canonical FOR UPDATE;
  IF FOUND THEN
    IF target.role='superadmin' THEN RAISE EXCEPTION 'Owner cannot be changed' USING ERRCODE='42501'; END IF;
    IF target.active IS DISTINCT FROM p_active THEN
      UPDATE tanuki_staff.members m SET active=p_active,generation=m.generation+1 WHERE m.id=target.id RETURNING m.* INTO target;
      INSERT INTO tanuki_staff.audit(actor,target,action) VALUES(actor_id,target.id,CASE WHEN p_active THEN 'grant' ELSE 'revoke' END);
    END IF;
  ELSIF p_active THEN
    INSERT INTO tanuki_staff.members(email,role) VALUES(canonical,'admin') RETURNING * INTO target;
    INSERT INTO tanuki_staff.audit(actor,target,action) VALUES(actor_id,target.id,'grant');
  ELSE
    RETURN;
  END IF;
  RETURN QUERY SELECT target.id,target.email,target.role,target.active,target.subject_digest IS NOT NULL,target.created_at;
END $$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA tanuki_staff FROM PUBLIC;
