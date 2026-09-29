-- Manual tickets belong to the person named at the bar, never to the bartender keying them in.
-- A case-insensitive handle match links the ticket to that event member's real profile. Everyone
-- else gets a small event-scoped walk-up identity, without manufacturing an auth user or profile.

create table public.event_walk_up_people (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 40),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create unique index event_walk_up_people_event_name_unique
  on public.event_walk_up_people (event_id, lower(btrim(name)));

create index event_walk_up_people_event_id_idx
  on public.event_walk_up_people (event_id);

alter table public.event_walk_up_people enable row level security;
revoke all on table public.event_walk_up_people from public, anon, authenticated;

alter table public.drink_requests
  alter column requester_id drop not null,
  add column walk_up_person_id uuid references public.event_walk_up_people(id) on delete set null;

create index drink_requests_walk_up_person_idx
  on public.drink_requests (walk_up_person_id, created_at desc)
  where walk_up_person_id is not null;

-- Existing named walk-ups were attached to the logger only because no separate identity existed.
insert into public.event_walk_up_people (event_id, name, created_by)
select distinct on (requests.event_id, lower(btrim(requests.for_name)))
  requests.event_id,
  btrim(requests.for_name),
  requests.logged_by
from public.drink_requests as requests
where requests.walk_up
  and nullif(btrim(requests.for_name), '') is not null
order by requests.event_id, lower(btrim(requests.for_name)), requests.created_at
on conflict (event_id, lower(btrim(name))) do nothing;

update public.drink_requests as requests
set requester_id = null,
    walk_up_person_id = people.id
from public.event_walk_up_people as people
where requests.walk_up
  and nullif(btrim(requests.for_name), '') is not null
  and people.event_id = requests.event_id
  and lower(btrim(people.name)) = lower(btrim(requests.for_name));

