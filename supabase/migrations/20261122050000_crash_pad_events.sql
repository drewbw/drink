-- Crash Pad: an overnight-guests event type. Friends staying the night get everything they need
-- (Wi-Fi, address, door code, where they're sleeping, what's provided, house rules, an emergency
-- contact) in one place, readable only by the host and the people in that Crash Pad.
--
-- One-event-at-a-time: the server never limited people to a single active event (join RPCs,
-- event_people triggers and constraints only guard bans/kicks/duplicates), so a Crash Pad
-- membership already coexists with a party. The single-event behaviour lives in the client's
-- "active event" lookup, which now skips Crash Pads.

-- 1. The event type.
alter table public.events drop constraint if exists events_event_type_check;
alter table public.events add constraint events_event_type_check
  check (event_type = any (array['wedding','party','festival','break','tea','meal','other','outings','crash_pad']));

-- 2. Sensitive stay details live in their own table so they never ride along with an events read.
create table if not exists public.event_stay_details (
  event_id uuid primary key references public.events(id) on delete cascade,
  wifi_name text check (char_length(wifi_name) <= 64),
  wifi_password text check (char_length(wifi_password) <= 128),
  address text check (char_length(address) <= 300),
  check_in_at timestamptz,
  check_out_at timestamptz,
  sleeping_notes text check (char_length(sleeping_notes) <= 500),
  essentials text[] not null default '{}' check (cardinality(essentials) <= 40),
  bring_notes text check (char_length(bring_notes) <= 500),
  door_code text check (char_length(door_code) <= 64),
  parking_notes text check (char_length(parking_notes) <= 300),
  house_rules text check (char_length(house_rules) <= 1000),
  emergency_name text check (char_length(emergency_name) <= 80),
  emergency_phone text check (char_length(emergency_phone) <= 40),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null,
  constraint event_stay_details_times check (check_out_at is null or check_in_at is null or check_out_at > check_in_at)
);

comment on table public.event_stay_details is 'Crash Pad stay details. Host and members read; only the event owner writes.';

create or replace function private.is_crash_pad_owner(target_event_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.events
    where id = target_event_id
      and owner_id = (select auth.uid())
      and event_type = 'crash_pad'
  );
$$;

create or replace function private.touch_event_stay_details()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.updated_at := now();
  new.updated_by := (select auth.uid());
  if tg_op = 'UPDATE' then new.event_id := old.event_id; new.created_at := old.created_at; end if;
  return new;
end;
$$;

drop trigger if exists touch_event_stay_details on public.event_stay_details;
create trigger touch_event_stay_details
  before insert or update on public.event_stay_details
  for each row execute function private.touch_event_stay_details();

alter table public.event_stay_details enable row level security;

revoke all on public.event_stay_details from anon, public;
grant select, insert, update, delete on public.event_stay_details to authenticated;
revoke execute on function private.is_crash_pad_owner(uuid) from public, anon;
grant execute on function private.is_crash_pad_owner(uuid) to authenticated;

drop policy if exists "Crash Pad host and members read stay details" on public.event_stay_details;
create policy "Crash Pad host and members read stay details"
  on public.event_stay_details for select to authenticated
  using ((select private.owns_event(event_id)) or (select private.is_event_member(event_id)));

drop policy if exists "Crash Pad host adds stay details" on public.event_stay_details;
create policy "Crash Pad host adds stay details"
  on public.event_stay_details for insert to authenticated
  with check ((select private.is_crash_pad_owner(event_id)));

drop policy if exists "Crash Pad host edits stay details" on public.event_stay_details;
create policy "Crash Pad host edits stay details"
  on public.event_stay_details for update to authenticated
  using ((select private.is_crash_pad_owner(event_id)))
  with check ((select private.is_crash_pad_owner(event_id)));

drop policy if exists "Crash Pad host removes stay details" on public.event_stay_details;
create policy "Crash Pad host removes stay details"
  on public.event_stay_details for delete to authenticated
  using ((select private.owns_event(event_id)));

-- 3. A Crash Pad has no bar: don't stock one.
create or replace function private.stock_new_event_bar()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if new.event_type = 'crash_pad' then return new; end if;
  insert into public.event_bar_items (event_id, kind, item_key, name, position, created_by)
  select new.id, stock.kind, stock.item_key, stock.name, stock.sort_position, new.owner_id
  from private.default_bar_stock() as stock
  on conflict (event_id, kind, item_key) do nothing;
  return new;
end;
$function$;

-- 4. "Message host" must work even when the host only takes messages from friends: people sharing
-- an active Crash Pad (host <-> member) can reach each other. "off" is still respected.
create or replace function private.can_receive_direct_message(recipient uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select exists (
    select from public.profiles p
    where p.id = recipient and (
      p.message_access = 'on' or (p.message_access = 'friends' and (
        exists (
          select from public.friendships f
          where f.user_one = least(recipient, (select auth.uid()))
            and f.user_two = greatest(recipient, (select auth.uid()))
            and f.status = 'accepted'
        ) or exists (
          select from public.events e
          join public.event_people me on me.event_id = e.id and me.user_id = (select auth.uid())
          join public.event_people them on them.event_id = e.id and them.user_id = recipient
          where e.event_type = 'crash_pad'
            and e.status in ('upcoming', 'live')
            and (e.owner_id = recipient or e.owner_id = (select auth.uid()))
        )
      ))
    )
  ) and (select auth.uid()) is not null;
$function$;

-- 5. Bartender seats don't exist in a Crash Pad.
create or replace function private.join_event_with_role(invite_token text, invite_code text, selected_role text)
returns table(event_id uuid, title text, event_type text, starts_at timestamp with time zone, joined_role text)
language plpgsql
security definer
set search_path = ''
as $function$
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
  if room.event_type='crash_pad' and selected_role='bartender' then raise exception 'A Crash Pad has no bar team'; end if;
  if selected_role<>'guest' and exists(select 1 from auth.users where id=actor and is_anonymous) then raise exception 'Create an account to join the bar team'; end if;
  select display_name into member_name from public.profiles where id=actor;
  insert into public.event_people(event_id,user_id,name,role,added_by) values(room.id,actor,coalesce(member_name,'Guest'),selected_role,actor) returning * into member;
  return query select room.id,room.title,room.event_type,room.starts_at,member.role;
end $function$;

notify pgrst, 'reload schema';
