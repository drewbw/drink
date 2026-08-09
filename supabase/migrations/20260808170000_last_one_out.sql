-- Nobody gets trapped in an event. Two holes closed:
--   * a lone guest could not end an event (wrong role) and had nothing else to leave behind;
--   * an owner with no host or bartender to hand to could not leave at all.
-- The rule is now simply: whoever is last in the room can turn the lights off.

create or replace function private.end_event(target_event_id uuid)
returns table (event_id uuid, event_status text, ended_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := (select auth.uid());
  saved_event public.events%rowtype;
begin
  if current_user_id is null then raise exception 'Authentication required'; end if;

  if not (select private.can_manage_event(target_event_id)) then
    if not exists (
      select 1 from public.event_people
      where event_people.event_id = target_event_id and event_people.user_id = current_user_id
    ) then
      raise exception 'You are not part of this event';
    end if;
    -- Roster entries without an account are names a host typed in, not people who can act, so a
    -- guest standing alone among them is still the last one here.
    if exists (
      select 1 from public.event_people
      where event_people.event_id = target_event_id
        and event_people.user_id is not null
        and event_people.user_id <> current_user_id
    ) then
      raise exception 'Only hosts and bartenders can end this event';
    end if;
  end if;

  update public.events
  set status = 'completed',
      ended_at = coalesce(events.ended_at, now()),
      ended_by = coalesce(events.ended_by, current_user_id)
  where id = target_event_id and status <> 'cancelled'
  returning * into saved_event;

  if saved_event.id is null then
    raise exception 'Event not found';
  end if;

  return query select saved_event.id, saved_event.status, saved_event.ended_at;
end;
$$;

create or replace function private.leave_event(target_event_id uuid)
returns table (event_id uuid, left_role text, handed_to text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := (select auth.uid());
  membership public.event_people;
  successor_id uuid;
  successor_name text;
begin
  if current_user_id is null then raise exception 'Authentication required'; end if;

  select * into membership from public.event_people
  where event_people.event_id = target_event_id and event_people.user_id = current_user_id
  limit 1;
  if membership.id is null then raise exception 'You are not part of this event'; end if;

  if exists (select 1 from public.events where id = target_event_id and owner_id = current_user_id) then
    -- Hosts first, then bartenders, then whoever else has been here longest. Someone has to hold it.
    select team.user_id, team.name
    into successor_id, successor_name
    from public.event_people as team
    where team.event_id = target_event_id
      and team.user_id is not null
      and team.user_id <> current_user_id
    order by case team.role when 'host' then 0 when 'bartender' then 1 else 2 end, team.created_at
    limit 1;

    if successor_id is null then
      -- Last one out closes the event rather than stranding it with an owner who has gone.
      update public.events
      set status = case when status = 'cancelled' then status else 'completed' end,
          ended_at = coalesce(events.ended_at, now()),
          ended_by = coalesce(events.ended_by, current_user_id)
      where id = target_event_id;
    else
      update public.events set owner_id = successor_id where id = target_event_id;
    end if;
  end if;

  delete from public.event_people where id = membership.id;
  delete from public.bartender_requests
  where bartender_requests.event_id = target_event_id and invitee_id = current_user_id and status = 'pending';

  return query select target_event_id, membership.role::text, successor_name;
end;
$$;