create or replace function private.create_drink_request(
  target_event_id uuid,
  target_preset_id uuid,
  requested_name text,
  requested_alcohol text,
  requested_mixer text,
  requested_strength text,
  requested_notes text,
  requested_for text default '',
  requested_unassigned boolean default false
)
returns table (request_id uuid, assigned_bartender_id uuid, assigned_bartender_name text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := (select auth.uid());
  matched_profile_id uuid;
  separate_person_id uuid;
  saved_request_id uuid;
  typed_name text := nullif(btrim(requested_for), '');
  typed_handle text := regexp_replace(lower(coalesce(nullif(btrim(requested_for), ''), '')), '^@', '');
begin
  if current_user_id is null then raise exception 'Authentication required'; end if;
  if requested_strength not in ('none', 'light', 'standard', 'strong') then raise exception 'Choose a valid strength'; end if;
  if not exists (
    select 1 from public.events
    where id = target_event_id and status not in ('completed', 'cancelled')
  ) then raise exception 'This event is not accepting requests'; end if;
  if not exists (
    select 1 from public.event_people
    where event_id = target_event_id and user_id = current_user_id
  ) then raise exception 'Join this event to order a drink'; end if;
  if requested_unassigned and typed_name is null then
    raise exception 'Add the person''s name or handle';
  end if;

  if requested_unassigned then
    select profiles.id into matched_profile_id
    from public.event_people as people
    join public.profiles as profiles on profiles.id = people.user_id
    where people.event_id = target_event_id
      and lower(profiles.handle) = typed_handle
    limit 1;

    if matched_profile_id is null then
      insert into public.event_walk_up_people (event_id, name, created_by)
      values (target_event_id, typed_name, current_user_id)
      on conflict (event_id, lower(btrim(name)))
      do update set name = excluded.name
      returning id into separate_person_id;
    end if;
  end if;

  insert into public.drink_requests (
    event_id, requester_id, assigned_bartender_id, preset_id,
    drink_name, alcohol, mixer, strength, notes,
    walk_up, logged_by, for_name, walk_up_person_id
  ) values (
    target_event_id,
    case
      when not requested_unassigned then current_user_id
      when matched_profile_id is not null then matched_profile_id
      else null
    end,
    null,
    target_preset_id,
    trim(requested_name), nullif(trim(requested_alcohol), ''), nullif(trim(requested_mixer), ''),
    requested_strength, nullif(trim(requested_notes), ''),
    requested_unassigned,
    case when requested_unassigned then current_user_id end,
    case when requested_unassigned and matched_profile_id is null then typed_name end,
    separate_person_id
  ) returning id into saved_request_id;

  update public.events set status = 'live' where id = target_event_id and status = 'upcoming';
  return query select saved_request_id, null::uuid, 'Event bar'::text;
end;
$$;

create or replace function private.get_event_drink_requests(target_event_id uuid)
returns table (
  request_id uuid, requester_id uuid, requester_name text, assigned_bartender_id uuid,
  assigned_bartender_name text, drink_name text, alcohol text, mixer text, strength text,
  notes text, request_status text, created_at timestamptz, completed_at timestamptz,
  walk_up boolean, logged_by uuid, logged_by_name text
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    requests.id,
    requests.requester_id,
    coalesce(requester.display_name, walk_up_person.name, nullif(btrim(requests.for_name), ''), 'Walk-up guest'),
    requests.assigned_bartender_id,
    coalesce(bartender.display_name, 'Event bar'),
    requests.drink_name, requests.alcohol, requests.mixer, requests.strength,
    requests.notes, requests.status, requests.created_at, requests.completed_at,
    requests.walk_up, requests.logged_by, logger.display_name
  from public.drink_requests as requests
  left join public.profiles as requester on requester.id = requests.requester_id
  left join public.event_walk_up_people as walk_up_person on walk_up_person.id = requests.walk_up_person_id
  left join public.profiles as bartender on bartender.id = requests.assigned_bartender_id
  left join public.profiles as logger on logger.id = requests.logged_by
  where requests.event_id = target_event_id
    and (
      requests.requester_id = (select auth.uid())
      or requests.assigned_bartender_id = (select auth.uid())
      or (select private.can_manage_event(target_event_id))
    )
  order by case requests.status when 'assigned' then 0 when 'completed' then 1 else 2 end, requests.created_at;
$$;

-- Walk-up identities also count as people in the recap and can win top drinker without being
-- silently dropped by an inner join to profiles.
create or replace function private.get_event_wrapped(target_event_id uuid)
returns table (
  total_drinks bigint,
  people bigint,
  photo_count bigint,
  duration_minutes integer,
  top_drink text,
  top_drink_count bigint,
  top_spirit text,
  top_spirit_count bigint,
  top_drinker text,
  top_drinker_count bigint,
  top_bartender text,
  top_bartender_count bigint,
  avg_wait_seconds integer,
  peak_hour integer,
  peak_hour_count bigint,
  zero_proof bigint,
  last_call timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  with served as (
    select requests.*
    from public.drink_requests as requests
    where requests.event_id = target_event_id
      and requests.status = 'completed'
      and (select private.is_event_member(target_event_id))
  ),
  drink as (
    select served.drink_name as name, count(*) as tally
    from served group by served.drink_name order by tally desc, name limit 1
  ),
  spirit as (
    select served.alcohol as name, count(*) as tally
    from served where served.alcohol is not null
    group by served.alcohol order by tally desc, name limit 1
  ),
  drinker as (
    select coalesce(profiles.display_name, walk_up_people.name, nullif(btrim(served.for_name), ''), 'Walk-up guest') as name,
      count(*) as tally
    from served
    left join public.profiles on profiles.id = served.requester_id
    left join public.event_walk_up_people as walk_up_people on walk_up_people.id = served.walk_up_person_id
    group by 1 order by tally desc, name limit 1
  ),
  bartender as (
    select profiles.display_name as name, count(*) as tally
    from served
    join public.profiles on profiles.id = served.assigned_bartender_id
    group by profiles.display_name order by tally desc, name limit 1
  ),
  peak as (
    select extract(hour from served.created_at)::integer as slot, count(*) as tally
    from served group by slot order by tally desc, slot limit 1
  ),
  totals as (
    select
      count(*)::bigint as poured,
      avg(extract(epoch from (served.completed_at - served.created_at)))::integer as wait,
      count(*) filter (where served.alcohol is null)::bigint as soft,
      max(served.completed_at) as final
    from served
  )
  select
    totals.poured,
    ((select count(*) from public.event_people where event_id = target_event_id)
      + (select count(*) from public.event_walk_up_people where event_id = target_event_id))::bigint,
    (select count(*)::bigint from public.event_photos where event_id = target_event_id),
    (select coalesce(
       greatest(0, (extract(epoch from (coalesce(events.ended_at, now()) - events.starts_at)) / 60)::integer),
       0)
     from public.events where id = target_event_id),
    (select name from drink), (select tally from drink),
    (select name from spirit), (select tally from spirit),
    (select name from drinker), (select tally from drinker),
    (select name from bartender), (select tally from bartender),
    coalesce(totals.wait, 0),
    (select slot from peak), (select tally from peak),
    totals.soft,
    totals.final
  from totals;
$$;
