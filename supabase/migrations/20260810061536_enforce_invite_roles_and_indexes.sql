-- The database invite row, not a client-supplied query string, is the authority for the role.
-- The shared eight-character event code is intentionally guest-only.
create or replace function private.join_event_with_role(invite_token text, invite_code text, selected_role text)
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
  effective_role text;
begin
  if current_user_id is null then
    raise exception 'Authentication required';
  end if;

  if nullif(trim(invite_token), '') is not null then
    select * into matched_invite
    from public.event_invites
    where token = lower(trim(invite_token))
      and revoked_at is null
    limit 1;

    if matched_invite.id is not null then
      select * into matched_event
      from public.events
      where id = matched_invite.event_id
        and status <> 'cancelled';
      effective_role := matched_invite.role;
    end if;
  elsif nullif(trim(invite_code), '') is not null then
    select * into matched_event
    from public.events
    where join_code = upper(trim(invite_code))
      and status <> 'cancelled'
    limit 1;
    effective_role := 'guest';
  end if;

  if matched_event.id is null or effective_role not in ('host', 'bartender', 'guest') then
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
      effective_role,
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

create index if not exists drink_requests_logged_by_idx
  on public.drink_requests (logged_by)
  where logged_by is not null;

create index if not exists event_bar_items_created_by_idx
  on public.event_bar_items (created_by)
  where created_by is not null;

create index if not exists event_walk_up_people_created_by_idx
  on public.event_walk_up_people (created_by)
  where created_by is not null;

-- This is a trigger-only function; direct execution is not part of the app API.
revoke all on function private.stock_new_event_bar() from public, anon, authenticated;
