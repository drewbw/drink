-- Preserve the live API, including visibility/permissions changes; only repair pending prepare.
DO $migration$
DECLARE definition text; original text := $old$      if saved.author_id<>actor or saved.deleted_at is not null then raise exception 'Post unavailable.'; end if;
      return to_jsonb(saved);$old$;
replacement text := $new$      if saved.author_id<>actor or saved.deleted_at is not null then raise exception 'Post unavailable.'; end if;
      -- A retry can contain a newly compressed or filtered image. Published posts stay immutable.
      if saved.published_at is null then
        if saved.kind<>payload->>'kind' or saved.mime<>payload->>'mime' then raise exception 'Draft media type changed. Choose the photo again.'; end if;
        update private.moment_posts
        set bytes=(payload->>'bytes')::bigint, duration=coalesce((payload->>'duration')::float,0),
            created_at=now(), cleaned_at=null
        where id=post returning * into saved;
      end if;
      return to_jsonb(saved);$new$;
BEGIN
  definition := pg_get_functiondef('private.moments_api(text,jsonb)'::regprocedure);
  IF position(original in definition)=0 THEN RAISE EXCEPTION 'Unexpected Moments prepare implementation; no changes applied.'; END IF;
  EXECUTE replace(definition, original, replacement);
END
$migration$;
