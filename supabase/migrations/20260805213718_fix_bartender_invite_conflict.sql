create or replace function private.join_event_by_token(invite_token text)
returns table (event_id uuid, title text, event_type text, starts_at timestamptz, joined_role text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := (select auth.uid());
  matched_invite public.event_invites%rowtype;
  matched_event public.events%rowtype;
  current_person public.event_people%rowtype;
  member_name text;
begin
  if current_user_id is null then
    raise exception 'Authentication required';
  end if;

  select * into matched_invite
  from public.event_invites
  where token = lower(trim(invite_token)) and revoked_at is null
  limit 1;
  if matched_invite.id is null then raise exception 'Invitation not found'; end if;

  select * into matched_event
  from public.events
  where id = matched_invite.event_id and status <> 'cancelled';
  if matched_event.id is null then raise exception 'Event not found'; end if;

  if matched_invite.role = 'bartender' then
    if matched_event.owner_id = current_user_id then
      raise exception 'The event owner cannot claim their own bartender invitation';
    end if;
    insert into public.bartender_requests (event_id, requester_id, invitee_id)
    values (matched_event.id, matched_event.owner_id, current_user_id)
    on conflict on constraint bartender_requests_event_invitee_unique do update
    set status = 'pending', requester_id = excluded.requester_id, created_at = now(), responded_at = null;
  elsif matched_event.owner_id <> current_user_id then
    select * into current_person
    from public.event_people
    where event_people.event_id = matched_event.id and event_people.user_id = current_user_id
    limit 1;
    if current_person.id is null then
      select display_name into member_name from public.profiles where id = current_user_id;
      insert into public.event_people (event_id, user_id, name, role, added_by)
      values (matched_event.id, current_user_id, coalesce(nullif(trim(member_name), ''), 'Guest'), 'guest', current_user_id);
    end if;
  end if;

  return query select
    matched_event.id,
    matched_event.title,
    matched_event.event_type,
    matched_event.starts_at,
    case when matched_invite.role = 'bartender' then 'bartender_request' else 'guest' end;
end;
$$;
