-- The recap used to count photos and people, which nobody remembers a night by. These are the
-- numbers a room actually argues about afterwards: what everyone drank, who drank the most, when it
-- peaked, and how long the bar made people wait.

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
    -- A walk-up keyed in under a typed name still counts for whoever it was poured for.
    select coalesce(nullif(btrim(served.for_name), ''), profiles.display_name) as name, count(*) as tally
    from served
    join public.profiles on profiles.id = served.requester_id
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
    (select count(*)::bigint from public.event_people where event_id = target_event_id),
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

create or replace function public.get_event_wrapped(target_event_id uuid)
returns table (
  total_drinks bigint, people bigint, photo_count bigint, duration_minutes integer,
  top_drink text, top_drink_count bigint, top_spirit text, top_spirit_count bigint,
  top_drinker text, top_drinker_count bigint, top_bartender text, top_bartender_count bigint,
  avg_wait_seconds integer, peak_hour integer, peak_hour_count bigint,
  zero_proof bigint, last_call timestamptz
)
language sql stable security invoker set search_path = ''
as $$ select * from private.get_event_wrapped(target_event_id) $$;

revoke all on function private.get_event_wrapped(uuid) from public, anon, authenticated;
revoke all on function public.get_event_wrapped(uuid) from public, anon, authenticated;
grant execute on function private.get_event_wrapped(uuid) to authenticated;
grant execute on function public.get_event_wrapped(uuid) to authenticated;
