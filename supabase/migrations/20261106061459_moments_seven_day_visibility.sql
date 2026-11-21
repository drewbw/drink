-- Preserve the deployed API and all existing authorization/idempotency behavior.
-- Only change the publish TTL; fail rather than overwrite an unexpected definition.
DO $migration$
DECLARE
  definition text := pg_get_functiondef('private.moments_api(text,jsonb)'::regprocedure);
  old_expiry text := 'expires_at=now()+interval ''48 hours''';
  new_expiry text := 'expires_at=now()+interval ''7 days''';
BEGIN
  IF strpos(definition, old_expiry) > 0 THEN
    IF (length(definition) - length(replace(definition, old_expiry, ''))) / length(old_expiry) <> 1 THEN
      RAISE EXCEPTION 'Unexpected Moments expiry definition; refusing to replace multiple expressions';
    END IF;
    EXECUTE replace(definition, old_expiry, new_expiry);
  ELSIF strpos(definition, new_expiry) = 0 THEN
    RAISE EXCEPTION 'Unexpected Moments publish expiry; migration requires review';
  END IF;
END
$migration$;

-- Extend currently visible posts from their original publication time.
-- Expired archives, deleted posts and pending uploads keep their existing state.
UPDATE private.moment_posts
SET expires_at = published_at + interval '7 days'
WHERE published_at IS NOT NULL
  AND deleted_at IS NULL
  AND expires_at > now()
  AND expires_at < published_at + interval '7 days';
