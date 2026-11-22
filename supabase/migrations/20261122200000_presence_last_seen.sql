-- Presence: "Online" / "Last seen" in direct chats.
--
-- Storage: last_seen_at lives in private.presence (not on public.profiles), because every signed-in
-- person can select all profile columns. Clients cannot read or write it directly; it is only set by
-- public.touch_presence() and only read through public.get_presence() / the realtime policies below.
--
-- Privacy (WhatsApp-style, reciprocal): profiles.show_presence (default true, owner-writable through
-- the existing "Users can update their own profile" policy). When it is off, nobody sees that person's
-- online state or last seen, AND that person cannot see anyone else's either.
--
-- Who may see presence (never strangers), both people having show_presence on, neither blocking the
-- other (moment blocks), and at least one of:
--   * accepted friends;
--   * the target has sent the viewer a direct message (a stranger messaging you does not let them
--     see your presence, but someone you've written to can see yours);
--   * both are people in the same event.

alter table public.profiles add column if not exists show_presence boolean not null default true;

create table if not exists private.presence (
  profile_id uuid primary key references public.profiles(id) on delete cascade,
  last_seen_at timestamptz not null default now()
);
revoke all on table private.presence from public, anon, authenticated;

create or replace function private.can_view_presence(target uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select (select auth.uid()) is not null
    and target is not null
    and target <> (select auth.uid())
    and exists (select from public.profiles p where p.id = target and p.show_presence)
    and exists (select from public.profiles p where p.id = (select auth.uid()) and p.show_presence)
    and not private.moment_blocked(target, (select auth.uid()))
    and (
      exists (
        select from public.friendships f
        where f.user_one = least(target, (select auth.uid()))
          and f.user_two = greatest(target, (select auth.uid()))
          and f.status = 'accepted'
      )
      or exists (
        select from public.direct_messages m
        where m.sender_id = target and m.recipient_id = (select auth.uid())
      )
      or exists (
        select from public.event_people a
        join public.event_people b on b.event_id = a.event_id
        where a.user_id = target and b.user_id = (select auth.uid())
      )
    );
$$;
revoke all on function private.can_view_presence(uuid) from public, anon, authenticated;
grant execute on function private.can_view_presence(uuid) to authenticated;

-- Realtime topic helper: 'presence:<uuid>' readable by its owner or by an allowed viewer.
create or replace function private.presence_topic_readable(topic text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
  target uuid;
begin
  if topic is null or topic !~ '^presence:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return false;
  end if;
  target := substr(topic, 10)::uuid;
  return target = (select auth.uid()) or private.can_view_presence(target);
end;
$$;
revoke all on function private.presence_topic_readable(text) from public, anon, authenticated;
grant execute on function private.presence_topic_readable(text) to authenticated;

create or replace function private.presence_topic_trackable(topic text) returns boolean
language sql stable security definer set search_path = '' as $$
  select (select auth.uid()) is not null
    and topic = 'presence:' || (select auth.uid())::text
    and exists (select from public.profiles p where p.id = (select auth.uid()) and p.show_presence);
$$;
revoke all on function private.presence_topic_trackable(text) from public, anon, authenticated;
grant execute on function private.presence_topic_trackable(text) to authenticated;

drop policy if exists presence_read on realtime.messages;
create policy presence_read on realtime.messages for select to authenticated
using (realtime.messages.extension = 'presence' and private.presence_topic_readable((select realtime.topic())));

drop policy if exists presence_track on realtime.messages;
create policy presence_track on realtime.messages for insert to authenticated
with check (realtime.messages.extension = 'presence' and private.presence_topic_trackable((select realtime.topic())));

-- Heartbeat. Rate-limited server-side: a write happens at most once per 20 seconds per person.
create or replace function public.touch_presence() returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
begin
  if me is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  if not exists (select from public.profiles p where p.id = me) then return; end if;
  insert into private.presence as pr (profile_id, last_seen_at) values (me, now())
  on conflict (profile_id) do update set last_seen_at = excluded.last_seen_at
  where pr.last_seen_at < now() - interval '20 seconds';
end;
$$;
revoke all on function public.touch_presence() from public, anon, authenticated;
grant execute on function public.touch_presence() to authenticated;

-- Returns one row only when the viewer may see the target's presence; otherwise no rows.
-- online_hint: heartbeat within the last 90 s (the live answer comes from Realtime Presence).
create or replace function public.get_presence(target uuid)
returns table (online_hint boolean, last_seen_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select pr.last_seen_at > now() - interval '90 seconds', pr.last_seen_at
  from private.presence pr
  where pr.profile_id = target and private.can_view_presence(target);
$$;
revoke all on function public.get_presence(uuid) from public, anon, authenticated;
grant execute on function public.get_presence(uuid) to authenticated;

insert into supabase_migrations.schema_migrations(version, name, statements)
values ('20261122200000', 'presence_last_seen', array['-- see supabase/migrations/20261122200000_presence_last_seen.sql'])
on conflict (version) do nothing;

notify pgrst, 'reload schema';
