-- Event music permissions: the person playing decides who may play/pause, skip and change the volume:
-- everyone at the event, hosts only (hosts and bar team), or nobody but themselves. Enforced on every button press.

alter table public.event_now_playing add column if not exists allow_play text not null default 'everyone';
alter table public.event_now_playing add column if not exists allow_skip text not null default 'everyone';
alter table public.event_now_playing add column if not exists allow_volume text not null default 'everyone';
alter table public.event_now_playing drop constraint if exists event_now_playing_allow_check;
alter table public.event_now_playing add constraint event_now_playing_allow_check
  check (allow_play in ('everyone', 'hosts', 'nobody') and allow_skip in ('everyone', 'hosts', 'nobody') and allow_volume in ('everyone', 'hosts', 'nobody'));

-- Whether the signed-in person may press this kind of button on the event's player.
create or replace function private.event_music_allowed(target_event_id uuid, button text)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((
    select case
      when n.host_id = (select auth.uid()) then true
      when rule = 'everyone' then true
      when rule = 'hosts' then private.can_manage_event(target_event_id) or exists (select from public.events e where e.id = target_event_id and e.owner_id = (select auth.uid()))
      else false end
    from public.event_now_playing n,
      lateral (select case when button in ('play', 'pause') then n.allow_play when button in ('next', 'previous') then n.allow_skip else n.allow_volume end as rule) r
    where n.event_id = target_event_id), false);
$$;

drop policy if exists "Event people control the music" on public.event_music_commands;
create policy "Event people control the music" on public.event_music_commands for insert to authenticated
  with check (
    sender_id = (select auth.uid())
    and (private.is_event_member(event_id) or exists (select from public.events e where e.id = event_id and e.owner_id = (select auth.uid())))
    and private.event_music_allowed(event_id, action)
  );

-- Only the phone holding the player changes its rules.
drop function if exists public.set_event_music_permissions(uuid, text, text, text);
create or replace function public.set_event_music_permissions(target_event_id uuid, play_rule text, skip_rule text, volume_rule text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare saved public.event_now_playing;
begin
  if play_rule not in ('everyone', 'hosts', 'nobody') or skip_rule not in ('everyone', 'hosts', 'nobody') or volume_rule not in ('everyone', 'hosts', 'nobody') then
    raise exception 'Choose everyone, hosts or nobody.';
  end if;
  update public.event_now_playing set allow_play = play_rule, allow_skip = skip_rule, allow_volume = volume_rule, updated_at = now()
  where event_id = target_event_id and host_id = (select auth.uid()) returning * into saved;
  if not found then raise exception 'Only the person playing the music can change this.' using errcode = '42501'; end if;
  return jsonb_build_object('allow_play', saved.allow_play, 'allow_skip', saved.allow_skip, 'allow_volume', saved.allow_volume);
end $$;
revoke all on function public.set_event_music_permissions(uuid, text, text, text) from public, anon;
grant execute on function public.set_event_music_permissions(uuid, text, text, text) to authenticated;

create or replace function public.publish_event_music(target_event_id uuid, track jsonb)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  current_row public.event_now_playing;
  playing boolean := coalesce((track->>'is_playing')::boolean, false);
  level real := least(1, greatest(0, (track->>'volume')::real));
begin
  if me is null then return 'denied'; end if;
  if not (private.is_event_member(target_event_id) or exists (select from public.events e where e.id = target_event_id and e.owner_id = me)) then
    return 'denied';
  end if;
  if exists (select from public.events e where e.id = target_event_id and e.status in ('completed', 'cancelled')) then
    return 'denied';
  end if;
  if length(coalesce(track->>'artwork', '')) > 60000 then track := track - 'artwork'; end if;
  if length(coalesce(track->>'source_icon', '')) > 30000 then track := track - 'source_icon'; end if;

  select * into current_row from public.event_now_playing where event_id = target_event_id for update;
  if found and current_row.host_id <> me then
    if current_row.is_playing and current_row.updated_at > now() - interval '3 minutes' then return 'busy'; end if;
    if not playing then return 'busy'; end if;
  elsif not found and not playing then
    return 'idle';
  end if;

  insert into public.event_now_playing as n (event_id, host_id, title, artist, album, artwork, source_package, source_name, source_icon, is_playing,
    position_ms, duration_ms, position_at, can_next, can_previous, explicit, volume, playing_at, updated_at)
  values (target_event_id, me, left(track->>'title', 300), left(track->>'artist', 300), left(track->>'album', 300), nullif(track->>'artwork', ''),
    left(track->>'source_package', 200), left(track->>'source_name', 200), nullif(track->>'source_icon', ''), playing,
    (track->>'position_ms')::bigint, (track->>'duration_ms')::bigint, (track->>'position_at')::timestamptz,
    coalesce((track->>'can_next')::boolean, true), coalesce((track->>'can_previous')::boolean, true), coalesce((track->>'explicit')::boolean, false),
    level, case when playing then now() end, now())
  on conflict (event_id) do update set
    host_id = excluded.host_id,
    title = excluded.title, artist = excluded.artist, album = excluded.album,
    artwork = case when track ? 'artwork' then excluded.artwork when n.host_id = excluded.host_id then n.artwork end,
    source_icon = case when track ? 'source_icon' then excluded.source_icon when n.host_id = excluded.host_id and n.source_package is not distinct from excluded.source_package then n.source_icon end,
    source_package = excluded.source_package, source_name = excluded.source_name, is_playing = excluded.is_playing,
    position_ms = excluded.position_ms, duration_ms = excluded.duration_ms, position_at = excluded.position_at,
    can_next = excluded.can_next, can_previous = excluded.can_previous, explicit = excluded.explicit, volume = excluded.volume,
    -- A new phone taking over starts with everyone allowed; the same phone keeps the rules it set.
    allow_play = case when n.host_id = excluded.host_id then n.allow_play else 'everyone' end,
    allow_skip = case when n.host_id = excluded.host_id then n.allow_skip else 'everyone' end,
    allow_volume = case when n.host_id = excluded.host_id then n.allow_volume else 'everyone' end,
    playing_at = case when excluded.is_playing then now() when n.host_id = excluded.host_id then n.playing_at end,
    updated_at = now();
  return 'owner';
end $$;

revoke all on function public.publish_event_music(uuid, jsonb) from public, anon;
grant execute on function public.publish_event_music(uuid, jsonb) to authenticated;
