-- Announcement reactions + read receipts, host phone for Crash Pads, and a public invite preview.
--
--   1. public.event_post_reactions: one emoji per person per announcement (event_posts). Clearing a
--      reaction sets emoji to null (an UPDATE), so realtime subscribers filtered by event_id see it.
--   2. public.event_post_reads: when a member first saw an announcement ("Seen by").
--      Both tables carry event_id (filled by a trigger from the post, never by the client) so the app
--      can subscribe to one event and RLS can check membership cheaply.
--      Only members (or the owner) of the post's event can read; you can only write your own rows.
--   3. event_stay_details.host_phone: the host's number, shown to Crash Pad members (member-only RLS).
--   4. public.preview_event_invite(token): title, type and host first name for an invitation link, so
--      the web join page can say "You're invited to stay at Sam's" before the guest signs in.

-- 1 + 2. Tables -------------------------------------------------------------------------------------

create table if not exists public.event_post_reactions (
  post_id uuid not null references public.event_posts(id) on delete cascade,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  event_id uuid not null references public.events(id) on delete cascade,
  emoji text check (emoji is null or (char_length(emoji) between 1 and 16)),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (post_id, profile_id)
);
create index if not exists event_post_reactions_event on public.event_post_reactions(event_id);
create index if not exists event_post_reactions_profile on public.event_post_reactions(profile_id);

create table if not exists public.event_post_reads (
  post_id uuid not null references public.event_posts(id) on delete cascade,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  event_id uuid not null references public.events(id) on delete cascade,
  read_at timestamptz not null default now(),
  primary key (post_id, profile_id)
);
create index if not exists event_post_reads_event on public.event_post_reads(event_id);
create index if not exists event_post_reads_profile on public.event_post_reads(profile_id);

-- event_id always comes from the post; post_id and profile_id never change after insert.
create or replace function private.fill_event_post_social()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    new.post_id := old.post_id;
    new.profile_id := old.profile_id;
    new.event_id := old.event_id;
  else
    select p.event_id into new.event_id from public.event_posts p where p.id = new.post_id;
    if new.event_id is null then raise exception 'Announcement not found'; end if;
  end if;
  if tg_table_name = 'event_post_reactions' then new.updated_at := now(); end if;
  return new;
end;
$$;
revoke execute on function private.fill_event_post_social() from public, anon, authenticated;

drop trigger if exists fill_event_post_reactions on public.event_post_reactions;
create trigger fill_event_post_reactions before insert or update on public.event_post_reactions
  for each row execute function private.fill_event_post_social();
drop trigger if exists fill_event_post_reads on public.event_post_reads;
create trigger fill_event_post_reads before insert or update on public.event_post_reads
  for each row execute function private.fill_event_post_social();

create or replace function private.can_see_event(target_event_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.is_event_member(target_event_id)
    or exists (select 1 from public.events e where e.id = target_event_id and e.owner_id = (select auth.uid()));
$$;
revoke execute on function private.can_see_event(uuid) from public, anon;
grant execute on function private.can_see_event(uuid) to authenticated;

alter table public.event_post_reactions enable row level security;
alter table public.event_post_reads enable row level security;
revoke all on public.event_post_reactions from anon, authenticated, public;
revoke all on public.event_post_reads from anon, authenticated, public;
grant select, delete on public.event_post_reactions to authenticated;
grant insert (post_id, profile_id, emoji) on public.event_post_reactions to authenticated;
grant update (emoji) on public.event_post_reactions to authenticated;
grant select on public.event_post_reads to authenticated;
grant insert (post_id, profile_id) on public.event_post_reads to authenticated;

drop policy if exists "Event members read reactions" on public.event_post_reactions;
create policy "Event members read reactions" on public.event_post_reactions for select to authenticated
  using ((select private.can_see_event(event_id)));
drop policy if exists "Members react as themselves" on public.event_post_reactions;
create policy "Members react as themselves" on public.event_post_reactions for insert to authenticated
  with check (profile_id = (select auth.uid()) and (select private.can_see_event(event_id)));
drop policy if exists "Members change their reaction" on public.event_post_reactions;
create policy "Members change their reaction" on public.event_post_reactions for update to authenticated
  using (profile_id = (select auth.uid()))
  with check (profile_id = (select auth.uid()) and (select private.can_see_event(event_id)));
drop policy if exists "Members remove their reaction" on public.event_post_reactions;
create policy "Members remove their reaction" on public.event_post_reactions for delete to authenticated
  using (profile_id = (select auth.uid()));

drop policy if exists "Event members read receipts" on public.event_post_reads;
create policy "Event members read receipts" on public.event_post_reads for select to authenticated
  using ((select private.can_see_event(event_id)));
drop policy if exists "Members record their own reads" on public.event_post_reads;
create policy "Members record their own reads" on public.event_post_reads for insert to authenticated
  with check (profile_id = (select auth.uid()) and (select private.can_see_event(event_id)));

do $$
begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'event_post_reactions') then
    alter publication supabase_realtime add table public.event_post_reactions;
  end if;
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'event_post_reads') then
    alter publication supabase_realtime add table public.event_post_reads;
  end if;
end $$;

-- 3. Host phone ---------------------------------------------------------------------------------------

alter table public.event_stay_details add column if not exists host_phone text;
alter table public.event_stay_details drop constraint if exists event_stay_details_host_phone_length;
alter table public.event_stay_details add constraint event_stay_details_host_phone_length check (host_phone is null or char_length(host_phone) <= 40);

-- 4. Invite preview for the web join page -------------------------------------------------------------

create or replace function public.preview_event_invite(invite_token text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare room public.events%rowtype; host public.profiles%rowtype;
begin
  if invite_token is null or lower(btrim(invite_token)) !~ '^[a-f0-9]{32}$' then return null; end if;
  select e.* into room from public.event_invites i join public.events e on e.id = i.event_id
    where i.token = lower(btrim(invite_token)) and i.revoked_at is null;
  if room.id is null or room.status = 'cancelled' or room.event_type = 'outings' then return null; end if;
  select * into host from public.profiles where id = room.owner_id;
  return jsonb_build_object(
    'title', room.title,
    'event_type', room.event_type,
    'event_status', room.status,
    'starts_at', room.starts_at,
    'host_name', nullif(split_part(btrim(coalesce(host.display_name, '')), ' ', 1), ''),
    'host_avatar', host.avatar_url
  );
end;
$$;
revoke execute on function public.preview_event_invite(text) from public;
grant execute on function public.preview_event_invite(text) to anon, authenticated;

insert into supabase_migrations.schema_migrations(version, name, statements)
values ('20261122120000', 'event_post_reactions_reads', array['-- see supabase/migrations/20261122120000_event_post_reactions_reads.sql'])
on conflict (version) do nothing;

notify pgrst, 'reload schema';
