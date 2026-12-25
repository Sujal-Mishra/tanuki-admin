-- Install only on the isolated CSI Round 2 database, not the historical
-- six-case database. Restrict organizer projections to one active round.
CREATE SCHEMA IF NOT EXISTS tanuki_admin;
REVOKE ALL ON SCHEMA tanuki_admin FROM PUBLIC;

CREATE OR REPLACE VIEW tanuki_admin.event_scopes
WITH (security_barrier = true) AS
SELECT scope, count(*)::int AS entrants
FROM public.tanuki_players
WHERE scope = 'csi-round2-stage2:event-google' AND data->>'campaign'='restricted'
GROUP BY scope;

CREATE OR REPLACE VIEW tanuki_admin.participants
WITH (security_barrier = true) AS
SELECT p.scope, md5(p.token) AS key, p.data->>'id' AS id,
       p.data->>'name' AS name, p.data->'start' AS entered,
       jsonb_agg(jsonb_build_object(
         'id', slot.n, 'solved', item.value->'solved',
         'attempts', item.value->'attempts',
         'hints', CASE WHEN jsonb_typeof(item.value->'hints') = 'array'
           THEN jsonb_array_length(item.value->'hints') ELSE 0 END,
         'link', CASE WHEN jsonb_typeof(item.value->'link') = 'string'
           AND length(item.value->>'link') <= 800 THEN item.value->>'link' END,
         'filed', item.value->'filed',
         'instanceId', assignment.instance_id,
         'actionsUsed', assignment.used,
         'retiredInstances', assignment.retired
       ) ORDER BY slot.n) AS cases
FROM public.tanuki_players p
CROSS JOIN LATERAL generate_series(1,10) AS slot(n)
CROSS JOIN LATERAL (SELECT p.data->'cases'->(slot.n-1) AS value) AS item
CROSS JOIN LATERAL (
 SELECT max(i.instance_id) FILTER (WHERE i.retired_at IS NULL) AS instance_id,
   coalesce(sum(CASE WHEN i.retired_at IS NULL AND jsonb_typeof(i.data->'history')='array'
    THEN jsonb_array_length(i.data->'history') ELSE 0 END),0)::int AS used,
   (count(*) FILTER (WHERE i.retired_at IS NOT NULL))::int AS retired
 FROM public.tanuki_case_instances i
 WHERE i.scope=p.scope AND i.token=p.token AND i.case_index=slot.n-1
) assignment
WHERE p.scope='csi-round2-stage2:event-google' AND p.data->>'campaign'='restricted'
GROUP BY p.scope,p.token,p.data->>'id',p.data->>'name',p.data->'start';

CREATE OR REPLACE VIEW tanuki_admin.participant_details
WITH (security_barrier = true) AS
SELECT p.scope,md5(p.token) AS key,slot.n AS id,
  item.value->'notes' AS notes,
  CASE WHEN slot.n<=5 THEN item.value->'flagSubmissions'
    ELSE (SELECT coalesce(jsonb_agg(jsonb_build_object(
        'valueDigest', attempt.value->'valueDigest',
        'at', attempt.value->'at',
        'correct', attempt.value->'correct'
      ) ORDER BY attempt.ordinality),'[]'::jsonb)
      FROM jsonb_array_elements(CASE WHEN jsonb_typeof(item.value->'flagSubmissions')='array'
        THEN item.value->'flagSubmissions' ELSE '[]'::jsonb END)
        WITH ORDINALITY AS attempt(value,ordinality)) END AS submissions
FROM public.tanuki_players p
CROSS JOIN LATERAL generate_series(1,10) AS slot(n)
CROSS JOIN LATERAL (SELECT p.data->'cases'->(slot.n-1) AS value) item
WHERE p.scope='csi-round2-stage2:event-google' AND p.data->>'campaign'='restricted';

CREATE OR REPLACE VIEW tanuki_admin.organizer_student_names
WITH (security_barrier = true) AS
SELECT scope,md5(token) AS key,data->>'organizerGoogleName' AS student_name
FROM public.tanuki_players
WHERE scope='csi-round2-stage2:event-google' AND data->>'campaign'='restricted'
  AND jsonb_typeof(data->'organizerGoogleName')='string'
  AND char_length(data->>'organizerGoogleName') BETWEEN 1 AND 96;

CREATE TABLE IF NOT EXISTS tanuki_admin.reviews (
  scope text NOT NULL CHECK (scope='csi-round2-stage2:event-google'),
  participant text NOT NULL CHECK (participant ~ '^[a-f0-9]{32}$'),
  case_id smallint NOT NULL CHECK (case_id BETWEEN 1 AND 10),
  review jsonb NOT NULL, updated_at bigint NOT NULL, reviewer_id text NOT NULL,
  PRIMARY KEY(scope,participant,case_id)
);
REVOKE ALL ON tanuki_admin.event_scopes,tanuki_admin.participants,tanuki_admin.participant_details,
  tanuki_admin.organizer_student_names,tanuki_admin.reviews FROM PUBLIC;
