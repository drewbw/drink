-- Personal stock bundles are reusable across events. Applying is one authenticated transaction.
create table public.bar_stock_presets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  name text not null check(length(btrim(name)) between 1 and 60),
  items jsonb not null check(jsonb_typeof(items)='array' and jsonb_array_length(items) between 1 and 200),
  created_at timestamptz not null default now()
);
create index bar_stock_presets_user_idx on public.bar_stock_presets(user_id,created_at);
alter table public.bar_stock_presets enable row level security;
revoke all on public.bar_stock_presets from anon,authenticated;
grant select,insert,delete on public.bar_stock_presets to authenticated;
create policy "Own stock presets" on public.bar_stock_presets for all to authenticated
  using(user_id=(select auth.uid())) with check(user_id=(select auth.uid()));

create function private.apply_bar_stock_preset(target_event_id uuid, stock_items jsonb) returns void
language plpgsql security definer set search_path='' as $$
declare item jsonb;
begin
  if auth.uid() is null or not private.can_manage_event(target_event_id) then raise exception 'Only the bar team can apply stock presets'; end if;
  perform 1 from public.events where id=target_event_id and status in ('live','upcoming') for update;
  if not found then raise exception 'This event has ended'; end if;
  if stock_items is null or jsonb_typeof(stock_items)<>'array' or jsonb_array_length(stock_items) not between 1 and 200 then raise exception 'Choose 1–200 stock items'; end if;
  for item in select value from jsonb_array_elements(stock_items) loop
    if item->>'kind' is null or item->>'kind' not in ('alcohol','mixer','water','cocktail')
      or coalesce(item->>'item_key','') !~ '^[a-z0-9][a-z0-9-]{0,99}$'
      or length(btrim(coalesce(item->>'name',''))) not between 1 and 60
      or length(coalesce(item->>'detail',''))>180
      or coalesce(item->>'quantity','') !~ '^[0-9]{1,3}(\.[0-9]{1,4})?$'
      or (item->>'quantity')::numeric<=0 or (item->>'quantity')::numeric>999
      then raise exception 'Check the preset items and quantities'; end if;
  end loop;
  if exists(select 1 from jsonb_array_elements(stock_items) v group by v->>'kind',v->>'item_key' having count(*)>1) then raise exception 'A preset cannot contain duplicate items'; end if;
  insert into public.event_bar_items(event_id,kind,item_key,name,detail,available,guest_disabled,custom,position,quantity,created_by)
  select target_event_id,v->>'kind',v->>'item_key',btrim(v->>'name'),nullif(btrim(v->>'detail'),''),true,false,coalesce((v->>'custom')::boolean,false),900,(v->>'quantity')::numeric,auth.uid()
    from jsonb_array_elements(stock_items) v
  on conflict(event_id,kind,item_key) do update set name=excluded.name,detail=excluded.detail,available=true,guest_disabled=false,quantity=excluded.quantity;
end $$;
create function public.apply_bar_stock_preset(target_event_id uuid,stock_items jsonb) returns void
language sql security invoker set search_path='' as $$ select private.apply_bar_stock_preset(target_event_id,stock_items) $$;
revoke all on function private.apply_bar_stock_preset(uuid,jsonb),public.apply_bar_stock_preset(uuid,jsonb) from public,anon;
grant execute on function private.apply_bar_stock_preset(uuid,jsonb),public.apply_bar_stock_preset(uuid,jsonb) to authenticated;

