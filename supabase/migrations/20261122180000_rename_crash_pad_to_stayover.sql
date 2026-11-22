-- Rename the overnight-guests event type's user-facing text from "Crash Pad" to "Stayover".
-- Internal identifiers (event_type 'crash_pad', tables, functions, notification kinds) are unchanged.

CREATE OR REPLACE FUNCTION private.join_event_with_role(invite_token text, invite_code text, selected_role text)
 RETURNS TABLE(event_id uuid, title text, event_type text, starts_at timestamp with time zone, joined_role text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor uuid:=auth.uid(); room public.events%rowtype; allowed_role text:='guest'; member public.event_people%rowtype; member_name text;
begin
  if actor is null then raise exception 'Authentication required'; end if;
  if selected_role not in ('guest','host','bartender') then raise exception 'Choose a valid role'; end if;
  if nullif(btrim(invite_token),'') is not null then
    select e.* into room from public.event_invites i join public.events e on e.id=i.event_id where i.token=lower(btrim(invite_token)) and i.revoked_at is null;
    select role into allowed_role from public.event_invites where token=lower(btrim(invite_token)) and revoked_at is null;
  else select * into room from public.events where join_code=upper(btrim(invite_code)); end if;
  if room.id is null or room.status='cancelled' or room.event_type='outings' then raise exception 'Event not found'; end if;
  perform 1 from public.events where id=room.id for update;
  select * into member from public.event_people where event_people.event_id=room.id and user_id=actor;
  if member.id is not null then return query select room.id,room.title,room.event_type,room.starts_at,member.role; return; end if;
  if room.status='completed' then raise exception 'This event has ended'; end if;
  if selected_role<>allowed_role then raise exception 'This invitation does not grant that role'; end if;
  if room.event_type='crash_pad' and selected_role='bartender' then raise exception 'A Stayover has no bar team'; end if;
  if selected_role<>'guest' and exists(select 1 from auth.users where id=actor and is_anonymous) then raise exception 'Create an account to join the bar team'; end if;
  select display_name into member_name from public.profiles where id=actor;
  insert into public.event_people(event_id,user_id,name,role,added_by) values(room.id,actor,coalesce(member_name,'Guest'),selected_role,actor) returning * into member;
  return query select room.id,room.title,room.event_type,room.starts_at,member.role;
end $function$;

CREATE OR REPLACE FUNCTION private.prepare_crash_pad_amenity_request()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  pad public.events%rowtype;
begin
  select * into pad from public.events where id = new.event_id;
  if pad.id is null or pad.event_type <> 'crash_pad' then raise exception 'This is not a Stayover'; end if;
  if pad.status in ('completed', 'cancelled') then raise exception 'This Stayover has ended'; end if;
  if pad.owner_id = new.guest_id then raise exception 'Hosts cannot request amenities from themselves'; end if;
  if not exists (select 1 from public.event_people p where p.event_id = new.event_id and p.user_id = new.guest_id) then
    raise exception 'Only guests of this Stayover can request amenities';
  end if;
  new.items := coalesce((
    select array_agg(item order by first_seen) from (
      select btrim(i.item) as item, min(i.ord) as first_seen
      from unnest(new.items) with ordinality as i(item, ord)
      where length(btrim(coalesce(i.item, ''))) > 0
      group by btrim(i.item)
    ) d
  ), '{}');
  new.note := nullif(btrim(coalesce(new.note, '')), '');
  new.status := 'requested';
  new.created_at := now();
  new.updated_at := now();
  new.on_the_way_at := null;
  new.delivered_at := null;
  new.cancelled_at := null;
  if (select count(*) from public.crash_pad_amenity_requests r
      where r.event_id = new.event_id and r.guest_id = new.guest_id and r.status in ('requested', 'on_the_way')) >= 8 then
    raise exception 'You already have a few requests open. Give your host a moment.';
  end if;
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.allocate_crash_pad_room(target_event uuid, target_household uuid, target_profile uuid, target_room uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  pad public.events%rowtype;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if private.crash_pad_role(target_event) is distinct from 'owner' then raise exception 'Only the host can allocate rooms'; end if;
  select * into pad from public.events where id = target_event;
  if pad.status in ('completed', 'cancelled') then raise exception 'This Stayover has ended'; end if;
  if (target_household is null) = (target_profile is null) then raise exception 'Choose a household or a guest'; end if;
  if target_room is not null and not exists (select 1 from public.crash_pad_rooms where event_id = target_event and room_id = target_room) then
    raise exception 'Add that room to this Stayover first';
  end if;

  if target_household is not null then
    update public.crash_pad_households set room_id = target_room where id = target_household and event_id = target_event;
    if not found then raise exception 'Household not found'; end if;
    update public.crash_pad_guests set room_id = target_room, updated_at = now()
    where event_id = target_event and household_id = target_household and room_id is distinct from target_room;
    return;
  end if;

  if target_profile = pad.owner_id then raise exception 'You''re the host: you already have a bed'; end if;
  if not exists (select 1 from public.event_people p where p.event_id = target_event and p.user_id = target_profile) then
    raise exception 'That person isn''t staying here';
  end if;
  insert into public.crash_pad_guests as g (event_id, profile_id, room_id, updated_at)
  values (target_event, target_profile, target_room, now())
  on conflict (event_id, profile_id) do update set room_id = excluded.room_id, updated_at = now()
  where g.room_id is distinct from excluded.room_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.save_crash_pad_household(target_event uuid, target_household uuid, household_name text, extra_people integer DEFAULT 0)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  actor uuid := auth.uid();
  my_role text := private.crash_pad_role(target_event);
  pad public.events%rowtype;
  clean_name text := btrim(coalesce(household_name, ''));
  saved uuid;
begin
  if actor is null then raise exception 'Authentication required'; end if;
  if my_role is null then raise exception 'Stayover not found'; end if;
  select * into pad from public.events where id = target_event;
  if pad.status in ('completed', 'cancelled') then raise exception 'This Stayover has ended'; end if;
  if char_length(clean_name) not between 1 and 50 then raise exception 'Give the household a name (up to 50 characters)'; end if;
  if extra_people is null or extra_people not between 0 and 20 then raise exception 'Extra people must be between 0 and 20'; end if;

  if target_household is null then
    if (select count(*) from public.crash_pad_households where event_id = target_event) >= 40 then raise exception 'This Stayover already has 40 households'; end if;
    insert into public.crash_pad_households (event_id, name, extra_people, created_by)
    values (target_event, clean_name, extra_people, actor) returning id into saved;
    if my_role <> 'owner' then perform public.set_crash_pad_household(target_event, saved, actor); end if;
    return saved;
  end if;

  if my_role <> 'owner' and not exists (
    select 1 from public.crash_pad_guests g where g.event_id = target_event and g.profile_id = actor and g.household_id = target_household
  ) then raise exception 'Only the host or people in this household can edit it'; end if;
  update public.crash_pad_households set name = clean_name, extra_people = save_crash_pad_household.extra_people
  where id = target_household and event_id = target_event returning id into saved;
  if saved is null then raise exception 'Household not found'; end if;
  return saved;
end;
$function$;

CREATE OR REPLACE FUNCTION public.set_crash_pad_household(target_event uuid, target_household uuid, target_profile uuid DEFAULT NULL::uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  actor uuid := auth.uid();
  person uuid := coalesce(target_profile, auth.uid());
  my_role text := private.crash_pad_role(target_event);
  pad public.events%rowtype;
  previous public.crash_pad_guests%rowtype;
  old_house public.crash_pad_households%rowtype;
  new_house public.crash_pad_households%rowtype;
  next_room uuid;
begin
  if actor is null then raise exception 'Authentication required'; end if;
  if my_role is null then raise exception 'Stayover not found'; end if;
  select * into pad from public.events where id = target_event;
  if pad.status in ('completed', 'cancelled') then raise exception 'This Stayover has ended'; end if;
  if person <> actor and my_role <> 'owner' then raise exception 'Only the host can move other guests'; end if;
  if person = pad.owner_id then raise exception 'The host doesn''t need a household'; end if;
  if not exists (select 1 from public.event_people p where p.event_id = target_event and p.user_id = person) then raise exception 'That person isn''t staying here'; end if;
  if target_household is not null then
    select * into new_house from public.crash_pad_households where id = target_household and event_id = target_event;
    if new_house.id is null then raise exception 'Household not found'; end if;
  end if;

  select * into previous from public.crash_pad_guests where event_id = target_event and profile_id = person for update;
  if previous.household_id is not null then select * into old_house from public.crash_pad_households where id = previous.household_id; end if;
  if previous.household_id is not distinct from target_household and previous.profile_id is not null then return; end if;

  next_room := previous.room_id;
  if new_house.room_id is not null then next_room := new_house.room_id;
  elsif old_house.id is not null and old_house.room_id is not distinct from previous.room_id then next_room := null;
  end if;

  insert into public.crash_pad_guests as g (event_id, profile_id, household_id, room_id, updated_at)
  values (target_event, person, target_household, next_room, now())
  on conflict (event_id, profile_id) do update set household_id = excluded.household_id, room_id = excluded.room_id, updated_at = now();

  if old_house.id is not null and old_house.created_by = person and old_house.extra_people = 0
    and not exists (select 1 from public.crash_pad_guests g where g.household_id = old_house.id) then
    delete from public.crash_pad_households where id = old_house.id;
  end if;
end;
$function$;

notify pgrst, 'reload schema';
