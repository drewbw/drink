alter table public.event_invites drop constraint if exists event_invites_role_check;
alter table public.event_invites
  add constraint event_invites_role_check check (role in ('guest', 'bartender', 'host'));

create or replace function private.create_event_invites()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.event_invites (event_id, role, created_by)
  values
    (new.id, 'guest', new.owner_id),
    (new.id, 'bartender', new.owner_id),
    (new.id, 'host', new.owner_id)
  on conflict (event_id, role) do nothing;
  return new;
end;
$$;

insert into public.event_invites (event_id, role, created_by)
select events.id, 'host', events.owner_id
from public.events
on conflict (event_id, role) do nothing;

create table public.drink_presets (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid references auth.users(id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 60),
  alcohol text check (alcohol is null or char_length(trim(alcohol)) between 1 and 50),
  mixer text check (mixer is null or char_length(trim(mixer)) between 1 and 80),
  strength text not null default 'standard' check (strength in ('light', 'standard', 'strong')),
  created_at timestamptz not null default now(),
  constraint drink_presets_global_name_unique unique nulls not distinct (owner_id, name)
);

create index drink_presets_owner_idx on public.drink_presets (owner_id) where owner_id is not null;
alter table public.drink_presets enable row level security;
grant select, insert, update, delete on public.drink_presets to authenticated;

create policy "People can read global and saved drink presets"
on public.drink_presets for select to authenticated
using (owner_id is null or owner_id = (select auth.uid()));

create policy "People can save their own drink presets"
on public.drink_presets for insert to authenticated
with check (owner_id = (select auth.uid()));

create policy "People can update their own drink presets"
on public.drink_presets for update to authenticated
using (owner_id = (select auth.uid()))
with check (owner_id = (select auth.uid()));

create policy "People can delete their own drink presets"
on public.drink_presets for delete to authenticated
using (owner_id = (select auth.uid()));

insert into public.drink_presets (name, alcohol, mixer, strength) values
  ('Gin & tonic', 'Gin', 'Tonic water', 'standard'),
  ('Vodka soda', 'Vodka', 'Soda water + lime', 'standard'),
  ('Mojito', 'White rum', 'Mint, lime + soda', 'standard'),
  ('Margarita', 'Tequila', 'Lime + orange liqueur', 'standard'),
  ('Espresso martini', 'Vodka', 'Coffee + coffee liqueur', 'standard'),
  ('Old fashioned', 'Bourbon', 'Bitters + sugar', 'strong'),
  ('Whiskey & coke', 'Whiskey', 'Cola', 'standard'),
  ('Rum & coke', 'Dark rum', 'Cola + lime', 'standard'),
  ('Aperol spritz', 'Aperol', 'Prosecco + soda', 'light'),
  ('Paloma', 'Tequila', 'Grapefruit soda', 'standard'),
  ('Negroni', 'Gin', 'Campari + vermouth', 'strong'),
  ('Cosmopolitan', 'Vodka', 'Cranberry + lime', 'standard'),
  ('Tom Collins', 'Gin', 'Lemon + soda', 'light'),
  ('Dark & stormy', 'Dark rum', 'Ginger beer + lime', 'standard'),
  ('Lemon, lime & bitters', null, 'Lemonade, lime + bitters', 'light'),
  ('Soda & fresh lime', null, 'Soda water + lime', 'light')
on conflict (owner_id, name) do nothing;

create table public.drink_requests (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id) on delete cascade,
  requester_id uuid not null references auth.users(id) on delete cascade,
  assigned_bartender_id uuid references auth.users(id) on delete set null,
  preset_id uuid references public.drink_presets(id) on delete set null,
  drink_name text not null check (char_length(trim(drink_name)) between 1 and 60),
  alcohol text check (alcohol is null or char_length(trim(alcohol)) between 1 and 50),
  mixer text check (mixer is null or char_length(trim(mixer)) between 1 and 80),
  strength text not null check (strength in ('light', 'standard', 'strong')),
  notes text check (notes is null or char_length(notes) <= 160),
  status text not null default 'assigned' check (status in ('assigned', 'completed', 'cancelled')),
  created_at timestamptz not null default now(),
  assigned_at timestamptz not null default now(),
  completed_at timestamptz,
  cancelled_at timestamptz
);