create table public.bartender_rounds (
  id uuid primary key default gen_random_uuid(), event_id uuid not null references public.events(id) on delete cascade,
  created_by uuid not null references public.profiles(id), client_key text not null check(length(client_key) between 8 and 120),
  max_drinks integer not null check(max_drinks between 1 and 500),
  ordered_drinks integer not null default 0 check(ordered_drinks>=0 and ordered_drinks<=max_drinks),
  created_at timestamptz not null default now(), expires_at timestamptz not null default now()+interval '1 hour', closed_at timestamptz,
  unique(created_by,client_key)
);
create index bartender_rounds_event_idx on public.bartender_rounds(event_id,created_at desc);
create table public.bartender_round_orders (
  round_id uuid not null references public.bartender_rounds(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  request_id uuid not null references public.drink_requests(id) on delete cascade,
  primary key(round_id,user_id), unique(request_id)
);
create index bartender_round_orders_user_idx on public.bartender_round_orders(user_id);
alter table public.bartender_rounds enable row level security;
alter table public.bartender_round_orders enable row level security;
revoke all on public.bartender_rounds,public.bartender_round_orders from anon,authenticated;
grant select on public.bartender_rounds,public.bartender_round_orders to authenticated;
create policy "Event members see rounds" on public.bartender_rounds for select to authenticated using((select private.is_event_member(event_id)));
create policy "Own round orders" on public.bartender_round_orders for select to authenticated using(user_id=(select auth.uid()));

create function private.start_bartender_round(target_event_id uuid,drink_limit integer,action_key text) returns uuid
language plpgsql security definer set search_path='' as $$
declare saved uuid; person uuid; room_title text;
begin
  if auth.uid() is null or not private.can_manage_event(target_event_id) then raise exception 'Only the bar team can start a round'; end if;
  select title into room_title from public.events where id=target_event_id and status in ('live','upcoming') for update;
  if not found then raise exception 'This event has ended'; end if;
  select id into saved from public.bartender_rounds where created_by=auth.uid() and client_key=action_key;
  if saved is not null then
    if not exists(select 1 from public.bartender_rounds where id=saved and event_id=target_event_id) then raise exception 'This action belongs to another event'; end if;
    return saved;
  end if;
  if exists(select 1 from public.bartender_rounds where event_id=target_event_id and closed_at is null and expires_at>now() and ordered_drinks<max_drinks) then raise exception 'There is already a round open'; end if;
  insert into public.bartender_rounds(event_id,created_by,client_key,max_drinks) values(target_event_id,auth.uid(),action_key,drink_limit) returning id into saved;
  for person in select user_id from public.event_people where event_id=target_event_id and user_id is not null union select owner_id from public.events where id=target_event_id loop
    perform private.enqueue_drink2_push(person,'bartender-round','New bartender round',room_title||': the bar is taking orders. '||drink_limit||' drinks available.',
      jsonb_build_object('screen','DrinkRequest','eventId',target_event_id,'eventTitle',room_title,'roundId',saved,'action','order-drink','categoryId','bartender-round'),'round:'||saved);
  end loop;
  return saved;
end $$;
create function public.start_bartender_round(target_event_id uuid,drink_limit integer,action_key text) returns uuid
language sql security invoker set search_path='' as $$ select private.start_bartender_round(target_event_id,drink_limit,action_key) $$;
create function private.close_bartender_round(target_round_id uuid) returns void
language plpgsql security definer set search_path='' as $$
declare room uuid;
begin
  select event_id into room from public.bartender_rounds where id=target_round_id;
  if auth.uid() is null or room is null or not private.can_manage_event(room) then raise exception 'Only the bar team can close a round'; end if;
  perform 1 from public.events where id=room for update;
  update public.bartender_rounds set closed_at=coalesce(closed_at,now()) where id=target_round_id;
end $$;
create function public.close_bartender_round(target_round_id uuid) returns void
language sql security invoker set search_path='' as $$ select private.close_bartender_round(target_round_id) $$;

create function private.request_bartender_round_drink(target_round_id uuid,target_event_id uuid,target_preset_id uuid,
  requested_name text,requested_alcohol text,requested_mixer text,requested_strength text,requested_notes text,
  requested_for text,requested_unassigned boolean,client_order_key text,requested_fulfilment text,requested_ratio text,requested_volume_ml integer)
returns table(request_id uuid,assigned_bartender_id uuid,assigned_bartender_name text)
language plpgsql security definer set search_path='' as $$
declare round public.bartender_rounds%rowtype; prior uuid; created record;
begin
  if auth.uid() is null then raise exception 'Please sign in again'; end if;
  -- Match the normal order path's event-first lock order. Every accepted order consumes one spot atomically.
  perform 1 from public.events where id=target_event_id and status in ('live','upcoming') for update;
  if not found or not private.is_event_member(target_event_id) then raise exception 'Join this active event to order'; end if;
  if coalesce(requested_unassigned,false) or nullif(btrim(requested_for),'') is not null then raise exception 'Order your own drink for this round'; end if;
  select * into round from public.bartender_rounds where id=target_round_id and event_id=target_event_id for update;
  if not found then raise exception 'Round not found'; end if;
  select o.request_id into prior from public.bartender_round_orders o where o.round_id=round.id and o.user_id=auth.uid();
  if prior is not null then
    return query select r.id,r.assigned_bartender_id,'Event bar'::text from public.drink_requests r where r.id=prior; return;
  end if;
  if round.closed_at is not null or round.expires_at<=now() or round.ordered_drinks>=round.max_drinks then raise exception 'This round has finished'; end if;
  if client_order_key is null or length(client_order_key) not between 8 and 120 then raise exception 'An order key is required'; end if;
  if exists(select 1 from public.drink_requests r where r.order_actor_id=auth.uid() and r.client_order_key=request_bartender_round_drink.client_order_key) then raise exception 'This order key has already been used'; end if;
  select * into created from private.create_drink_request_options(target_event_id,target_preset_id,requested_name,requested_alcohol,requested_mixer,requested_strength,requested_notes,'',false,client_order_key,requested_fulfilment,requested_ratio,requested_volume_ml);
  insert into public.bartender_round_orders(round_id,user_id,request_id) values(round.id,auth.uid(),created.request_id);
  update public.bartender_rounds set ordered_drinks=ordered_drinks+1 where id=round.id;
  update public.activity_notifications set read_at=now() where recipient=auth.uid() and kind='bartender-round' and data->>'roundId'=round.id::text and read_at is null;
  return query select created.request_id,created.assigned_bartender_id,created.assigned_bartender_name;
end $$;
create function public.request_bartender_round_drink(target_round_id uuid,target_event_id uuid,target_preset_id uuid,
  requested_name text,requested_alcohol text,requested_mixer text,requested_strength text,requested_notes text,
  requested_for text default '',requested_unassigned boolean default false,client_order_key text default null,
  requested_fulfilment text default null,requested_ratio text default null,requested_volume_ml integer default 250)
returns table(request_id uuid,assigned_bartender_id uuid,assigned_bartender_name text)
language sql security invoker set search_path='' as $$
  select * from private.request_bartender_round_drink(target_round_id,target_event_id,target_preset_id,requested_name,requested_alcohol,requested_mixer,requested_strength,requested_notes,requested_for,requested_unassigned,client_order_key,requested_fulfilment,requested_ratio,requested_volume_ml)
$$;
revoke all on function private.start_bartender_round(uuid,integer,text),public.start_bartender_round(uuid,integer,text),private.close_bartender_round(uuid),public.close_bartender_round(uuid),private.request_bartender_round_drink(uuid,uuid,uuid,text,text,text,text,text,text,boolean,text,text,text,integer),public.request_bartender_round_drink(uuid,uuid,uuid,text,text,text,text,text,text,boolean,text,text,text,integer) from public,anon;
grant execute on function private.start_bartender_round(uuid,integer,text),public.start_bartender_round(uuid,integer,text),private.close_bartender_round(uuid),public.close_bartender_round(uuid),private.request_bartender_round_drink(uuid,uuid,uuid,text,text,text,text,text,text,boolean,text,text,text,integer),public.request_bartender_round_drink(uuid,uuid,uuid,text,text,text,text,text,text,boolean,text,text,text,integer) to authenticated;
alter publication supabase_realtime add table public.bartender_rounds;
CREATE OR REPLACE FUNCTION private.enqueue_drink2_push(person uuid, kind text, title text, body text, data jsonb, dedupe text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if person is null or kind not in ('new-order','drink-ready','event-invite','bartender-invite','event-ended','event-access','event-update','order-cancelled','nudge','stock-empty','limited-drink','bartender-round','pace-warning','safe-ride') then return; end if;
  insert into public.activity_notifications(recipient,kind,title,body,data,dedupe_key)
  values(person,kind,left(title,100),left(coalesce(body,''),200),coalesce(data,'{}'::jsonb)||jsonb_build_object('notificationKind',kind),coalesce(dedupe,gen_random_uuid()::text))
  on conflict(recipient,dedupe_key) do nothing;
  if not private.drink2_notification_allowed(person,kind) then return; end if;
  insert into private.drink2_push_jobs as jobs(recipient,token,kind,payload,dedupe_key)
  select person,t.expo_push_token,kind,jsonb_build_object('title',left(title,100),'body',left(body,200),'categoryId',case when kind='bartender-round' then 'bartender-round' else null end,'data',coalesce(data,'{}'::jsonb)||jsonb_build_object('notificationKind',kind)),dedupe
  from public.device_push_tokens t where t.user_id=person
  on conflict(dedupe_key,token) do update set status='pending',payload=excluded.payload,available_at=now(),updated_at=now()
  where jobs.kind='drink-ready' and jobs.status='skipped' and jobs.attempts=0;
end $function$
;

CREATE OR REPLACE FUNCTION private.drink2_notification_allowed(person uuid, kind text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select coalesce((select p.push_enabled and case kind
    when 'new-order' then p.new_orders when 'drink-ready' then p.drink_ready
    when 'event-invite' then p.bartender_invites when 'bartender-invite' then p.bartender_invites
    when 'event-ended' then p.event_ended when 'nudge' then p.order_nudges
    when 'event-access' then p.important_activity when 'event-update' then p.important_activity when 'order-cancelled' then p.important_activity
    when 'stock-empty' then p.important_activity when 'bartender-round' then p.important_activity when 'limited-drink' then p.important_activity when 'pace-warning' then p.important_activity when 'safe-ride' then p.important_activity else false end
    from public.notification_preferences p where p.user_id=person),kind in ('new-order','drink-ready','event-invite','bartender-invite','event-ended','nudge','event-access','event-update','order-cancelled','stock-empty','limited-drink','bartender-round','pace-warning','safe-ride'))
$function$
;

CREATE OR REPLACE FUNCTION public.get_service_notices()
 RETURNS SETOF activity_notifications
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select a.* from public.activity_notifications a where a.recipient=(select auth.uid()) and a.read_at is null and (
    (a.kind in ('pace-warning','safe-ride') and a.created_at>now()-interval '24 hours'
      and (select count(*) from public.drink_requests r where r.requester_id=(select auth.uid()) and r.status='completed' and r.alcohol is not null and r.strength<>'none' and r.completed_at>now()-interval '24 hours') >= case when a.kind='safe-ride' then 9 else 7 end)
    or (a.kind='stock-empty' and exists(select 1 from public.event_bar_items b join public.events e on e.id=b.event_id
      where b.id=(a.data->>'itemId')::uuid and b.quantity=0 and b.available and e.status in ('live','upcoming') and (e.owner_id=(select auth.uid()) or private.can_manage_event(e.id))))
    or (a.kind='limited-drink' and exists(select 1 from public.event_drink_drops d join public.events e on e.id=d.event_id
      where d.id=(a.data->>'dropId')::uuid and d.claimed_spots<d.total_spots and d.expires_at>now() and e.status in ('live','upcoming')
      and private.is_event_member(e.id) and not exists(select 1 from public.drink_drop_claims c where c.drop_id=d.id and c.user_id=(select auth.uid()))))
    or (a.kind='bartender-round' and exists(select 1 from public.bartender_rounds r join public.events e on e.id=r.event_id
      where r.id=(a.data->>'roundId')::uuid and r.closed_at is null and r.expires_at>now() and r.ordered_drinks<r.max_drinks
      and e.status in ('live','upcoming') and private.is_event_member(e.id)
      and not exists(select 1 from public.bartender_round_orders o where o.round_id=r.id and o.user_id=(select auth.uid()))))
  ) order by case a.kind when 'safe-ride' then 0 when 'pace-warning' then 1 when 'limited-drink' then 2 else 3 end,a.created_at desc limit 12
$function$
;

