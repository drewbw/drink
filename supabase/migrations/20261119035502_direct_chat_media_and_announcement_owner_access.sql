create function private.direct_message_upload_exists(object_path text) returns boolean
language sql stable security definer set search_path = '' as $$
  select starts_with(object_path, (select auth.uid())::text || '/') and exists (
    select from storage.objects o where o.bucket_id = 'direct-message-media' and o.name = object_path
  );
$$;
revoke all on function private.direct_message_upload_exists(text) from public, anon, authenticated;
grant execute on function private.direct_message_upload_exists(text) to authenticated;

alter policy "Send direct messages as yourself" on public.direct_messages
with check (
  sender_id = (select auth.uid()) and
  (media_path is null or private.direct_message_upload_exists(media_path))
);

alter policy "Event members read announcements" on public.event_posts
using (
  private.is_event_member(event_id)
  or exists (select from public.events e where e.id = event_id and e.owner_id = (select auth.uid()))
);

alter policy "Event members post announcements" on public.event_posts
with check (
  author_id = (select auth.uid()) and (
    private.is_event_member(event_id)
    or exists (select from public.events e where e.id = event_id and e.owner_id = (select auth.uid()))
  )
);
