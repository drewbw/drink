-- Event music volume: the playing phone reports its volume (0-1) and anyone at the event can set it.

alter table public.event_now_playing add column if not exists volume real check (volume is null or volume between 0 and 1);

alter table public.event_music_commands add column if not exists value real check (value is null or value between 0 and 1);
alter table public.event_music_commands drop constraint if exists event_music_commands_action_check;
alter table public.event_music_commands add constraint event_music_commands_action_check
  check (action in ('play', 'pause', 'next', 'previous', 'volume'));
alter table public.event_music_commands drop constraint if exists event_music_commands_volume_value;
alter table public.event_music_commands add constraint event_music_commands_volume_value check ((action = 'volume') = (value is not null));

-- Dragging the volume sends a handful of steps, so the flood guard allows a little more.
create or replace function private.event_music_command_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.event_music_commands where event_id = new.event_id and created_at < now() - interval '5 minutes';
  if (select count(*) from public.event_music_commands c where c.sender_id = new.sender_id and c.created_at > now() - interval '10 seconds') >= 40 then
    raise exception 'Slow down a little' using errcode = 'P0001';
  end if;
  return new;
end $$;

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
    playing_at = case when excluded.is_playing then now() when n.host_id = excluded.host_id then n.playing_at end,
    updated_at = now();
  return 'owner';
end $$;

revoke all on function public.publish_event_music(uuid, jsonb) from public, anon;
grant execute on function public.publish_event_music(uuid, jsonb) to authenticated;
