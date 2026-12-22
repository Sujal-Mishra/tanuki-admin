-- Private, additive projection; no writes to participant records or reviews.
-- Grant this view only to the currently provisioned restricted admin role.
CREATE OR REPLACE VIEW tanuki_admin.organizer_student_names
WITH (security_barrier = true) AS
SELECT scope, md5(token) AS key, data->>'organizerGoogleName' AS student_name
FROM public.tanuki_players
WHERE scope ~ '^[A-Za-z0-9_-]{1,64}:event-google$'
  AND jsonb_typeof(data->'organizerGoogleName') = 'string'
  AND char_length(data->>'organizerGoogleName') BETWEEN 1 AND 96;
REVOKE ALL ON tanuki_admin.organizer_student_names FROM PUBLIC;
