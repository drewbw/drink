-- One board, not one queue per bartender.
--
-- Orders used to be handed to the least-busy bartender at the moment they were placed. That made
-- the queue personal: a ticket sat waiting on whoever it had been given to, even with three other
-- people free behind the bar. Nothing is assigned any more — every pending drink belongs to the
-- whole bar, and the person who marks it delivered is the one it gets credited to.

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

  insert into public.drink_requests (
    event_id, requester_id, assigned_bartender_id, preset_id,
    drink_name, alcohol, mixer, strength, notes,
    walk_up, logged_by, for_name
  ) values (
    target_event_id,
    coalesce(matched_user_id, current_user_id),
    null,
    target_preset_id,
    trim(requested_name), nullif(trim(requested_alcohol), ''), nullif(trim(requested_mixer), ''),
    requested_strength, nullif(trim(requested_notes), ''),
    requested_unassigned,
    case when requested_unassigned then current_user_id end,
    case when matched_user_id is null then typed_name end
  ) returning id into saved_request_id;

  update public.events set status = 'live' where id = target_event_id and status = 'upcoming';
  return query select saved_request_id, null::uuid, 'Event bar'::text;
end;
$$;

-- Anything already sitting on someone's personal queue joins the shared board.
update public.drink_requests
set assigned_bartender_id = null
where status = 'assigned' and assigned_bartender_id is not null;
