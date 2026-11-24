-- Event music: carry the music app's "explicit" flag so the player can show the E badge.
alter table public.event_now_playing add column if not exists explicit boolean not null default false;

create or replace function public.publish_event_music(target_event_id uuid, track jsonb)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  current_row public.event_now_playing;
  playing boolean := coalesce((track->>'is_playing')::boolean, false);
begin
  if me is null then return 'denied'; end if;
  if not (private.is_event_member(target_event_id) or exists (select from public.events e where e.id = target_event_id and e.owner_id = me)) then
    return 'denied';
  end if;
  if exists (select from public.events e where e.id = target_event_id and e.status in ('completed', 'cancelled')) then
    return 'denied';
  end if;
  if length(coalesce(track->>'artwork', '')) > 60000 then track := track - 'artwork'; end if;

  select * into current_row from public.event_now_playing where event_id = target_event_id for update;
  if found and current_row.host_id <> me then
    -- Someone else's music is playing and their phone is still checking in: they keep the floor.
    if current_row.is_playing and current_row.updated_at > now() - interval '3 minutes' then return 'busy'; end if;
    -- Only a phone that is actually playing takes over.
    if not playing then return 'busy'; end if;
  elsif not found and not playing then
    return 'idle';
  end if;

  insert into public.event_now_playing as n (event_id, host_id, title, artist, album, artwork, source_package, source_name, is_playing,
    position_ms, duration_ms, position_at, can_next, can_previous, explicit, playing_at, updated_at)
  values (target_event_id, me, left(track->>'title', 300), left(track->>'artist', 300), left(track->>'album', 300), nullif(track->>'artwork', ''),
    left(track->>'source_package', 200), left(track->>'source_name', 200), playing,
    (track->>'position_ms')::bigint, (track->>'duration_ms')::bigint, (track->>'position_at')::timestamptz,
    coalesce((track->>'can_next')::boolean, true), coalesce((track->>'can_previous')::boolean, true), coalesce((track->>'explicit')::boolean, false),
    case when playing then now() end, now())
  on conflict (event_id) do update set
    host_id = excluded.host_id,
    title = excluded.title, artist = excluded.artist, album = excluded.album,
    -- The cover is only sent when the track (or the phone) changes.
    artwork = case when track ? 'artwork' then excluded.artwork when n.host_id = excluded.host_id then n.artwork end,
    source_package = excluded.source_package, source_name = excluded.source_name, is_playing = excluded.is_playing,
    position_ms = excluded.position_ms, duration_ms = excluded.duration_ms, position_at = excluded.position_at,
    can_next = excluded.can_next, can_previous = excluded.can_previous, explicit = excluded.explicit,
    playing_at = case when excluded.is_playing then now() when n.host_id = excluded.host_id then n.playing_at end,
    updated_at = now();
  return 'owner';
end $$;

revoke all on function public.publish_event_music(uuid, jsonb) from public, anon;
grant execute on function public.publish_event_music(uuid, jsonb) to authenticated;
