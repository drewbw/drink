-- Crash Pad amenity requests.
--
-- Guests ask the host for things ("Towel", "Phone charger", "Something else: oat milk") with an
-- optional note. The host sees an inbox and moves each request along:
--   requested -> on_the_way -> delivered   (guests can cancel while it's still 'requested').
-- * Guests insert and read their own rows; the Crash Pad host reads every row for their pad.
-- * Status changes go through public.set_crash_pad_amenity_status (security definer) so the
--   transition rules live in one place.
-- * Push + Home activity: 'stay-amenity-request' to the host for every new request,
--   'stay-amenity-on-the-way' and 'stay-amenity-delivered' to the guest. All three are gated by
--   the "important activity" preference (on by default), like 'stay-room' / 'stay-announcement'.

-- 1. Table -----------------------------------------------------------------------------------------

create or replace function private.valid_amenity_items(items text[])
returns boolean
language sql
immutable
set search_path = ''
as $$
  select items is not null and cardinality(items) <= 12 and not exists (
    select 1 from unnest(items) as i(item) where i.item is null or length(btrim(i.item)) not between 1 and 60
  );
$$;

create table if not exists public.crash_pad_amenity_requests (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id) on delete cascade,
  guest_id uuid not null references public.profiles(id) on delete cascade,
  items text[] not null default '{}',
  note text,
  status text not null default 'requested' check (status in ('requested', 'on_the_way', 'delivered', 'cancelled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  on_the_way_at timestamptz,
  delivered_at timestamptz,
  cancelled_at timestamptz,
  constraint crash_pad_amenity_items_valid check (private.valid_amenity_items(items)),
  constraint crash_pad_amenity_note_length check (note is null or length(note) <= 280),
  constraint crash_pad_amenity_not_empty check (cardinality(items) > 0 or length(btrim(coalesce(note, ''))) > 0)
);

create index if not exists crash_pad_amenity_requests_event_idx on public.crash_pad_amenity_requests (event_id, created_at desc);
create index if not exists crash_pad_amenity_requests_guest_idx on public.crash_pad_amenity_requests (guest_id, created_at desc);

-- Normalise on insert: trimmed, de-duplicated items, blank note -> null, fresh status. Only a guest
-- of a live Crash Pad can ask, and only for themselves; a small cap stops accidental floods.
create or replace function private.prepare_crash_pad_amenity_request()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  pad public.events%rowtype;
begin
  select * into pad from public.events where id = new.event_id;
  if pad.id is null or pad.event_type <> 'crash_pad' then raise exception 'This is not a Crash Pad'; end if;
  if pad.status in ('completed', 'cancelled') then raise exception 'This Crash Pad has ended'; end if;
  if pad.owner_id = new.guest_id then raise exception 'Hosts cannot request amenities from themselves'; end if;
  if not exists (select 1 from public.event_people p where p.event_id = new.event_id and p.user_id = new.guest_id) then
    raise exception 'Only guests of this Crash Pad can request amenities';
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
$$;

revoke execute on function private.prepare_crash_pad_amenity_request() from public, anon, authenticated;

drop trigger if exists prepare_crash_pad_amenity_request on public.crash_pad_amenity_requests;
create trigger prepare_crash_pad_amenity_request before insert on public.crash_pad_amenity_requests
  for each row execute function private.prepare_crash_pad_amenity_request();

-- 2. Access ----------------------------------------------------------------------------------------

alter table public.crash_pad_amenity_requests enable row level security;
revoke all on public.crash_pad_amenity_requests from anon, public, authenticated;
grant select on public.crash_pad_amenity_requests to authenticated;
grant insert (id, event_id, guest_id, items, note) on public.crash_pad_amenity_requests to authenticated;

drop policy if exists "Guests and the host read amenity requests" on public.crash_pad_amenity_requests;
create policy "Guests and the host read amenity requests" on public.crash_pad_amenity_requests for select to authenticated
  using (guest_id = (select auth.uid()) or (select private.is_crash_pad_owner(event_id)));

drop policy if exists "Guests request amenities" on public.crash_pad_amenity_requests;
create policy "Guests request amenities" on public.crash_pad_amenity_requests for insert to authenticated
  with check (guest_id = (select auth.uid()) and (select private.is_event_member(event_id)));

-- 3. Status changes ----------------------------------------------------------------------------------

create or replace function public.set_crash_pad_amenity_status(target_request uuid, next_status text)
returns public.crash_pad_amenity_requests
language plpgsql
security definer
set search_path = ''
as $$
declare
  req public.crash_pad_amenity_requests%rowtype;
  pad public.events%rowtype;
  me uuid := (select auth.uid());
begin
  if me is null then raise exception 'Authentication required'; end if;
  if next_status not in ('on_the_way', 'delivered', 'cancelled') then raise exception 'Unknown status'; end if;
  select * into req from public.crash_pad_amenity_requests where id = target_request for update;
  if req.id is null then raise exception 'Request not found'; end if;
  select * into pad from public.events where id = req.event_id;
  if req.status = next_status then return req; end if;
  if next_status = 'cancelled' then
    if req.guest_id <> me then raise exception 'Only the guest can cancel this request'; end if;
    if req.status = 'delivered' then raise exception 'This was already delivered'; end if;
    if req.status <> 'requested' then raise exception 'Your host is already on it'; end if;
  else
    if pad.owner_id is distinct from me then raise exception 'Only the host can update this request'; end if;
    if req.status in ('delivered', 'cancelled') then raise exception 'This request is closed'; end if;
    if next_status = 'on_the_way' and req.status <> 'requested' then raise exception 'This request is already on the way'; end if;
  end if;
  update public.crash_pad_amenity_requests set
    status = next_status,
    updated_at = now(),
    on_the_way_at = case when next_status = 'on_the_way' then now() else on_the_way_at end,
    delivered_at = case when next_status = 'delivered' then now() else delivered_at end,
    cancelled_at = case when next_status = 'cancelled' then now() else cancelled_at end
  where id = req.id
  returning * into req;
  return req;
end;
$$;

revoke execute on function public.set_crash_pad_amenity_status(uuid, text) from public, anon;
grant execute on function public.set_crash_pad_amenity_status(uuid, text) to authenticated;
grant execute on function private.valid_amenity_items(text[]) to authenticated;

-- A guest who leaves (or is removed) no longer needs anything brought to them.
create or replace function private.cancel_crash_pad_amenities_on_leave()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.user_id is not null then
    update public.crash_pad_amenity_requests set status = 'cancelled', cancelled_at = now(), updated_at = now()
    where event_id = old.event_id and guest_id = old.user_id and status in ('requested', 'on_the_way');
  end if;
  return old;
end;
$$;

revoke execute on function private.cancel_crash_pad_amenities_on_leave() from public, anon, authenticated;

drop trigger if exists crash_pad_amenities_guest_left on public.event_people;
create trigger crash_pad_amenities_guest_left after delete on public.event_people
  for each row execute function private.cancel_crash_pad_amenities_on_leave();

-- 4. Notifications ---------------------------------------------------------------------------------

create or replace function private.amenity_summary(items text[], note text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when cardinality(items) = 0 then coalesce(note, 'Something')
    when cardinality(items) <= 3 then array_to_string(items, ', ')
    else array_to_string(items[1:2], ', ') || ' +' || (cardinality(items) - 2)
  end;
$$;

create or replace function private.notify_crash_pad_amenity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  pad public.events%rowtype;
  guest_name text;
  host_name text;
  summary text := private.amenity_summary(new.items, new.note);
begin
  select * into pad from public.events where id = new.event_id;
  if pad.id is null then return new; end if;
  if tg_op = 'INSERT' then
    select nullif(split_part(btrim(display_name), ' ', 1), '') into guest_name from public.profiles where id = new.guest_id;
    perform private.enqueue_drink2_push(
      pad.owner_id, 'stay-amenity-request',
      coalesce(guest_name, 'A guest') || ' needs: ' || summary,
      case when new.note is not null and cardinality(new.items) > 0 then '"' || left(new.note, 120) || '"' || ' ' || chr(183) || ' ' || pad.title
        else pad.title || ' ' || chr(183) || ' Tap to mark it on the way.' end,
      jsonb_build_object('eventId', new.event_id, 'requestId', new.id, 'screen', 'CrashPad'),
      'stay-amenity-request:' || new.id
    );
    return new;
  end if;
  if new.status is not distinct from old.status then return new; end if;
  -- The host has seen it once it moves on: clear the unread Home row.
  if new.status <> 'requested' then
    update public.activity_notifications set read_at = now()
    where recipient = pad.owner_id and dedupe_key = 'stay-amenity-request:' || new.id and read_at is null;
  end if;
  if new.status in ('on_the_way', 'delivered') then
    select nullif(split_part(btrim(display_name), ' ', 1), '') into host_name from public.profiles where id = pad.owner_id;
    perform private.enqueue_drink2_push(
      new.guest_id,
      case when new.status = 'delivered' then 'stay-amenity-delivered' else 'stay-amenity-on-the-way' end,
      case when new.status = 'delivered' then 'Delivered: ' || summary else coalesce(host_name, 'Your host') || ' is on the way' end,
      case when new.status = 'delivered' then pad.title || ' ' || chr(183) || ' Sleep well.' else summary || ' ' || chr(183) || ' ' || pad.title end,
      jsonb_build_object('eventId', new.event_id, 'requestId', new.id, 'screen', 'CrashPad'),
      'stay-amenity-' || new.status || ':' || new.id
    );
  end if;
  return new;
end;
$$;

revoke execute on function private.notify_crash_pad_amenity() from public, anon, authenticated;

drop trigger if exists notify_crash_pad_amenity on public.crash_pad_amenity_requests;
create trigger notify_crash_pad_amenity after insert or update of status on public.crash_pad_amenity_requests
  for each row execute function private.notify_crash_pad_amenity();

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
    when kind in ('stay-room', 'stay-announcement', 'stay-amenity-request', 'stay-amenity-on-the-way', 'stay-amenity-delivered') then coalesce((select p.push_enabled and p.important_activity from public.notification_preferences p where p.user_id = person), true)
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
  if person is null or kind not in ('new-order','drink-ready','event-invite','bartender-invite','event-ended','event-access','event-update','order-cancelled','nudge','stock-empty','limited-drink','bartender-round','outing-chat','outing-plan','outing-late','pace-warning','safe-ride','stay-room','stay-announcement','stay-amenity-request','stay-amenity-on-the-way','stay-amenity-delivered') then return; end if;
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

-- 5. Realtime --------------------------------------------------------------------------------------

do $$
begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'crash_pad_amenity_requests') then
    alter publication supabase_realtime add table public.crash_pad_amenity_requests;
  end if;
end $$;

notify pgrst, 'reload schema';
