-- Crash Pad rooms + households.
--
-- * host_rooms: a host's reusable room library (name, photo, beds, sleeps, location, notes). Only the
--   owner writes. Members of a Crash Pad the room is offered in can read it.
-- * crash_pad_rooms: which saved rooms are offered in a Crash Pad (host writes).
-- * crash_pad_households: a party staying together ("The Smiths"), with a headcount for people
--   without the app (kids etc.) and the room the whole household sleeps in.
-- * crash_pad_guests: one row per guest per Crash Pad: their household and their room.
--   Composite foreign keys keep a guest's household/room inside the same Crash Pad, and removing a
--   room from the Crash Pad (or deleting it) quietly unallocates everyone in it.
-- Guests read everything in their Crash Pad; households and allocations are written through
-- security definer RPCs so the rules ("guests change only their own household", "only the host
-- allocates") live in one place. Guests get a push ("Your room is ready") when allocated.

-- 1. Helpers ---------------------------------------------------------------------------------------

create or replace function private.crash_pad_role(target_event uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when e.owner_id = (select auth.uid()) then 'owner'
    when exists (select 1 from public.event_people p where p.event_id = e.id and p.user_id = (select auth.uid())) then 'member'
  end
  from public.events e
  where e.id = target_event and e.event_type = 'crash_pad';
$$;

create or replace function private.valid_room_beds(beds jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select jsonb_typeof(beds) = 'array' and jsonb_array_length(beds) <= 12 and not exists (
    select 1 from jsonb_array_elements(beds) as b(item)
    where case
      when jsonb_typeof(b.item) <> 'object' then true
      when coalesce(b.item->>'kind', '') not in ('king','queen','double','single','bunk','sofa','air','cot','floor') then true
      when jsonb_typeof(b.item->'count') <> 'number' then true
      else (b.item->>'count')::numeric not in (1,2,3,4,5,6,7,8,9,10)
    end
  );
$$;

-- 2. Tables ----------------------------------------------------------------------------------------

create table if not exists public.host_rooms (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 60),
  photo_path text check (char_length(photo_path) <= 300),
  beds jsonb not null default '[]'::jsonb check (private.valid_room_beds(beds)),
  sleeps smallint not null default 2 check (sleeps between 1 and 30),
  location text check (char_length(location) <= 80),
  notes text check (char_length(notes) <= 600),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists host_rooms_owner_idx on public.host_rooms (owner_id, created_at);
comment on table public.host_rooms is 'A host''s reusable Crash Pad rooms. Owner writes; members of a Crash Pad offering the room read.';

create table if not exists public.crash_pad_rooms (
  event_id uuid not null references public.events(id) on delete cascade,
  room_id uuid not null references public.host_rooms(id) on delete cascade,
  position smallint not null default 0,
  created_at timestamptz not null default now(),
  primary key (event_id, room_id)
);
create index if not exists crash_pad_rooms_room_idx on public.crash_pad_rooms (room_id);
comment on table public.crash_pad_rooms is 'Saved rooms offered in a Crash Pad. Host writes; members read.';

create table if not exists public.crash_pad_households (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 50),
  extra_people smallint not null default 0 check (extra_people between 0 and 20),
  room_id uuid,
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint crash_pad_households_event_id_key unique (event_id, id),
  constraint crash_pad_households_room_fkey foreign key (event_id, room_id)
    references public.crash_pad_rooms(event_id, room_id) on delete set null (room_id)
);
create index if not exists crash_pad_households_room_idx on public.crash_pad_households (event_id, room_id);
comment on table public.crash_pad_households is 'A party staying together in a Crash Pad. Written through RPCs; members read.';

create table if not exists public.crash_pad_guests (
  event_id uuid not null references public.events(id) on delete cascade,
  profile_id uuid not null references auth.users(id) on delete cascade,
  household_id uuid,
  room_id uuid,
  updated_at timestamptz not null default now(),
  primary key (event_id, profile_id),
  constraint crash_pad_guests_household_fkey foreign key (event_id, household_id)
    references public.crash_pad_households(event_id, id) on delete set null (household_id),
  constraint crash_pad_guests_room_fkey foreign key (event_id, room_id)
    references public.crash_pad_rooms(event_id, room_id) on delete set null (room_id)
);
create index if not exists crash_pad_guests_household_idx on public.crash_pad_guests (event_id, household_id);
create index if not exists crash_pad_guests_room_idx on public.crash_pad_guests (event_id, room_id);
create index if not exists crash_pad_guests_profile_idx on public.crash_pad_guests (profile_id);
comment on table public.crash_pad_guests is 'Each Crash Pad guest''s household and room. Written through RPCs; members read.';

-- 3. Row housekeeping ------------------------------------------------------------------------------

create or replace function private.touch_host_room()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.updated_at := now();
  if tg_op = 'UPDATE' then new.id := old.id; new.owner_id := old.owner_id; new.created_at := old.created_at; end if;
  new.name := btrim(new.name);
  -- A photo must live in the owner's folder for this room: <owner>/<room>/<file>.
  if new.photo_path is not null and new.photo_path not like new.owner_id::text || '/' || new.id::text || '/%' then
    raise exception 'That photo does not belong to this room';
  end if;
  return new;
end;
$$;

drop trigger if exists touch_host_room on public.host_rooms;
create trigger touch_host_room before insert or update on public.host_rooms
  for each row execute function private.touch_host_room();

create or replace function private.touch_crash_pad_household()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.updated_at := now();
  new.name := btrim(new.name);
  if tg_op = 'UPDATE' then new.id := old.id; new.event_id := old.event_id; new.created_by := old.created_by; new.created_at := old.created_at; end if;
  return new;
end;
$$;

drop trigger if exists touch_crash_pad_household on public.crash_pad_households;
create trigger touch_crash_pad_household before insert or update on public.crash_pad_households
  for each row execute function private.touch_crash_pad_household();

-- People who leave (or are removed from) a Crash Pad leave its rooms and households too.
create or replace function private.cleanup_crash_pad_guest()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.user_id is not null then
    delete from public.crash_pad_guests where event_id = old.event_id and profile_id = old.user_id;
  end if;
  return old;
end;
$$;

drop trigger if exists crash_pad_guest_left on public.event_people;
create trigger crash_pad_guest_left after delete on public.event_people
  for each row execute function private.cleanup_crash_pad_guest();

-- 4. Read access -----------------------------------------------------------------------------------

create or replace function private.can_see_host_room(target_room uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.crash_pad_rooms cr
    join public.event_people p on p.event_id = cr.event_id and p.user_id = (select auth.uid())
    where cr.room_id = target_room
  );
$$;

alter table public.host_rooms enable row level security;
alter table public.crash_pad_rooms enable row level security;
alter table public.crash_pad_households enable row level security;
alter table public.crash_pad_guests enable row level security;

revoke all on public.host_rooms, public.crash_pad_rooms, public.crash_pad_households, public.crash_pad_guests from anon, public;
grant select, insert, update, delete on public.host_rooms to authenticated;
grant select, insert, update, delete on public.crash_pad_rooms to authenticated;
grant select on public.crash_pad_households, public.crash_pad_guests to authenticated;

drop policy if exists "Owners and their Crash Pad guests read rooms" on public.host_rooms;
create policy "Owners and their Crash Pad guests read rooms" on public.host_rooms for select to authenticated
  using (owner_id = (select auth.uid()) or (select private.can_see_host_room(id)));
drop policy if exists "Owners add rooms" on public.host_rooms;
create policy "Owners add rooms" on public.host_rooms for insert to authenticated
  with check (owner_id = (select auth.uid()));
drop policy if exists "Owners edit rooms" on public.host_rooms;
create policy "Owners edit rooms" on public.host_rooms for update to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
drop policy if exists "Owners delete rooms" on public.host_rooms;
create policy "Owners delete rooms" on public.host_rooms for delete to authenticated
  using (owner_id = (select auth.uid()));

drop policy if exists "Crash Pad host and members read offered rooms" on public.crash_pad_rooms;
create policy "Crash Pad host and members read offered rooms" on public.crash_pad_rooms for select to authenticated
  using ((select private.owns_event(event_id)) or (select private.is_event_member(event_id)));
drop policy if exists "Crash Pad host offers own rooms" on public.crash_pad_rooms;
create policy "Crash Pad host offers own rooms" on public.crash_pad_rooms for insert to authenticated
  with check ((select private.is_crash_pad_owner(event_id))
    and exists (select 1 from public.host_rooms r where r.id = room_id and r.owner_id = (select auth.uid())));
drop policy if exists "Crash Pad host orders rooms" on public.crash_pad_rooms;
create policy "Crash Pad host orders rooms" on public.crash_pad_rooms for update to authenticated
  using ((select private.is_crash_pad_owner(event_id))) with check ((select private.is_crash_pad_owner(event_id)));
drop policy if exists "Crash Pad host withdraws rooms" on public.crash_pad_rooms;
create policy "Crash Pad host withdraws rooms" on public.crash_pad_rooms for delete to authenticated
  using ((select private.is_crash_pad_owner(event_id)));

drop policy if exists "Crash Pad host and members read households" on public.crash_pad_households;
create policy "Crash Pad host and members read households" on public.crash_pad_households for select to authenticated
  using ((select private.owns_event(event_id)) or (select private.is_event_member(event_id)));

drop policy if exists "Crash Pad host and members read guests" on public.crash_pad_guests;
create policy "Crash Pad host and members read guests" on public.crash_pad_guests for select to authenticated
  using ((select private.owns_event(event_id)) or (select private.is_event_member(event_id)));

-- 5. RPCs ------------------------------------------------------------------------------------------

-- Moves one guest into a household (or out of one, with null). Guests move only themselves; the
-- host moves anyone. Joining an allocated household puts the guest in its room; leaving one clears
-- the room it gave them. A guest's own household disappears when its last member leaves it empty.
create or replace function public.set_crash_pad_household(target_event uuid, target_household uuid, target_profile uuid default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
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
  if my_role is null then raise exception 'Crash Pad not found'; end if;
  select * into pad from public.events where id = target_event;
  if pad.status in ('completed', 'cancelled') then raise exception 'This Crash Pad has ended'; end if;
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
$$;

-- Creates (null id) or edits a household. Anyone staying can create one; a guest who creates one
-- joins it. Edits: the host, or anyone in that household. Room changes go through allocation.
create or replace function public.save_crash_pad_household(target_event uuid, target_household uuid, household_name text, extra_people integer default 0)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  my_role text := private.crash_pad_role(target_event);
  pad public.events%rowtype;
  clean_name text := btrim(coalesce(household_name, ''));
  saved uuid;
begin
  if actor is null then raise exception 'Authentication required'; end if;
  if my_role is null then raise exception 'Crash Pad not found'; end if;
  select * into pad from public.events where id = target_event;
  if pad.status in ('completed', 'cancelled') then raise exception 'This Crash Pad has ended'; end if;
  if char_length(clean_name) not between 1 and 50 then raise exception 'Give the household a name (up to 50 characters)'; end if;
  if extra_people is null or extra_people not between 0 and 20 then raise exception 'Extra people must be between 0 and 20'; end if;

  if target_household is null then
    if (select count(*) from public.crash_pad_households where event_id = target_event) >= 40 then raise exception 'This Crash Pad already has 40 households'; end if;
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
$$;

-- The host deletes any household; a guest can delete theirs when nobody else is in it.
create or replace function public.delete_crash_pad_household(target_household uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  house public.crash_pad_households%rowtype;
begin
  if actor is null then raise exception 'Authentication required'; end if;
  select * into house from public.crash_pad_households where id = target_household;
  if house.id is null or private.crash_pad_role(house.event_id) is null then raise exception 'Household not found'; end if;
  if private.crash_pad_role(house.event_id) <> 'owner' and exists (
    select 1 from public.crash_pad_guests g where g.household_id = house.id and g.profile_id <> actor
  ) then raise exception 'Only the host can remove a household other people are in'; end if;
  if private.crash_pad_role(house.event_id) <> 'owner' and not exists (
    select 1 from public.crash_pad_guests g where g.household_id = house.id and g.profile_id = actor
  ) and house.created_by is distinct from actor then raise exception 'Only the host can remove this household'; end if;
  -- Members keep their room unless it came from the household.
  update public.crash_pad_guests set room_id = null, updated_at = now()
  where household_id = house.id and room_id is not distinct from house.room_id and house.room_id is not null;
  delete from public.crash_pad_households where id = house.id;
end;
$$;

-- Host only. Allocates (or, with a null room, unallocates) a household or a single guest.
-- Allocating a household moves everyone in it. Over capacity is allowed: the app warns first.
create or replace function public.allocate_crash_pad_room(target_event uuid, target_household uuid, target_profile uuid, target_room uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  pad public.events%rowtype;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if private.crash_pad_role(target_event) is distinct from 'owner' then raise exception 'Only the host can allocate rooms'; end if;
  select * into pad from public.events where id = target_event;
  if pad.status in ('completed', 'cancelled') then raise exception 'This Crash Pad has ended'; end if;
  if (target_household is null) = (target_profile is null) then raise exception 'Choose a household or a guest'; end if;
  if target_room is not null and not exists (select 1 from public.crash_pad_rooms where event_id = target_event and room_id = target_room) then
    raise exception 'Add that room to this Crash Pad first';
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
$$;

-- Host only. Replaces the set of saved rooms offered in a Crash Pad, keeping the given order.
-- Withdrawn rooms unallocate their guests (foreign keys set the room to null).
create or replace function public.set_crash_pad_rooms(target_event uuid, room_ids uuid[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  wanted uuid[] := coalesce(room_ids, '{}');
begin
  if actor is null then raise exception 'Authentication required'; end if;
  if private.crash_pad_role(target_event) is distinct from 'owner' then raise exception 'Only the host can choose the rooms'; end if;
  if cardinality(wanted) > 30 then raise exception 'Offer up to 30 rooms'; end if;
  if exists (select 1 from unnest(wanted) as w(id) where not exists (select 1 from public.host_rooms r where r.id = w.id and r.owner_id = actor)) then
    raise exception 'You can only offer your own rooms';
  end if;
  delete from public.crash_pad_rooms where event_id = target_event and not (room_id = any (wanted));
  insert into public.crash_pad_rooms (event_id, room_id, position)
  select target_event, w.id, (min(w.ord) - 1)::smallint from unnest(wanted) with ordinality as w(id, ord) group by w.id
  on conflict (event_id, room_id) do update set position = excluded.position;
end;
$$;

revoke execute on function public.set_crash_pad_household(uuid, uuid, uuid), public.save_crash_pad_household(uuid, uuid, text, integer),
  public.delete_crash_pad_household(uuid), public.allocate_crash_pad_room(uuid, uuid, uuid, uuid), public.set_crash_pad_rooms(uuid, uuid[]) from public, anon;
grant execute on function public.set_crash_pad_household(uuid, uuid, uuid), public.save_crash_pad_household(uuid, uuid, text, integer),
  public.delete_crash_pad_household(uuid), public.allocate_crash_pad_room(uuid, uuid, uuid, uuid), public.set_crash_pad_rooms(uuid, uuid[]) to authenticated;
revoke execute on function private.crash_pad_role(uuid), private.can_see_host_room(uuid) from public, anon;
grant execute on function private.crash_pad_role(uuid), private.can_see_host_room(uuid) to authenticated;
grant execute on function private.valid_room_beds(jsonb) to authenticated;

-- 6. "Your room is ready" ----------------------------------------------------------------------------

create or replace function private.notify_crash_pad_room()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  room_name text;
  pad public.events%rowtype;
begin
  if new.room_id is null or (tg_op = 'UPDATE' and old.room_id is not distinct from new.room_id) then return new; end if;
  -- Nobody needs a push for a room they put themselves in (joining an allocated household).
  if new.profile_id = (select auth.uid()) then return new; end if;
  select * into pad from public.events where id = new.event_id;
  if pad.id is null or pad.status in ('completed', 'cancelled') or pad.owner_id = new.profile_id then return new; end if;
  select name into room_name from public.host_rooms where id = new.room_id;
  perform private.enqueue_drink2_push(
    new.profile_id, 'stay-room',
    'Your room is ready: ' || coalesce(room_name, 'your room'),
    pad.title || ' · Tap for your bed, Wi-Fi and house notes.',
    jsonb_build_object('eventId', new.event_id, 'roomId', new.room_id, 'screen', 'CrashPad'),
    'stay-room:' || new.event_id || ':' || new.profile_id || ':' || new.room_id
  );
  return new;
end;
$$;

drop trigger if exists notify_crash_pad_room on public.crash_pad_guests;
create trigger notify_crash_pad_room after insert or update of room_id on public.crash_pad_guests
  for each row execute function private.notify_crash_pad_room();

create or replace function private.drink2_notification_allowed(person uuid, kind text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select case
    when kind = 'direct-message' then coalesce((select p.push_enabled from public.notification_preferences p where p.user_id = person), true)
    when kind = 'price-drop' then coalesce((select p.push_enabled and p.price_drops from public.notification_preferences p where p.user_id = person), true)
    when kind = 'app-update' then coalesce((select p.push_enabled from public.notification_preferences p where p.user_id = person), true)
    when kind = 'stay-room' then coalesce((select p.push_enabled and p.important_activity from public.notification_preferences p where p.user_id = person), true)
    else private.drink2_notification_allowed_before_market(person, kind)
  end;
$function$;

create or replace function private.enqueue_drink2_push(person uuid, kind text, title text, body text, data jsonb, dedupe text)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if kind='price-drop' then
    if person is null or not private.drink2_notification_allowed(person,kind) then return; end if;
    insert into private.drink2_push_jobs(recipient,token,kind,payload,dedupe_key)
    select person,t.expo_push_token,kind,jsonb_build_object('title',left(title,100),'body',left(coalesce(body,''),200),'data',coalesce(data,'{}'::jsonb)||jsonb_build_object('notificationKind',kind,'alertMode',w.alert_mode)),dedupe
    from public.device_push_tokens t join public.price_watches w on w.user_id=t.user_id
    where t.user_id=person and w.product_id::text=data->>'productId' and w.alerts
    on conflict(dedupe_key,token) do nothing;
    return;
  end if;
  if kind like 'outing-%' or exists(select 1 from public.events e where e.id::text=data->>'eventId' and e.event_type='outings') then return; end if;
  if person is null or kind not in ('new-order','drink-ready','event-invite','bartender-invite','event-ended','event-access','event-update','order-cancelled','nudge','stock-empty','limited-drink','bartender-round','outing-chat','outing-plan','outing-late','pace-warning','safe-ride','stay-room') then return; end if;
  insert into public.activity_notifications(recipient,kind,title,body,data,dedupe_key)
  values(person,kind,left(title,100),left(coalesce(body,''),200),coalesce(data,'{}'::jsonb)||jsonb_build_object('notificationKind',kind),coalesce(dedupe,gen_random_uuid()::text))
  on conflict(recipient,dedupe_key) do nothing;
  if not private.drink2_notification_allowed(person,kind) then return; end if;
  insert into private.drink2_push_jobs as jobs(recipient,token,kind,payload,dedupe_key)
  select person,t.expo_push_token,kind,jsonb_build_object('title',left(title,100),'body',left(coalesce(body,''),200),'data',coalesce(data,'{}'::jsonb)||jsonb_build_object('notificationKind',kind))||case when kind='bartender-round' then jsonb_build_object('categoryId','bartender-round') else '{}'::jsonb end,dedupe
  from public.device_push_tokens t where t.user_id=person
  on conflict(dedupe_key,token) do update set status='pending',payload=excluded.payload,available_at=now(),updated_at=now()
  where jobs.kind='drink-ready' and jobs.status='skipped' and jobs.attempts=0;
end $function$;

-- 7. Room photos: private bucket. The owner writes into <owner>/<room>/; the owner reads, and so do
-- members of a Crash Pad where that room is allocated (to a guest or a household). --------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('stay-rooms', 'stay-rooms', false, 10485760, array['image/jpeg','image/png','image/webp','image/heic','image/heif'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create or replace function private.stay_room_photo_writable(object_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select object_name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[A-Za-z0-9_-]{1,80}\.(jpg|jpeg|png|webp|heic|heif)$'
    and split_part(object_name, '/', 1) = (select auth.uid())::text
    and exists (
      select 1 from public.host_rooms r
      where r.id::text = split_part(object_name, '/', 2) and r.owner_id = (select auth.uid())
    );
$$;

create or replace function private.stay_room_photo_readable(object_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select auth.uid()) is not null and (
    split_part(object_name, '/', 1) = (select auth.uid())::text
    or exists (
      select 1 from public.host_rooms r
      join public.crash_pad_rooms cr on cr.room_id = r.id
      join public.event_people p on p.event_id = cr.event_id and p.user_id = (select auth.uid())
      where r.photo_path = object_name
        and (
          exists (select 1 from public.crash_pad_guests g where g.event_id = cr.event_id and g.room_id = r.id)
          or exists (select 1 from public.crash_pad_households h where h.event_id = cr.event_id and h.room_id = r.id)
        )
    )
  );
$$;

revoke execute on function private.stay_room_photo_writable(text), private.stay_room_photo_readable(text) from public, anon;
grant execute on function private.stay_room_photo_writable(text), private.stay_room_photo_readable(text) to authenticated;

drop policy if exists "Room photos read by owner and allocated guests" on storage.objects;
create policy "Room photos read by owner and allocated guests" on storage.objects for select to authenticated
  using (bucket_id = 'stay-rooms' and private.stay_room_photo_readable(name));
drop policy if exists "Room owners upload room photos" on storage.objects;
create policy "Room owners upload room photos" on storage.objects for insert to authenticated
  with check (bucket_id = 'stay-rooms' and private.stay_room_photo_writable(name));
drop policy if exists "Room owners replace room photos" on storage.objects;
create policy "Room owners replace room photos" on storage.objects for update to authenticated
  using (bucket_id = 'stay-rooms' and private.stay_room_photo_writable(name))
  with check (bucket_id = 'stay-rooms' and private.stay_room_photo_writable(name));
drop policy if exists "Room owners remove room photos" on storage.objects;
create policy "Room owners remove room photos" on storage.objects for delete to authenticated
  using (bucket_id = 'stay-rooms' and split_part(name, '/', 1) = (select auth.uid())::text);

notify pgrst, 'reload schema';