create index drink_requests_event_status_idx on public.drink_requests (event_id, status, created_at);
create index drink_requests_bartender_status_idx on public.drink_requests (assigned_bartender_id, status, created_at);
create index drink_requests_requester_idx on public.drink_requests (requester_id, created_at desc);

alter table public.drink_requests enable row level security;
grant select on public.drink_requests to authenticated;

create policy "Drink request participants can read requests"
on public.drink_requests for select to authenticated
using (
  requester_id = (select auth.uid())
  or assigned_bartender_id = (select auth.uid())
  or (select private.can_manage_event(event_id))
);

alter table public.event_drinks
  add column if not exists request_id uuid references public.drink_requests(id) on delete set null;
create unique index if not exists event_drinks_request_unique
  on public.event_drinks (request_id) where request_id is not null;

create table public.device_push_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  expo_push_token text not null unique check (expo_push_token ~ '^ExponentPushToken\\[[A-Za-z0-9_-]+\\]$|^ExpoPushToken\\[[A-Za-z0-9_-]+\\]$'),
  platform text not null check (platform in ('ios', 'android')),
  updated_at timestamptz not null default now()
);

create index device_push_tokens_user_idx on public.device_push_tokens (user_id);
alter table public.device_push_tokens enable row level security;
grant select, insert, update, delete on public.device_push_tokens to authenticated;

create policy "People can read their push tokens"
on public.device_push_tokens for select to authenticated
using (user_id = (select auth.uid()));
create policy "People can register their push tokens"
on public.device_push_tokens for insert to authenticated
with check (user_id = (select auth.uid()));
create policy "People can update their push tokens"
on public.device_push_tokens for update to authenticated
using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "People can remove their push tokens"
on public.device_push_tokens for delete to authenticated
using (user_id = (select auth.uid()));

