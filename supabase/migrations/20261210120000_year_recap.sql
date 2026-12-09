-- drink2 recap: one person's year, in one read. Everything is counted for the caller only (auth.uid()),
-- inside the calendar year as it fell in their own time zone.
create or replace function private.get_year_recap(target_year integer, tz text)
returns jsonb
language plpgsql
stable security definer
set search_path to ''
as $function$
declare
  me uuid := (select auth.uid());
  zone text;
  from_at timestamptz;
  to_at timestamptz;
  result jsonb;
begin
  if me is null or target_year is null or target_year < 2020 or target_year > 2100 then return null; end if;
  select names.name into zone from pg_catalog.pg_timezone_names as names where names.name = tz;
  zone := coalesce(zone, 'UTC');
  from_at := make_timestamptz(target_year, 1, 1, 0, 0, 0, zone);
  to_at := make_timestamptz(target_year + 1, 1, 1, 0, 0, 0, zone);

  with mine as (
    select requests.*, (requests.created_at at time zone zone) as local_at
    from public.drink_requests as requests
    where requests.requester_id = me and requests.status = 'completed'
      and requests.created_at >= from_at and requests.created_at < to_at
  ),
  poured as (
    select requests.*
    from public.drink_requests as requests
    where requests.assigned_bartender_id = me and requests.status = 'completed'
      and requests.requester_id is distinct from me
      and requests.created_at >= from_at and requests.created_at < to_at
  ),
  my_events as (
    select events.id, events.title, events.starts_at, events.owner_id
    from public.events as events
    where events.status <> 'cancelled' and events.starts_at >= from_at and events.starts_at < to_at
      and (events.owner_id = me or exists (select 1 from public.event_people as people where people.event_id = events.id and people.user_id = me))
  ),
  everyone as (
    select requests.requester_id as id, count(*) as tally
    from public.drink_requests as requests
    where requests.requester_id is not null and requests.status = 'completed'
      and requests.created_at >= from_at and requests.created_at < to_at
    group by requests.requester_id
  ),
  my_posts as (
    select posts.id from private.moment_posts as posts
    where posts.author_id = me and posts.published_at >= from_at and posts.published_at < to_at
  )
  select jsonb_build_object(
    'year', target_year,
    'name', (select profiles.display_name from public.profiles where profiles.id = me),
    'drinks', (select count(*) from mine),
    'litres', (select round(coalesce(sum(coalesce(mine.serving_volume_ml, 250)), 0) / 1000.0, 1) from mine),
    'zero_proof', (select count(*) from mine where mine.alcohol is null),
    'variety', (select count(distinct lower(mine.drink_name)) from mine),
    'top_drinks', coalesce((select jsonb_agg(jsonb_build_object('name', ranked.name, 'count', ranked.tally) order by ranked.tally desc, ranked.name)
      from (select min(mine.drink_name) as name, count(*) as tally from mine group by lower(mine.drink_name) order by tally desc, name limit 5) as ranked), '[]'::jsonb),
    'top_spirit', (select jsonb_build_object('name', mine.alcohol, 'count', count(*)) from mine where mine.alcohol is not null group by mine.alcohol order by count(*) desc, mine.alcohol limit 1),
    'top_mixer', (select jsonb_build_object('name', mine.mixer, 'count', count(*)) from mine where nullif(btrim(mine.mixer), '') is not null group by mine.mixer order by count(*) desc, mine.mixer limit 1),
    'peak_hour', (select jsonb_build_object('hour', slots.slot, 'count', slots.tally)
      from (select extract(hour from mine.local_at)::integer as slot, count(*) as tally from mine group by 1 order by tally desc, slot limit 1) as slots),
    'top_weekday', (select jsonb_build_object('day', slots.slot, 'count', slots.tally)
      from (select extract(dow from mine.local_at)::integer as slot, count(*) as tally from mine group by 1 order by tally desc, slot limit 1) as slots),
    'months', (select jsonb_agg(coalesce(tallies.tally, 0) order by months.month)
      from generate_series(1, 12) as months(month)
      left join (select extract(month from mine.local_at)::integer as month, count(*) as tally from mine group by 1) as tallies on tallies.month = months.month),
    'first_drink', (select jsonb_build_object('name', mine.drink_name, 'at', mine.created_at) from mine order by mine.created_at limit 1),
    'events', (select count(*) from my_events),
    'hosted', (select count(*) from my_events where my_events.owner_id = me),
    'biggest_night', (select jsonb_build_object('title', events.title, 'at', events.starts_at, 'drinks', count(*))
      from mine join public.events as events on events.id = mine.event_id
      group by events.id, events.title, events.starts_at order by count(*) desc, events.starts_at desc limit 1),
    'pours', (select count(*) from poured),
    'people_served', (select count(distinct coalesce(poured.requester_id::text, poured.walk_up_person_id::text, nullif(lower(btrim(poured.for_name)), ''))) from poured),
    'serve_seconds', (select avg(extract(epoch from (poured.completed_at - poured.created_at)))::integer from poured where poured.completed_at is not null),
    'top_bartender', (select jsonb_build_object('name', profiles.display_name, 'avatar_url', profiles.avatar_url, 'count', count(*))
      from mine join public.profiles on profiles.id = mine.assigned_bartender_id
      where mine.assigned_bartender_id <> me
      group by profiles.id, profiles.display_name, profiles.avatar_url order by count(*) desc, profiles.display_name limit 1),
    'top_buddy', (select jsonb_build_object('name', profiles.display_name, 'avatar_url', profiles.avatar_url, 'count', shared.tally)
      from (select people.user_id, count(distinct people.event_id) as tally
        from public.event_people as people join my_events on my_events.id = people.event_id
        where people.user_id is not null and people.user_id <> me
        group by people.user_id order by tally desc, people.user_id limit 1) as shared
      join public.profiles on profiles.id = shared.user_id),
    'new_friends', (select count(*) from public.friendships as friendships
      where me in (friendships.user_one, friendships.user_two) and friendships.status = 'accepted'
        and coalesce(friendships.responded_at, friendships.created_at) >= from_at and coalesce(friendships.responded_at, friendships.created_at) < to_at),
    'moments', (select count(*) from my_posts),
    'moment_reactions', (select count(*) from private.moment_recipients as recipients join my_posts on my_posts.id = recipients.post_id where recipients.reaction is not null),
    'moment_days', (select count(*) from private.moment_days as days where days.user_id = me and days.day >= make_date(target_year, 1, 1) and days.day < make_date(target_year + 1, 1, 1)),
    'photos', (select count(*) from public.event_photos as photos where photos.uploader_id = me and photos.created_at >= from_at and photos.created_at < to_at),
    'drinkers', (select count(*) from everyone),
    'ahead_of', (select count(*) from everyone where everyone.tally < (select count(*) from mine))
  ) into result;
  return result;
end;
$function$;

create or replace function public.get_year_recap(target_year integer, tz text default 'UTC')
returns jsonb
language sql
stable
set search_path to ''
as $function$ select private.get_year_recap(target_year, tz) $function$;

revoke all on function private.get_year_recap(integer, text) from public, anon;
revoke all on function public.get_year_recap(integer, text) from public, anon;
grant execute on function private.get_year_recap(integer, text) to authenticated;
grant execute on function public.get_year_recap(integer, text) to authenticated, service_role;
