-- Organizer-only projections and evaluation storage. Does not change player rows.
CREATE SCHEMA IF NOT EXISTS tanuki_admin;
REVOKE ALL ON SCHEMA tanuki_admin FROM PUBLIC;

CREATE OR REPLACE VIEW tanuki_admin.event_scopes
WITH (security_barrier = true) AS
SELECT scope, count(*)::int AS entrants
FROM public.tanuki_players
WHERE scope ~ '^[A-Za-z0-9_-]{1,64}:(event|event-google)$'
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
         'filed', item.value->'filed'
       ) ORDER BY slot.n) AS cases
FROM public.tanuki_players p
CROSS JOIN LATERAL generate_series(1, 6) AS slot(n)
CROSS JOIN LATERAL (SELECT p.data->'cases'->(slot.n - 1) AS value) AS item
WHERE p.scope ~ '^[A-Za-z0-9_-]{1,64}:(event|event-google)$'
GROUP BY p.scope, p.token, p.data->>'id', p.data->>'name', p.data->'start';

CREATE OR REPLACE VIEW tanuki_admin.participant_details
WITH (security_barrier = true) AS
SELECT p.scope, md5(p.token) AS key, slot.n AS id,
       item.value->'notes' AS notes, item.value->'flagSubmissions' AS submissions
FROM public.tanuki_players p
CROSS JOIN LATERAL generate_series(1, 6) AS slot(n)
CROSS JOIN LATERAL (SELECT p.data->'cases'->(slot.n - 1) AS value) AS item
WHERE p.scope ~ '^[A-Za-z0-9_-]{1,64}:(event|event-google)$';

CREATE TABLE IF NOT EXISTS tanuki_admin.reviews (
  scope text NOT NULL,
  participant text NOT NULL,
  case_id smallint NOT NULL CHECK (case_id BETWEEN 1 AND 6),
  review jsonb NOT NULL,
  updated_at bigint NOT NULL,
  reviewer_id text NOT NULL,
  PRIMARY KEY(scope, participant, case_id)
);

CREATE TABLE IF NOT EXISTS tanuki_admin.login_throttle (
  key text PRIMARY KEY,
  window_start bigint NOT NULL,
  attempts integer NOT NULL CHECK (attempts BETWEEN 1 AND 9)
);

REVOKE ALL ON ALL TABLES IN SCHEMA tanuki_admin FROM PUBLIC;
