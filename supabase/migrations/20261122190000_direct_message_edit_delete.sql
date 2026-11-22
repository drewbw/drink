-- Direct messages: edit your own message within 15 minutes of sending it, and delete it for everyone.
-- Deleting leaves a tombstone row (deleted_at set, content cleared) so the thread stays coherent and replies
-- that quote it can say "Message deleted". Both changes go through security definer RPCs: clients still
-- can only UPDATE read_at directly (column grant + the recipients-only policy).

alter table public.direct_messages add column if not exists edited_at timestamptz;
alter table public.direct_messages add column if not exists deleted_at timestamptz;

-- A tombstone has no content, so the "must have text or media" rule only applies to live messages.
alter table public.direct_messages drop constraint if exists direct_messages_check1;
alter table public.direct_messages drop constraint if exists direct_messages_content_check;
alter table public.direct_messages add constraint direct_messages_content_check
  check (deleted_at is not null or btrim(body) <> '' or media_path is not null);
-- And a tombstone really holds nothing.
alter table public.direct_messages drop constraint if exists direct_messages_tombstone_check;
alter table public.direct_messages add constraint direct_messages_tombstone_check
  check (deleted_at is null or (body = '' and media_path is null and media_kind is null and reply_moment is null and edited_at is null));

-- Re-assert the column grants: body, media, edited_at and deleted_at are never writable by clients.
revoke update, delete, truncate on public.direct_messages from anon, authenticated, public;
grant update (read_at) on public.direct_messages to authenticated;

create or replace function public.edit_direct_message(message_id uuid, new_body text)
returns public.direct_messages
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  target public.direct_messages;
  cleaned text := btrim(coalesce(new_body, ''));
begin
  if me is null then
    raise exception 'not_signed_in' using errcode = '42501';
  end if;
  select * into target from public.direct_messages m where m.id = edit_direct_message.message_id for update;
  if not found or target.sender_id <> me then
    raise exception 'not_your_message' using errcode = '42501';
  end if;
  if target.deleted_at is not null then
    raise exception 'message_deleted' using errcode = 'P0001';
  end if;
  if now() > target.created_at + interval '15 minutes' then
    raise exception 'edit_window_closed' using errcode = 'P0001';
  end if;
  if char_length(cleaned) > 4000 then
    raise exception 'message_too_long' using errcode = '22001';
  end if;
  if cleaned = '' and target.media_path is null then
    raise exception 'message_empty' using errcode = '23514';
  end if;
  if cleaned = target.body then
    return target;
  end if;
  update public.direct_messages m set body = cleaned, edited_at = now()
  where m.id = edit_direct_message.message_id
  returning * into target;
  return target;
end;
$$;
revoke all on function public.edit_direct_message(uuid, text) from public, anon;
grant execute on function public.edit_direct_message(uuid, text) to authenticated;

create or replace function public.delete_direct_message(message_id uuid)
returns public.direct_messages
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  target public.direct_messages;
begin
  if me is null then
    raise exception 'not_signed_in' using errcode = '42501';
  end if;
  select * into target from public.direct_messages m where m.id = delete_direct_message.message_id for update;
  if not found or target.sender_id <> me then
    raise exception 'not_your_message' using errcode = '42501';
  end if;
  if target.deleted_at is not null then
    return target;
  end if;
  delete from public.direct_message_reactions r where r.message_id = delete_direct_message.message_id;
  -- A push that hasn't gone out yet has nothing left to announce. (Pushes only ever say "New message".)
  delete from private.drink2_push_jobs j
  where j.dedupe_key = 'direct-message:' || target.id::text and j.status = 'pending';
  update public.direct_messages m
  set body = '', media_path = null, media_kind = null, reply_moment = null, reply_to_message_id = null,
    edited_at = null, deleted_at = now()
  where m.id = delete_direct_message.message_id
  returning * into target;
  return target;
end;
$$;
revoke all on function public.delete_direct_message(uuid) from public, anon;
grant execute on function public.delete_direct_message(uuid) to authenticated;

-- The sender removes the media file of a deleted message (the storage API does the delete). Only files no
-- live message points at, so a sent photo can't vanish from under a message that still shows it.
drop policy if exists "Senders remove deleted direct message media" on storage.objects;
create policy "Senders remove deleted direct message media"
on storage.objects for delete to authenticated
using (
  bucket_id = 'direct-message-media'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and not exists (select from public.direct_messages m where m.media_path = name)
);

-- The inbox shows a tombstone for a deleted latest message, and knows about edits.
drop function if exists public.list_direct_conversations(timestamptz, uuid);
create function public.list_direct_conversations(before_time timestamptz default null, before_id uuid default null)
returns table (
  id uuid, sender_id uuid, recipient_id uuid, body text, media_path text,
  media_kind text, created_at timestamptz, read_at timestamptz,
  profile_id uuid, display_name text, handle text, avatar_url text,
  edited_at timestamptz, deleted_at timestamptz
)
language sql stable security invoker set search_path = '' as $$
  with participant_messages as (
    select m.*, m.recipient_id as peer from public.direct_messages m where m.sender_id = (select auth.uid())
    union all
    select m.*, m.sender_id as peer from public.direct_messages m where m.recipient_id = (select auth.uid())
  ), latest as (
    select distinct on (m.peer) m.* from participant_messages m
    order by m.peer, m.created_at desc, m.id desc
  )
  select m.id, m.sender_id, m.recipient_id,
    case when m.deleted_at is not null then 'Message deleted' else m.body end,
    m.media_path, m.media_kind, m.created_at, m.read_at,
    p.id, p.display_name, p.handle, p.avatar_url,
    m.edited_at, m.deleted_at
  from latest m join public.profiles p on p.id = m.peer
  where before_time is null or (m.created_at, m.id) < (before_time, before_id)
  order by m.created_at desc, m.id desc
  limit 40;
$$;
revoke all on function public.list_direct_conversations(timestamptz, uuid) from public, anon;
grant execute on function public.list_direct_conversations(timestamptz, uuid) to authenticated;

notify pgrst, 'reload schema';
