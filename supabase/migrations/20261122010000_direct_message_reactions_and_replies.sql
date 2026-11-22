-- Chat: emoji reactions on direct messages and swipe-to-reply quotes.

-- 1) Replies: a message may quote an earlier message from the same conversation.
alter table public.direct_messages add column if not exists reply_to_message_id uuid
  references public.direct_messages(id) on delete set null;
create index if not exists direct_messages_reply_to on public.direct_messages(reply_to_message_id)
  where reply_to_message_id is not null;
grant insert (reply_to_message_id) on public.direct_messages to authenticated;

-- The quoted message must belong to this same two-person conversation. A definer helper avoids
-- the policy querying its own table (which Postgres rejects as infinite recursion).
create or replace function private.direct_message_reply_allowed(quoted uuid, sender uuid, recipient uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select (select auth.uid()) in (sender, recipient) and exists (
    select from public.direct_messages r
    where r.id = quoted
      and ((r.sender_id = sender and r.recipient_id = recipient)
        or (r.sender_id = recipient and r.recipient_id = sender))
  );
$$;
revoke all on function private.direct_message_reply_allowed(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function private.direct_message_reply_allowed(uuid, uuid, uuid) to authenticated;

alter policy "Send direct messages as yourself" on public.direct_messages
with check (
  sender_id = (select auth.uid())
  and private.can_receive_direct_message(recipient_id)
  and (media_path is null or private.direct_message_upload_exists(media_path))
  and (reply_to_message_id is null or private.direct_message_reply_allowed(reply_to_message_id, sender_id, recipient_id))
);

-- 2) Reactions: one emoji per person per message. Clearing a reaction sets emoji to null instead
-- of deleting the row: realtime can't apply RLS to DELETE events, so deletes would announce the
-- (message, person) keys to every subscriber, while updates stay RLS-filtered.
create table if not exists public.direct_message_reactions (
  message_id uuid not null references public.direct_messages(id) on delete cascade,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  emoji text check (emoji is null or (char_length(emoji) between 1 and 16 and btrim(emoji) <> '')),
  created_at timestamptz not null default now(),
  primary key (message_id, profile_id)
);
create index if not exists direct_message_reactions_profile on public.direct_message_reactions(profile_id);

alter table public.direct_message_reactions enable row level security;
revoke all on public.direct_message_reactions from anon, authenticated, public;
grant select, delete on public.direct_message_reactions to authenticated;
grant insert (message_id, profile_id, emoji) on public.direct_message_reactions to authenticated;
grant update (emoji) on public.direct_message_reactions to authenticated;

create policy "Participants read message reactions"
on public.direct_message_reactions for select to authenticated
using (exists (
  select from public.direct_messages m
  where m.id = message_id and (m.sender_id = (select auth.uid()) or m.recipient_id = (select auth.uid()))
));

create policy "React to messages as yourself"
on public.direct_message_reactions for insert to authenticated
with check (profile_id = (select auth.uid()) and exists (
  select from public.direct_messages m
  where m.id = message_id and (m.sender_id = (select auth.uid()) or m.recipient_id = (select auth.uid()))
));

create policy "Change your own reaction"
on public.direct_message_reactions for update to authenticated
using (profile_id = (select auth.uid()))
with check (profile_id = (select auth.uid()));

create policy "Remove your own reaction"
on public.direct_message_reactions for delete to authenticated
using (profile_id = (select auth.uid()));

-- Set (or with null, clear) my reaction on a message.
create or replace function public.set_direct_message_reaction(target_message uuid, reaction text)
returns void language plpgsql security invoker set search_path = '' as $$
begin
  if reaction is null or btrim(reaction) = '' then
    update public.direct_message_reactions set emoji = null
    where message_id = target_message and profile_id = (select auth.uid()) and emoji is not null;
  else
    insert into public.direct_message_reactions(message_id, profile_id, emoji)
    values (target_message, (select auth.uid()), reaction)
    on conflict (message_id, profile_id) do update set emoji = excluded.emoji;
  end if;
end;
$$;
revoke all on function public.set_direct_message_reaction(uuid, text) from public, anon;
grant execute on function public.set_direct_message_reaction(uuid, text) to authenticated;

-- Reactions in my conversation with one person, optionally only on messages since a time.
create or replace function public.list_direct_message_reactions(peer uuid, since timestamptz default null)
returns table (message_id uuid, profile_id uuid, emoji text, created_at timestamptz)
language sql stable security invoker set search_path = '' as $$
  select r.message_id, r.profile_id, r.emoji, r.created_at
  from public.direct_message_reactions r
  join public.direct_messages m on m.id = r.message_id
  where ((m.sender_id = (select auth.uid()) and m.recipient_id = peer)
      or (m.sender_id = peer and m.recipient_id = (select auth.uid())))
    and r.emoji is not null
    and (since is null or m.created_at >= since)
  order by r.created_at
  limit 2000;
$$;
revoke all on function public.list_direct_message_reactions(uuid, timestamptz) from public, anon;
grant execute on function public.list_direct_message_reactions(uuid, timestamptz) to authenticated;

do $$
begin
  if not exists (select from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'direct_message_reactions') then
    alter publication supabase_realtime add table public.direct_message_reactions;
  end if;
end;
$$;

notify pgrst, 'reload schema';
