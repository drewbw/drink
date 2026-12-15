-- Events near me. A host can switch on "Let people nearby join" for a public event: their phone's position is kept
-- here (never readable by anyone through the API). Anyone signed in can ask what is within 150 m of where they
-- are; they get the event's name, type, host and code, never its position. Only live events, or ones starting within
-- two hours, from a position refreshed in the last 12 hours.
create table if not exists private.event_beacons (
  event_id uuid primary key references public.events(id) on delete cascade,
  latitude double precision not null check (latitude between -90 and 90),
  longitude double precision not null check (longitude between -180 and 180),
  updated_at timestamptz not null default now()
);
alter table private.event_beacons enable row level security;
revoke all on private.event_beacons from public, anon, authenticated;

-- Metres between two points (haversine).
create or replace function private.metres_between(lat1 double precision, lng1 double precision, lat2 double precision, lng2 double precision)
returns double precision language sql immutable set search_path = '' as $$
  select 2 * 6371000 * asin(sqrt(
    power(sin(radians(lat2 - lat1) / 2), 2) + cos(radians(lat1)) * cos(radians(lat2)) * power(sin(radians(lng2 - lng1) / 2), 2)
  ))
$$;

-- The owner switches it on (with a position), refreshes it, or switches it off (null position).
create or replace function public.set_event_beacon(target_event_id uuid, lat double precision default null, lng double precision default null)
returns boolean language plpgsql volatile security definer set search_path = '' as $$
declare room public.events%rowtype;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  select * into room from public.events where id = target_event_id;
  if room.id is null or room.owner_id <> auth.uid() then raise exception 'Only the host can do that'; end if;
  if lat is null or lng is null then
    delete from private.event_beacons where event_id = target_event_id;
    return false;
  end if;
  if room.visibility <> 'public' or room.event_type = 'crash_pad' then raise exception 'Only public events can be found nearby'; end if;
  insert into private.event_beacons(event_id, latitude, longitude, updated_at) values (target_event_id, lat, lng, now())
  on conflict (event_id) do update set latitude = excluded.latitude, longitude = excluded.longitude, updated_at = now();
  return true;
end $$;

-- Whether the owner has it switched on (for the switch in the invite sheet).
create or replace function public.get_event_beacon(target_event_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from private.event_beacons b join public.events e on e.id = b.event_id
    where b.event_id = target_event_id and e.owner_id = auth.uid()
  )
$$;

-- Public events within 150 m of the caller that they are not already in, closest first.
create or replace function public.get_nearby_events(lat double precision, lng double precision)
returns table (event_id uuid, title text, event_type text, status text, starts_at timestamptz, host_name text, join_code text)
language sql stable security definer set search_path = '' as $$
  select e.id, e.title, e.event_type, e.status, e.starts_at, coalesce(nullif(trim(p.display_name), ''), 'A friend'), e.join_code
  from private.event_beacons b
  join public.events e on e.id = b.event_id
  left join public.profiles p on p.id = e.owner_id
  where auth.uid() is not null
    and lat between -90 and 90 and lng between -180 and 180
    and b.updated_at > now() - interval '12 hours'
    and e.visibility = 'public' and e.event_type not in ('crash_pad', 'outings')
    and (e.status = 'live' or (e.status = 'upcoming' and e.starts_at < now() + interval '2 hours'))
    and e.owner_id <> auth.uid()
    and not exists (select 1 from public.event_people m where m.event_id = e.id and m.user_id = auth.uid())
    -- A cheap box first (about 1.5 km), then the exact distance.
    and b.latitude between lat - 0.015 and lat + 0.015
    and private.metres_between(lat, lng, b.latitude, b.longitude) <= 150
  order by private.metres_between(lat, lng, b.latitude, b.longitude)
  limit 3
$$;

revoke all on function private.metres_between(double precision, double precision, double precision, double precision) from public, anon, authenticated;
revoke all on function public.set_event_beacon(uuid, double precision, double precision) from public, anon;
revoke all on function public.get_event_beacon(uuid) from public, anon;
revoke all on function public.get_nearby_events(double precision, double precision) from public, anon;
grant execute on function public.set_event_beacon(uuid, double precision, double precision) to authenticated;
grant execute on function public.get_event_beacon(uuid) to authenticated;
grant execute on function public.get_nearby_events(double precision, double precision) to authenticated;
