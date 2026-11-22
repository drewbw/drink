-- Presence fix: "Last seen" for everyone, not only people on the newest build.
--
-- Root cause: private.presence only gets a row once someone runs a build with the touch_presence()
-- heartbeat. In production only one person had a row, so get_presence() returned nothing for every
-- chat partner and the chat header fell back to the @handle.
--
-- 1. get_presence() now derives last_seen_at from the latest of: the heartbeat, the auth session
--    refresh / sign-in, push-token refresh (written on every app open), direct messages sent or read,
--    DM reactions, drink orders, drinks served, moment posts / views / reactions, event posts and
--    outing chat messages. online_hint still requires a live heartbeat (90 s).
-- 2. can_view_presence(): any direct message between the two people, in either direction, now counts
--    (alongside accepted friends and a shared event). Still requires show_presence on both sides and
--    no moment block in either direction.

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
        select from public.direct_messages m
        where m.sender_id = (select auth.uid()) and m.recipient_id = target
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

-- Best-known "last active" time for a person, from every trace of app use we already store.
create or replace function private.last_active_at(target uuid) returns timestamptz
language sql stable security definer set search_path = '' as $$
  select least(now(), greatest(
    (select pr.last_seen_at from private.presence pr where pr.profile_id = target),
    (select u.last_sign_in_at from auth.users u where u.id = target),
    (select max(greatest(s.refreshed_at, s.updated_at)) from auth.sessions s where s.user_id = target),
    (select max(t.updated_at) from public.device_push_tokens t where t.user_id = target),
    (select max(m.created_at) from public.direct_messages m where m.sender_id = target),
    (select max(m.read_at) from public.direct_messages m where m.recipient_id = target),
    (select max(r.created_at) from public.direct_message_reactions r where r.profile_id = target),
    (select max(d.created_at) from public.drink_requests d where d.requester_id = target),
    (select max(e.created_at) from public.event_drinks e where e.served_by = target),
    (select max(coalesce(mp.published_at, mp.created_at)) from private.moment_posts mp where mp.author_id = target),
    (select max(greatest(mr.seen_at, mr.reacted_at)) from private.moment_recipients mr where mr.user_id = target),
    (select max(ep.created_at) from public.event_posts ep where ep.author_id = target),
    (select max(om.created_at) from public.outing_messages om where om.sender_id = target)
  ));
$$;
revoke all on function private.last_active_at(uuid) from public, anon, authenticated;

-- One row when the viewer may see the target's presence; otherwise no rows.
create or replace function public.get_presence(target uuid)
returns table (online_hint boolean, last_seen_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select coalesce((select pr.last_seen_at > now() - interval '90 seconds'
                   from private.presence pr where pr.profile_id = target), false),
         private.last_active_at(target)
  where private.can_view_presence(target);
$$;
revoke all on function public.get_presence(uuid) from public, anon, authenticated;
grant execute on function public.get_presence(uuid) to authenticated;

insert into supabase_migrations.schema_migrations(version, name, statements)
values ('20261122230000', 'presence_fix', array['-- see supabase/migrations/20261122230000_presence_fix.sql'])
on conflict (version) do nothing;

notify pgrst, 'reload schema';
