-- Lets the author edit the caption of one of their published moments.
-- Only the caption changes: media, audience, recipients and expiry stay as published.
-- Validation mirrors moments_api('publish'): raw length <= 120, stored trimmed.
create or replace function private.moments_caption(payload jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid:=(select auth.uid()); post uuid; raw text; saved private.moment_posts;
begin
  if actor is null then raise exception 'Please sign in again.' using errcode='42501'; end if;
  if jsonb_typeof(payload)<>'object' or octet_length(payload::text)>65536 then raise exception 'Invalid request.'; end if;
  if coalesce(jsonb_typeof(payload->'caption'),'null') not in ('string','null') then raise exception 'Invalid caption.'; end if;
  begin post:=(payload->>'id')::uuid; exception when invalid_text_representation then raise exception 'Post unavailable.'; end;
  if post is null then raise exception 'Post unavailable.'; end if;
  raw:=coalesce(payload->>'caption','');
  if char_length(raw)>120 then raise exception 'Keep your caption under 120 characters.'; end if;
  -- Same per-account serialization as other Moments mutations.
  perform pg_advisory_xact_lock(hashtextextended(actor::text,2701));
  update private.moment_posts set caption=btrim(raw)
  where id=post and author_id=actor and deleted_at is null and published_at is not null
  returning * into saved;
  if not found then raise exception 'Post unavailable.' using errcode='42501'; end if;
  return jsonb_build_object('id',saved.id,'caption',saved.caption);
end $$;
revoke all on function private.moments_caption(jsonb) from public,anon,authenticated;
grant execute on function private.moments_caption(jsonb) to authenticated;

-- Route the new 'caption' operation; everything else is unchanged.
create or replace function public.moments_api(operation text, payload jsonb default '{}'::jsonb) returns jsonb
language sql set search_path='' as $$
  select case when operation='caption' then private.moments_caption(payload) else private.moments_api(operation,payload) end;
$$;

notify pgrst, 'reload schema';
