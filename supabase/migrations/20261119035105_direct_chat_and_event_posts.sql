create table public.direct_messages (
  id uuid primary key,
  sender_id uuid not null references public.profiles(id) on delete cascade,
  recipient_id uuid not null references public.profiles(id) on delete cascade,
  body text not null default '' check (char_length(body) <= 4000),
  media_path text unique,
  media_kind text,
  created_at timestamptz not null default now(),
  read_at timestamptz,
  check (sender_id <> recipient_id),
  check (btrim(body) <> '' or media_path is not null),
  check (
    (media_path is null and media_kind is null)
    or (media_path is not null and media_kind is not null
      and starts_with(media_path, sender_id::text || '/' || recipient_id::text || '/' || id::text || '.')
      and split_part(media_path, '.', 2) in ('jpg','png','webp','gif','heic','heif','avif','mp4','mov','webm','3gp')
      and split_part(media_path, '.', 3) = ''
      and ((media_kind = 'video' and split_part(media_path, '.', 2) in ('mp4','mov','webm','3gp'))
        or (media_kind = 'photo' and split_part(media_path, '.', 2) in ('jpg','png','webp','gif','heic','heif','avif'))))
  )
);

create index direct_messages_sender_peer on public.direct_messages(sender_id, recipient_id, created_at desc, id desc);
create index direct_messages_recipient_peer on public.direct_messages(recipient_id, sender_id, created_at desc, id desc);

alter table public.direct_messages enable row level security;
revoke all on public.direct_messages from anon, authenticated, public;
grant select on public.direct_messages to authenticated;
grant insert (id, sender_id, recipient_id, body, media_path, media_kind) on public.direct_messages to authenticated;
grant update (read_at) on public.direct_messages to authenticated;

create policy "Participants read direct messages"
on public.direct_messages for select to authenticated
using (sender_id = (select auth.uid()) or recipient_id = (select auth.uid()));

create policy "Send direct messages as yourself"
on public.direct_messages for insert to authenticated
with check (
  sender_id = (select auth.uid()) and
  (media_path is null or exists (
    select from storage.objects o where o.bucket_id = 'direct-message-media' and o.name = media_path
  ))
);

create policy "Recipients acknowledge direct messages"
on public.direct_messages for update to authenticated
using (recipient_id = (select auth.uid()) and read_at is null)
with check (recipient_id = (select auth.uid()) and read_at is not null);

create function private.timestamp_direct_message_receipt() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.read_at := clock_timestamp();
  return new;
end;
$$;

revoke all on function private.timestamp_direct_message_receipt() from public, anon, authenticated;
create trigger timestamp_direct_message_receipt before update of read_at on public.direct_messages
for each row execute function private.timestamp_direct_message_receipt();

create function public.list_direct_conversations(before_time timestamptz default null, before_id uuid default null)
returns table (
  id uuid, sender_id uuid, recipient_id uuid, body text, media_path text,
  media_kind text, created_at timestamptz, read_at timestamptz,
  profile_id uuid, display_name text, handle text, avatar_url text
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
  select m.id,m.sender_id,m.recipient_id,m.body,m.media_path,m.media_kind,m.created_at,m.read_at,
    p.id,p.display_name,p.handle,p.avatar_url
  from latest m join public.profiles p on p.id = m.peer
  where before_time is null or (m.created_at, m.id) < (before_time, before_id)
  order by m.created_at desc,m.id desc
  limit 40;
$$;
revoke all on function public.list_direct_conversations(timestamptz, uuid) from public, anon;
grant execute on function public.list_direct_conversations(timestamptz, uuid) to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('direct-message-media', 'direct-message-media', false, 20971520,
  array['image/jpeg','image/png','image/webp','image/gif','image/heic','image/heif','image/avif','video/mp4','video/quicktime','video/webm','video/3gpp']);

create policy "Upload your direct message media"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'direct-message-media' and (storage.foldername(name))[1] = (select auth.uid())::text
  and name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|png|webp|gif|heic|heif|avif|mp4|mov|webm|3gp)$'
  and exists (select from public.profiles p where p.id::text = (storage.foldername(name))[2])
);

create policy "Participants can open direct message media"
on storage.objects for select to authenticated
using (
  bucket_id = 'direct-message-media' and (
    (storage.foldername(name))[1] = (select auth.uid())::text
    or ((storage.foldername(name))[2] = (select auth.uid())::text and exists (
      select from public.direct_messages m
      where m.media_path = name and m.recipient_id = (select auth.uid())
    ))
  )
);

create table public.event_posts (
  id uuid primary key,
  event_id uuid not null references public.events(id) on delete cascade,
  author_id uuid not null references public.profiles(id) on delete cascade,
  body text not null check (btrim(body) <> '' and char_length(body) <= 1000),
  created_at timestamptz not null default now()
);
create index event_posts_feed on public.event_posts(event_id, created_at desc, id desc);
create index event_posts_author on public.event_posts(author_id);

alter table public.event_posts enable row level security;
revoke all on public.event_posts from anon, authenticated, public;
grant select on public.event_posts to authenticated;
grant insert (id, event_id, author_id, body) on public.event_posts to authenticated;
create policy "Event members read announcements"
on public.event_posts for select to authenticated
using (private.is_event_member(event_id));
create policy "Event members post announcements"
on public.event_posts for insert to authenticated
with check (author_id = (select auth.uid()) and private.is_event_member(event_id));

alter publication supabase_realtime add table public.direct_messages, public.event_posts;
