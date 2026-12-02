-- Community ratings for My Bar cocktails: everyone who made a cocktail can rate it (1-5 stars). One rating per
-- person per cocktail (a new rating replaces their old one); the app shows the average and how many rated it.

create table private.cocktail_ratings (
  profile_id uuid not null references public.profiles(id) on delete cascade,
  cocktail_key text not null check (cocktail_key ~ '^[a-z0-9-]{1,40}$'),
  rating smallint not null check (rating between 1 and 5),
  made_count integer not null default 1 check (made_count > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (profile_id, cocktail_key)
);
create index cocktail_ratings_key_idx on private.cocktail_ratings (cocktail_key);
create index cocktail_ratings_recent_idx on private.cocktail_ratings (profile_id, updated_at desc);
alter table private.cocktail_ratings enable row level security;
revoke all on private.cocktail_ratings from public, anon, authenticated;

create or replace function public.cocktail_ratings_api(operation text, payload jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := (select auth.uid());
  drink text;
  stars smallint;
begin
  if actor is null then raise exception 'Please sign in again.' using errcode = '42501'; end if;
  if jsonb_typeof(payload) <> 'object' or octet_length(payload::text) > 4096 then raise exception 'Invalid request.'; end if;

  -- Every cocktail's average and count, plus your own ratings.
  if operation = 'summary' then
    return jsonb_build_object(
      'ratings', coalesce((select jsonb_object_agg(t.cocktail_key, jsonb_build_object('average', t.average, 'count', t.n)) from (
        select cocktail_key, round(avg(rating)::numeric, 2) as average, count(*) as n from private.cocktail_ratings group by cocktail_key) t), '{}'::jsonb),
      'mine', coalesce((select jsonb_object_agg(cocktail_key, rating) from private.cocktail_ratings where profile_id = actor), '{}'::jsonb));

  elsif operation = 'rate' then
    if exists (select 1 from auth.users where id = actor and is_anonymous) then raise exception 'Create an account to rate cocktails.' using errcode = '42501'; end if;
    drink := payload->>'key';
    if drink is null or drink !~ '^[a-z0-9-]{1,40}$' then raise exception 'Unknown cocktail.'; end if;
    stars := (payload->>'rating')::smallint;
    if stars is null or stars not between 1 and 5 then raise exception 'Choose 1 to 5 stars.'; end if;
    -- A light brake on scripted rating.
    if (select count(*) from private.cocktail_ratings where profile_id = actor and updated_at > now() - interval '1 minute') >= 30 then
      raise exception 'You’re rating fast. Try again in a moment.';
    end if;
    insert into private.cocktail_ratings (profile_id, cocktail_key, rating) values (actor, drink, stars)
    on conflict (profile_id, cocktail_key) do update set rating = excluded.rating, made_count = private.cocktail_ratings.made_count + 1, updated_at = now();
    return (select jsonb_build_object('key', drink, 'average', round(avg(rating)::numeric, 2), 'count', count(*), 'mine', stars)
      from private.cocktail_ratings where cocktail_key = drink);
  end if;
  raise exception 'Unknown ratings action.';
end $$;

revoke all on function public.cocktail_ratings_api(text, jsonb) from public, anon;
grant execute on function public.cocktail_ratings_api(text, jsonb) to authenticated;