create or replace function private.create_drink_request(
  target_event_id uuid,
  target_preset_id uuid,
  requested_name text,
  requested_alcohol text,
  requested_mixer text,
  requested_strength text,
  requested_notes text
)
returns table (request_id uuid, assigned_bartender_id uuid, assigned_bartender_name text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := (select auth.uid());
  selected_bartender_id uuid;
  selected_bartender_name text;
  saved_request_id uuid;
begin
  if current_user_id is null then raise exception 'Authentication required'; end if;
  if requested_strength not in ('light', 'standard', 'strong') then raise exception 'Choose a valid strength'; end if;
  if not exists (
    select 1 from public.events
    where id = target_event_id and status not in ('completed', 'cancelled')
  ) then raise exception 'This event is not accepting requests'; end if;
  if not exists (
    select 1 from public.event_people
    where event_id = target_event_id and user_id = current_user_id and role = 'guest'
  ) then raise exception 'Only event guests can request drinks'; end if;

  select bartenders.user_id, bartenders.name
  into selected_bartender_id, selected_bartender_name
  from public.event_people as bartenders
  left join lateral (
    select
      count(*) filter (where requests.status = 'assigned') as open_count,
      max(requests.assigned_at) as last_assigned
    from public.drink_requests as requests
    where requests.event_id = target_event_id
      and requests.assigned_bartender_id = bartenders.user_id
  ) as load on true
  where bartenders.event_id = target_event_id
    and bartenders.role = 'bartender'
    and bartenders.user_id is not null
  order by coalesce(load.open_count, 0), load.last_assigned nulls first, bartenders.created_at
  limit 1;

  if selected_bartender_id is null then raise exception 'No bartender is available yet'; end if;

  insert into public.drink_requests (
    event_id, requester_id, assigned_bartender_id, preset_id,
    drink_name, alcohol, mixer, strength, notes
  ) values (
    target_event_id, current_user_id, selected_bartender_id, target_preset_id,
    trim(requested_name), nullif(trim(requested_alcohol), ''), nullif(trim(requested_mixer), ''),
    requested_strength, nullif(trim(requested_notes), '')
  ) returning id into saved_request_id;

  update public.events set status = 'live' where id = target_event_id and status = 'upcoming';
  return query select saved_request_id, selected_bartender_id, selected_bartender_name;
end;
$$;

create or replace function private.complete_drink_request(target_request_id uuid)
returns table (request_id uuid, event_id uuid, completed boolean)
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := (select auth.uid());
  matched_request public.drink_requests%rowtype;
begin
  if current_user_id is null then raise exception 'Authentication required'; end if;
  select * into matched_request from public.drink_requests
  where id = target_request_id and status = 'assigned' for update;
  if matched_request.id is null then raise exception 'Drink request not found'; end if;
  if matched_request.assigned_bartender_id <> current_user_id then
    raise exception 'Only the assigned bartender can complete this request';
  end if;
  update public.drink_requests set status = 'completed', completed_at = now()
  where id = matched_request.id;
  insert into public.event_drinks (event_id, served_by, request_id)
  values (matched_request.event_id, current_user_id, matched_request.id)
  on conflict (request_id) where request_id is not null do nothing;
  return query select matched_request.id, matched_request.event_id, true;
end;
$$;

create or replace function private.cancel_drink_request(target_request_id uuid)
returns table (request_id uuid, cancelled boolean)
language plpgsql
security definer
set search_path = ''
as $$
declare current_user_id uuid := (select auth.uid()); saved_id uuid;
begin
  update public.drink_requests set status = 'cancelled', cancelled_at = now()
  where id = target_request_id and requester_id = current_user_id and status = 'assigned'
  returning id into saved_id;
  if saved_id is null then raise exception 'Drink request not found'; end if;
  return query select saved_id, true;
end;
$$;

create or replace function private.get_event_drink_requests(target_event_id uuid)
returns table (
  request_id uuid, requester_id uuid, requester_name text, assigned_bartender_id uuid,
  assigned_bartender_name text, drink_name text, alcohol text, mixer text, strength text,
  notes text, request_status text, created_at timestamptz, completed_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    requests.id, requests.requester_id, requester.display_name,
    requests.assigned_bartender_id, bartender.display_name,
    requests.drink_name, requests.alcohol, requests.mixer, requests.strength,
    requests.notes, requests.status, requests.created_at, requests.completed_at
  from public.drink_requests as requests
  join public.profiles as requester on requester.id = requests.requester_id
  left join public.profiles as bartender on bartender.id = requests.assigned_bartender_id
  where requests.event_id = target_event_id
    and (
      requests.requester_id = (select auth.uid())
      or requests.assigned_bartender_id = (select auth.uid())
      or (select private.can_manage_event(target_event_id))
    )
  order by case requests.status when 'assigned' then 0 when 'completed' then 1 else 2 end, requests.created_at;
$$;

create or replace function private.get_profile_division(target_profile_id uuid)
returns table (profile_id uuid, serves bigint, division_name text, next_division text, next_at integer)
language sql
stable
security definer
set search_path = ''
as $$
  with totals as (
    select count(*)::bigint as serves
    from public.event_drinks where served_by = target_profile_id
  )
  select target_profile_id, totals.serves,
    case
      when totals.serves >= 250 then 'Elite'
      when totals.serves >= 100 then 'Headliner'
      when totals.serves >= 50 then 'Pour Pro'
      when totals.serves >= 25 then 'Mixer'
      when totals.serves >= 10 then 'Shaker'
      else 'Rookie'
    end,
    case
      when totals.serves >= 250 then 'Elite'
      when totals.serves >= 100 then 'Elite'
      when totals.serves >= 50 then 'Headliner'
      when totals.serves >= 25 then 'Pour Pro'
      when totals.serves >= 10 then 'Mixer'
      else 'Shaker'
    end,
    case
      when totals.serves >= 250 then 250
      when totals.serves >= 100 then 250
      when totals.serves >= 50 then 100
      when totals.serves >= 25 then 50
      when totals.serves >= 10 then 25
      else 10
    end
  from totals
  where exists (select 1 from public.profiles where id = target_profile_id);
$$;

revoke all on function private.create_drink_request(uuid, uuid, text, text, text, text, text) from public, anon, authenticated;
revoke all on function private.complete_drink_request(uuid) from public, anon, authenticated;
revoke all on function private.cancel_drink_request(uuid) from public, anon, authenticated;
revoke all on function private.get_event_drink_requests(uuid) from public, anon, authenticated;
revoke all on function private.get_profile_division(uuid) from public, anon, authenticated;
grant execute on function private.create_drink_request(uuid, uuid, text, text, text, text, text) to authenticated;
grant execute on function private.complete_drink_request(uuid) to authenticated;
grant execute on function private.cancel_drink_request(uuid) to authenticated;
grant execute on function private.get_event_drink_requests(uuid) to authenticated;
grant execute on function private.get_profile_division(uuid) to authenticated;

create function public.create_drink_request(
  target_event_id uuid, target_preset_id uuid, requested_name text,
  requested_alcohol text, requested_mixer text, requested_strength text, requested_notes text
)
returns table (request_id uuid, assigned_bartender_id uuid, assigned_bartender_name text)
language sql security invoker set search_path = ''
as $$ select * from private.create_drink_request(target_event_id, target_preset_id, requested_name, requested_alcohol, requested_mixer, requested_strength, requested_notes) $$;

create function public.complete_drink_request(target_request_id uuid)
returns table (request_id uuid, event_id uuid, completed boolean)
language sql security invoker set search_path = ''
as $$ select * from private.complete_drink_request(target_request_id) $$;

create function public.cancel_drink_request(target_request_id uuid)
returns table (request_id uuid, cancelled boolean)
language sql security invoker set search_path = ''
as $$ select * from private.cancel_drink_request(target_request_id) $$;

create function public.get_event_drink_requests(target_event_id uuid)
returns table (
  request_id uuid, requester_id uuid, requester_name text, assigned_bartender_id uuid,
  assigned_bartender_name text, drink_name text, alcohol text, mixer text, strength text,
  notes text, request_status text, created_at timestamptz, completed_at timestamptz
)
language sql stable security invoker set search_path = ''
as $$ select * from private.get_event_drink_requests(target_event_id) $$;

create function public.get_profile_division(target_profile_id uuid)
returns table (profile_id uuid, serves bigint, division_name text, next_division text, next_at integer)
language sql stable security invoker set search_path = ''
as $$ select * from private.get_profile_division(target_profile_id) $$;

revoke all on function public.create_drink_request(uuid, uuid, text, text, text, text, text) from public, anon, authenticated;
revoke all on function public.complete_drink_request(uuid) from public, anon, authenticated;
revoke all on function public.cancel_drink_request(uuid) from public, anon, authenticated;
revoke all on function public.get_event_drink_requests(uuid) from public, anon, authenticated;
revoke all on function public.get_profile_division(uuid) from public, anon, authenticated;
grant execute on function public.create_drink_request(uuid, uuid, text, text, text, text, text) to authenticated;
grant execute on function public.complete_drink_request(uuid) to authenticated;
grant execute on function public.cancel_drink_request(uuid) to authenticated;
grant execute on function public.get_event_drink_requests(uuid) to authenticated;
grant execute on function public.get_profile_division(uuid) to authenticated;

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'drink_requests'
  ) then alter publication supabase_realtime add table public.drink_requests; end if;
end;
$$;
