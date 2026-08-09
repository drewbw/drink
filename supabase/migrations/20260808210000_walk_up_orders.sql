-- Walk-ups behave differently from a guest's own order:
--   * they go to the whole bar rather than one bartender, because whoever is free should take them;
--   * the ticket carries the name that was typed, and if that name belongs to somebody at the event
--     the order becomes theirs — so "being made now" lands on the right person's phone, never on the
--     bartender who happened to key it in;
--   * the bartender who logged it is recorded, so the card can say so quietly.
-- Alongside that: any of the bar team can complete or cancel any ticket, and a completion can be
-- undone, because "delivered" is one tap and thumbs miss.

alter table public.drink_requests
  add column if not exists walk_up boolean not null default false,
  add column if not exists logged_by uuid references auth.users(id) on delete set null,
  add column if not exists for_name text check (for_name is null or char_length(trim(for_name)) between 1 and 40);

drop function if exists public.create_drink_request(uuid, uuid, text, text, text, text, text);
drop function if exists private.create_drink_request(uuid, uuid, text, text, text, text, text);
drop function if exists public.get_event_drink_requests(uuid);
drop function if exists private.get_event_drink_requests(uuid);

create function private.create_drink_request(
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
  selected_bartender_id uuid;
  selected_bartender_name text;
  matched_user_id uuid;
  saved_request_id uuid;
  typed_name text := nullif(btrim(requested_for), '');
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

  -- A typed name that belongs to somebody here makes the order theirs, so they get the live status.
  if typed_name is not null then
    select people.user_id into matched_user_id
    from public.event_people as people
    where people.event_id = target_event_id
      and people.user_id is not null
      and lower(btrim(people.name)) = lower(typed_name)
    limit 1;
  end if;

  -- A walk-up belongs to the whole bar. Everything else routes to whoever is least busy.
  if not requested_unassigned then
    select team.user_id, team.name
    into selected_bartender_id, selected_bartender_name
    from public.event_people as team
    left join lateral (
      select
        count(*) filter (where requests.status = 'assigned') as open_count,
        max(requests.assigned_at) as last_assigned
      from public.drink_requests as requests
      where requests.event_id = target_event_id
        and requests.assigned_bartender_id = team.user_id
    ) as load on true
    where team.event_id = target_event_id
      and team.role in ('bartender', 'host')
      and team.user_id is not null
      and team.user_id <> current_user_id
    order by
      case when team.role = 'bartender' then 0 else 1 end,
      coalesce(load.open_count, 0),
      load.last_assigned nulls first,
      team.created_at
    limit 1;
  end if;

  insert into public.drink_requests (
    event_id, requester_id, assigned_bartender_id, preset_id,
    drink_name, alcohol, mixer, strength, notes,
    walk_up, logged_by, for_name
  ) values (
    target_event_id,
    coalesce(matched_user_id, current_user_id),
    selected_bartender_id,
    target_preset_id,
    trim(requested_name), nullif(trim(requested_alcohol), ''), nullif(trim(requested_mixer), ''),
    requested_strength, nullif(trim(requested_notes), ''),
    requested_unassigned,
    case when requested_unassigned then current_user_id end,
    -- Only kept when nobody here answers to it; a matched guest shows under their own name.
    case when matched_user_id is null then typed_name end
  ) returning id into saved_request_id;

  update public.events set status = 'live' where id = target_event_id and status = 'upcoming';
  return query select saved_request_id, selected_bartender_id, coalesce(selected_bartender_name, 'Event bar');
end;
$$;

create function private.get_event_drink_requests(target_event_id uuid)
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
    coalesce(nullif(btrim(requests.for_name), ''), requester.display_name),
    requests.assigned_bartender_id,
    coalesce(bartender.display_name, 'Event bar'),
    requests.drink_name, requests.alcohol, requests.mixer, requests.strength,
    requests.notes, requests.status, requests.created_at, requests.completed_at,
    requests.walk_up, requests.logged_by, logger.display_name
  from public.drink_requests as requests
  join public.profiles as requester on requester.id = requests.requester_id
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

-- Whoever picks the ticket up finishes it. Waiting on the "assigned" bartender is how a queue stalls.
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

  if not exists (
    select 1 from public.event_people
    where event_id = matched_request.event_id
      and user_id = current_user_id
      and role in ('bartender', 'host')
  ) then
    raise exception 'Only the event bar team can complete this request';
  end if;

  update public.drink_requests
  set status = 'completed',
      completed_at = now(),
      assigned_bartender_id = current_user_id,
      assigned_at = case when matched_request.assigned_bartender_id is null then now() else matched_request.assigned_at end
  where id = matched_request.id;

  insert into public.event_drinks (event_id, served_by, request_id)
  values (matched_request.event_id, current_user_id, matched_request.id)
  on conflict (request_id) where request_id is not null do nothing;
  return query select matched_request.id, matched_request.event_id, true;
end;
$$;

/** Undo for a thumb that missed. Puts the ticket back on the queue and takes back the serve count. */
create or replace function private.reopen_drink_request(target_request_id uuid)
returns table (request_id uuid, reopened boolean)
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
  where id = target_request_id and status = 'completed' for update;
  if matched_request.id is null then raise exception 'Drink request not found'; end if;

  if not exists (
    select 1 from public.event_people
    where event_id = matched_request.event_id
      and user_id = current_user_id
      and role in ('bartender', 'host')
  ) then
    raise exception 'Only the event bar team can undo this';
  end if;

  delete from public.event_drinks where request_id = matched_request.id;
  update public.drink_requests set status = 'assigned', completed_at = null where id = matched_request.id;
  return query select matched_request.id, true;
end;
$$;

-- The bar team clears mistakes too, not just the person who ordered.
create or replace function private.cancel_drink_request(target_request_id uuid)
returns table (request_id uuid, cancelled boolean)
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

  if matched_request.requester_id <> current_user_id
    and not (select private.can_manage_event(matched_request.event_id)) then
    raise exception 'You cannot cancel this request';
  end if;

  update public.drink_requests set status = 'cancelled', cancelled_at = now()
  where id = matched_request.id;
  return query select matched_request.id, true;
end;
$$;

create function public.create_drink_request(
  target_event_id uuid, target_preset_id uuid, requested_name text,
  requested_alcohol text, requested_mixer text, requested_strength text, requested_notes text,
  requested_for text default '', requested_unassigned boolean default false
)
returns table (request_id uuid, assigned_bartender_id uuid, assigned_bartender_name text)
language sql security invoker set search_path = ''
as $$ select * from private.create_drink_request(target_event_id, target_preset_id, requested_name, requested_alcohol, requested_mixer, requested_strength, requested_notes, requested_for, requested_unassigned) $$;

create function public.get_event_drink_requests(target_event_id uuid)
returns table (
  request_id uuid, requester_id uuid, requester_name text, assigned_bartender_id uuid,
  assigned_bartender_name text, drink_name text, alcohol text, mixer text, strength text,
  notes text, request_status text, created_at timestamptz, completed_at timestamptz,
  walk_up boolean, logged_by uuid, logged_by_name text
)
language sql stable security invoker set search_path = ''
as $$ select * from private.get_event_drink_requests(target_event_id) $$;

create or replace function public.reopen_drink_request(target_request_id uuid)
returns table (request_id uuid, reopened boolean)
language sql security invoker set search_path = ''
as $$ select * from private.reopen_drink_request(target_request_id) $$;

revoke all on function private.create_drink_request(uuid, uuid, text, text, text, text, text, text, boolean) from public, anon, authenticated;
revoke all on function private.get_event_drink_requests(uuid) from public, anon, authenticated;
revoke all on function private.reopen_drink_request(uuid) from public, anon, authenticated;
grant execute on function private.create_drink_request(uuid, uuid, text, text, text, text, text, text, boolean) to authenticated;
grant execute on function private.get_event_drink_requests(uuid) to authenticated;
grant execute on function private.reopen_drink_request(uuid) to authenticated;

revoke all on function public.create_drink_request(uuid, uuid, text, text, text, text, text, text, boolean) from public, anon, authenticated;
revoke all on function public.get_event_drink_requests(uuid) from public, anon, authenticated;
revoke all on function public.reopen_drink_request(uuid) from public, anon, authenticated;
grant execute on function public.create_drink_request(uuid, uuid, text, text, text, text, text, text, boolean) to authenticated;
grant execute on function public.get_event_drink_requests(uuid) to authenticated;
grant execute on function public.reopen_drink_request(uuid) to authenticated;
