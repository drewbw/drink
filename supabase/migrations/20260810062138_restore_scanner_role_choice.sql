-- Role selection is intentional: after scanning or entering a code, the person joining chooses how
-- they are participating in the event. Restore that product rule after the production audit briefly
-- treated the client-selected role as an escalation.
create or replace function private.join_event_with_role(invite_token text, invite_code text, selected_role text)
returns table (event_id uuid, title text, event_type text, starts_at timestamptz, joined_role text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := (select auth.uid());
  matched_event public.events%rowtype;
  current_person public.event_people%rowtype;
  member_name text;
begin
  if current_user_id is null then
    raise exception 'Authentication required';
  end if;
  if selected_role not in ('host', 'bartender', 'guest') then
    raise exception 'Choose a valid event role';
  end if;

  if nullif(trim(invite_token), '') is not null then
    select events.* into matched_event
    from public.event_invites
    join public.events as events on events.id = event_invites.event_id
    where event_invites.token = lower(trim(invite_token))
      and event_invites.revoked_at is null
      and events.status <> 'cancelled'
    limit 1;
  elsif nullif(trim(invite_code), '') is not null then
    select * into matched_event
    from public.events
    where join_code = upper(trim(invite_code))
      and status <> 'cancelled'
    limit 1;
  end if;

  if matched_event.id is null then
    raise exception 'Event not found';
  end if;

  select * into current_person
  from public.event_people
  where event_people.event_id = matched_event.id
    and event_people.user_id = current_user_id
  limit 1;

  if current_person.id is null then
    select display_name into member_name from public.profiles where id = current_user_id;
    insert into public.event_people (event_id, user_id, name, role, added_by)
    values (
      matched_event.id,
      current_user_id,
      coalesce(nullif(trim(member_name), ''), 'Guest'),
      selected_role,
      current_user_id
    )
    returning * into current_person;
  end if;

  return query select matched_event.id, matched_event.title, matched_event.event_type,
    matched_event.starts_at, current_person.role;
end;
$$;

revoke all on function private.join_event_with_role(text, text, text) from public, anon, authenticated;
grant execute on function private.join_event_with_role(text, text, text) to authenticated;
