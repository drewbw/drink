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

  insert into public.drink_requests (
    event_id, requester_id, assigned_bartender_id, preset_id,
    drink_name, alcohol, mixer, strength, notes
  ) values (
    target_event_id, current_user_id, selected_bartender_id, target_preset_id,
    trim(requested_name), nullif(trim(requested_alcohol), ''), nullif(trim(requested_mixer), ''),
    requested_strength, nullif(trim(requested_notes), '')
  ) returning id into saved_request_id;

  update public.events set status = 'live' where id = target_event_id and status = 'upcoming';
  return query select saved_request_id, selected_bartender_id, coalesce(selected_bartender_name, 'Event bar');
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

  if matched_request.assigned_bartender_id is null then
    if not exists (
      select 1 from public.event_people
      where event_id = matched_request.event_id
        and user_id = current_user_id
        and role in ('bartender', 'host')
    ) then
      raise exception 'Only the event bar team can complete this request';
    end if;
    update public.drink_requests
    set assigned_bartender_id = current_user_id, assigned_at = now()
    where id = matched_request.id;
  elsif matched_request.assigned_bartender_id <> current_user_id then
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
    requests.assigned_bartender_id, coalesce(bartender.display_name, 'Event bar'),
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
