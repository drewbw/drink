-- The bar is now per event. Nothing is orderable until the host or a bartender says it is on site,
-- so the guest menu can never offer a spirit nobody brought. Water is stocked by default because
-- every venue has it, and it is orderable on its own as well as alongside a pour.

create table public.event_bar_items (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id) on delete cascade,
  kind text not null check (kind in ('alcohol', 'mixer', 'water', 'cocktail')),
  -- A stable slug so the app can match stock against cocktail recipes. Custom items slug their name.
  item_key text not null check (char_length(trim(item_key)) between 1 and 60),
  name text not null check (char_length(trim(name)) between 1 and 60),
  detail text check (detail is null or char_length(trim(detail)) between 1 and 90),
  -- Row present and available: on the menu. Row present and unavailable: deliberately taken off it.
  available boolean not null default true,
  custom boolean not null default false,
  position integer not null default 0,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint event_bar_items_unique unique (event_id, kind, item_key)
);

create index event_bar_items_event_idx on public.event_bar_items (event_id, kind, position);

alter table public.event_bar_items enable row level security;
grant select, insert, update, delete on public.event_bar_items to authenticated;

create policy "Event members can read the bar"
on public.event_bar_items for select to authenticated
using ((select private.is_event_member(event_id)));

create policy "The bar team can stock the bar"
on public.event_bar_items for insert to authenticated
with check ((select private.can_manage_event(event_id)));

create policy "The bar team can restock the bar"
on public.event_bar_items for update to authenticated
using ((select private.can_manage_event(event_id)))
with check ((select private.can_manage_event(event_id)));

create policy "The bar team can clear the bar"
on public.event_bar_items for delete to authenticated
using ((select private.can_manage_event(event_id)));

-- Water and the handful of soft mixers that exist at literally every event. Alcohol is deliberately
-- absent: the whole point is that the bar team declares what they actually carried in.
create or replace function private.default_bar_stock()
returns table (kind text, item_key text, name text, sort_position integer)
language sql
immutable
set search_path = ''
as $$
  select *
  from (values
    ('water'::text, 'still-water'::text, 'Still water'::text, 0::integer),
    ('water', 'sparkling-water', 'Sparkling water', 1),
    ('water', 'soda-water', 'Soda water', 2),
    ('water', 'tonic-water', 'Tonic water', 3),
    ('mixer', 'cola', 'Cola', 0),
    ('mixer', 'lemonade', 'Lemonade', 1),
    ('mixer', 'orange-juice', 'Orange juice', 2),
    ('mixer', 'lime-cordial', 'Lime cordial', 3)
  ) as stock(kind, item_key, name, sort_position);
$$;

create or replace function private.stock_new_event_bar()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.event_bar_items (event_id, kind, item_key, name, position, created_by)
  select new.id, stock.kind, stock.item_key, stock.name, stock.sort_position, new.owner_id
  from private.default_bar_stock() as stock
  on conflict (event_id, kind, item_key) do nothing;
  return new;
end;
$$;

create trigger stock_new_event_bar
after insert on public.events
for each row execute function private.stock_new_event_bar();

insert into public.event_bar_items (event_id, kind, item_key, name, position, created_by)
select events.id, stock.kind, stock.item_key, stock.name, stock.sort_position, events.owner_id
from public.events
cross join private.default_bar_stock() as stock
on conflict (event_id, kind, item_key) do nothing;

-- Water, juice and every other zero-proof order has no pour to measure, so 'none' joins the scale.
alter table public.drink_requests drop constraint if exists drink_requests_strength_check;
alter table public.drink_requests
  add constraint drink_requests_strength_check check (strength in ('none', 'light', 'standard', 'strong'));

alter table public.drink_presets drop constraint if exists drink_presets_strength_check;
alter table public.drink_presets
  add constraint drink_presets_strength_check check (strength in ('none', 'light', 'standard', 'strong'));

-- Walk-ups are real: a bartender logging an order for someone standing at the bar used to be
-- refused because only guests could file a request. Any member of the event can now order.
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
  if requested_strength not in ('none', 'light', 'standard', 'strong') then raise exception 'Choose a valid strength'; end if;
  if not exists (
    select 1 from public.events
    where id = target_event_id and status not in ('completed', 'cancelled')
  ) then raise exception 'This event is not accepting requests'; end if;
  if not exists (
    select 1 from public.event_people
    where event_id = target_event_id and user_id = current_user_id
  ) then raise exception 'Join this event to order a drink'; end if;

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

-- The menu changes mid-event: a bottle runs dry, someone finds another crate. Guests see it live.
-- Full replica identity so a removed line carries its event_id and still reaches the right room.
alter table public.event_bar_items replica identity full;

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'event_bar_items'
  ) then alter publication supabase_realtime add table public.event_bar_items; end if;
end;
$$;
