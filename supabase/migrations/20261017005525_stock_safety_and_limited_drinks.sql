-- All stock writes and claims share the existing event lock used by order completion.
create or replace function private.enqueue_drink2_push(person uuid,kind text,title text,body text,data jsonb,dedupe text)
returns void language plpgsql security definer set search_path='' as $$
begin
  if person is null or kind not in ('new-order','drink-ready','event-invite','bartender-invite','event-ended','event-access','event-update','order-cancelled','nudge','stock-empty','limited-drink','pace-warning','safe-ride') then return; end if;
  insert into public.activity_notifications(recipient,kind,title,body,data,dedupe_key)
  values(person,kind,left(title,100),left(coalesce(body,''),200),coalesce(data,'{}'::jsonb)||jsonb_build_object('notificationKind',kind),coalesce(dedupe,gen_random_uuid()::text))
  on conflict(recipient,dedupe_key) do nothing;
  if not private.drink2_notification_allowed(person,kind) then return; end if;
  insert into private.drink2_push_jobs as jobs(recipient,token,kind,payload,dedupe_key)
  select person,t.expo_push_token,kind,jsonb_build_object('title',left(title,100),'body',left(body,200),'data',coalesce(data,'{}'::jsonb)||jsonb_build_object('notificationKind',kind)),dedupe
  from public.device_push_tokens t where t.user_id=person
  on conflict(dedupe_key,token) do update set status='pending',payload=excluded.payload,available_at=now(),updated_at=now()
  where jobs.kind='drink-ready' and jobs.status='skipped' and jobs.attempts=0;
end $$;
alter table public.event_bar_items alter column quantity type numeric(12,4);
create table public.event_stock_settings (
  event_id uuid primary key references public.events(id) on delete cascade,
  auto_quantity boolean not null default false,
  consumption_rate numeric not null default 1 check(consumption_rate between .25 and 3),
  updated_at timestamptz not null default now()
);
alter table public.event_stock_settings enable row level security;
revoke all on public.event_stock_settings from anon,authenticated;
grant select on public.event_stock_settings to authenticated;
create policy "Members read stock settings" on public.event_stock_settings for select to authenticated using ((select private.is_event_member(event_id)));

create function private.set_stock_automation(target_event_id uuid,enabled boolean,rate numeric)
returns void language plpgsql security definer set search_path='' as $$
begin
  if auth.uid() is null or not private.can_manage_event(target_event_id) then raise exception 'Only the bar team can change stock tracking'; end if;
  if rate is null or rate not between .25 and 3 or enabled is null then raise exception 'Choose a valid usage rate'; end if;
  perform 1 from public.events where id=target_event_id and status in ('upcoming','live') for update;
  if not found then raise exception 'This event has ended'; end if;
  -- The existing meter displays ten units for uncounted stock. Freeze that starting estimate.
  if enabled and not exists(select 1 from public.event_stock_settings where event_id=target_event_id and auto_quantity) then
    update public.event_bar_items set quantity=10 where event_id=target_event_id and available and quantity is null and kind<>'cocktail';
  end if;
  insert into public.event_stock_settings values(target_event_id,enabled,rate,now())
    on conflict(event_id) do update set auto_quantity=excluded.auto_quantity,consumption_rate=excluded.consumption_rate,updated_at=now();
end $$;
create function public.set_stock_automation(target_event_id uuid,enabled boolean,rate numeric)
returns void language sql security invoker set search_path='' as $$ select private.set_stock_automation(target_event_id,enabled,rate) $$;
revoke all on function private.set_stock_automation(uuid,boolean,numeric), public.set_stock_automation(uuid,boolean,numeric) from public,anon;
grant execute on function private.set_stock_automation(uuid,boolean,numeric), public.set_stock_automation(uuid,boolean,numeric) to authenticated;

create table private.drink_stock_ledger (
  request_id uuid not null references public.drink_requests(id) on delete cascade,
  item_id uuid not null references public.event_bar_items(id) on delete cascade,
  amount numeric not null check(amount>=0), active boolean not null default true,
  primary key(request_id,item_id)
);
create index drink_stock_ledger_item_idx on private.drink_stock_ledger(item_id);
alter table private.drink_stock_ledger enable row level security;
revoke all on private.drink_stock_ledger from public,anon,authenticated;
create function private.guard_auto_stock() returns trigger language plpgsql security definer set search_path='' as $$
begin
  if pg_trigger_depth()=1 then
    perform 1 from public.events where id=new.event_id for update;
    if new.quantity is distinct from old.quantity and exists(select 1 from public.event_stock_settings where event_id=new.event_id and auto_quantity) then
      raise exception 'Turn off Auto quantity before manually restocking';
    end if;
  end if;
  return new;
end $$;
revoke all on function private.guard_auto_stock() from public,anon,authenticated;
create trigger guard_auto_stock before update of quantity on public.event_bar_items for each row execute function private.guard_auto_stock();

create function private.track_drink_stock() returns trigger language plpgsql security definer set search_path='' as $$
declare rate numeric; ingredient record; entry record; needs text[]; primary_count integer; other_count integer;
  parts text[]; base_ml numeric; mixer_ml numeric; volume numeric; used numeric; unit_size numeric; primary_line boolean;
begin
  if new.status is not distinct from old.status then return new; end if;
  -- Undo uses the original measurement, even after a rate change or Auto quantity is turned off.
  if old.status='completed' and new.status<>'completed' then
    for entry in select * from private.drink_stock_ledger where request_id=new.id and active order by item_id for update loop
      update public.event_bar_items set quantity=least(999,coalesce(quantity,0)+entry.amount) where id=entry.item_id;
      update private.drink_stock_ledger set active=false where request_id=new.id and item_id=entry.item_id;
    end loop;
    return new;
  end if;
  if new.status<>'completed' then return new; end if;
  -- A re-completion reapplies exactly the original recipe once.
  if exists(select 1 from private.drink_stock_ledger where request_id=new.id) then
    for entry in select * from private.drink_stock_ledger where request_id=new.id and not active order by item_id for update loop
      update public.event_bar_items set quantity=greatest(0,coalesce(quantity,10)-entry.amount) where id=entry.item_id;
      update private.drink_stock_ledger set active=true where request_id=new.id and item_id=entry.item_id;
    end loop;
    return new;
  end if;
  select consumption_rate into rate from public.event_stock_settings where event_id=new.event_id and auto_quantity;
  if not found then return new; end if;
  select c.needs into needs from private.drink2_menu_catalog c where c.kind='cocktail' and lower(c.name)=lower(new.drink_name)
    and lower(c.spirit) is not distinct from lower(new.alcohol) and lower(c.mix) is not distinct from lower(new.mixer) limit 1;
  if needs is null then select array_agg(item_key) into needs from public.event_bar_items b where b.event_id=new.event_id and b.kind<>'cocktail'
    and (lower(b.name)=lower(new.alcohol) or lower(b.name)=lower(new.mixer)); end if;
  needs:=coalesce(needs,'{}'::text[]);
  select count(*) filter(where lower(b.name)=lower(new.alcohol) or (new.alcohol='Everything' and b.kind='alcohol')),
    count(*) filter(where not (lower(b.name)=lower(coalesce(new.alcohol,'')) or (new.alcohol='Everything' and b.kind='alcohol')))
    into primary_count,other_count from public.event_bar_items b where b.event_id=new.event_id and b.item_key=any(needs) and b.kind<>'cocktail' and b.available;
  parts:=string_to_array(coalesce(new.serve_ratio,case when new.alcohol is null then '0:1' when new.mixer is null then '1:0' else '1:4' end),':');
  volume:=coalesce(new.serving_volume_ml,250);
  if new.mixer is null and volume=250 then volume:=case when lower(new.alcohol) in ('beer','cider','hard seltzer') then 330 when lower(new.alcohol) in ('red wine','white wine','rosé','prosecco','champagne') then 150 else 50 end; end if;
  base_ml:=volume*parts[1]::numeric/nullif(parts[1]::numeric+parts[2]::numeric,0);
  mixer_ml:=volume-base_ml;
  for ingredient in select * from public.event_bar_items b where b.event_id=new.event_id and b.available and b.kind<>'cocktail' and (b.item_key=any(needs) or b.item_key='ice') order by b.id for update loop
    if ingredient.item_key='ice' then
      used:=case when new.notes ilike '%Serve: none ice%' then 0 when new.notes ilike '%Serve: extra ice%' then 200 when new.notes ilike '%Serve: light ice%' then 75
        when new.notes ilike '%Serve: regular ice%' or (new.mixer is not null and new.alcohol is not null) then 150 else 0 end;
      used:=used/2000*rate;
    else
      primary_line:=lower(ingredient.name)=lower(coalesce(new.alcohol,'')) or (new.alcohol='Everything' and ingredient.kind='alcohol');
      unit_size:=case when ingredient.item_key in ('beer','cider','hard-seltzer') then 330 when ingredient.item_key in ('red-wine','white-wine','rose-wine','prosecco','champagne') then 750 when ingredient.kind='alcohol' then 700 else 1000 end;
      used:=round((case when primary_line then base_ml/greatest(primary_count,1) else mixer_ml/greatest(other_count,1) end)/unit_size*rate,4);
    end if;
    if used>0 then
      -- Save only what was deducted; undo cannot manufacture stock when a pour drained the last unit.
      used:=least(coalesce(ingredient.quantity,10),used);
      insert into private.drink_stock_ledger values(new.id,ingredient.id,used,true);
      update public.event_bar_items set quantity=greatest(0,coalesce(quantity,10)-used) where id=ingredient.id;
    end if;
  end loop;
  return new;
end $$;
revoke all on function private.track_drink_stock() from public,anon,authenticated;
create trigger track_drink_stock after update of status on public.drink_requests for each row execute function private.track_drink_stock();

create function private.stock_empty_alert() returns trigger language plpgsql security definer set search_path='' as $$
declare person uuid; room_title text;
begin
  if new.quantity=0 and coalesce(old.quantity,10)>0 and new.available then
    select title into room_title from public.events where id=new.event_id and status in ('upcoming','live');
    if room_title is null then return new; end if;
    for person in select user_id from public.event_people where event_id=new.event_id and role in ('host','bartender') and user_id is not null union select owner_id from public.events where id=new.event_id loop
      perform private.enqueue_drink2_push(person,'stock-empty','Order more',new.name||' is empty at '||room_title||'. Time to restock.',
        jsonb_build_object('screen','EventDetails','eventId',new.event_id,'itemId',new.id,'itemName',new.name,'action','restock'),
        'empty:'||new.id||':'||txid_current());
    end loop;
  elsif new.quantity>0 and coalesce(old.quantity,0)=0 then
    update public.activity_notifications set read_at=coalesce(read_at,now()) where kind='stock-empty' and data->>'itemId'=new.id::text and read_at is null;
    update private.drink2_push_jobs set status='skipped',updated_at=now() where kind='stock-empty' and payload->'data'->>'itemId'=new.id::text and status='pending';
  end if;
  return new;
end $$;
revoke all on function private.stock_empty_alert() from public,anon,authenticated;
create trigger stock_empty_alert after update of quantity on public.event_bar_items for each row execute function private.stock_empty_alert();

create table private.drink_safety_alerts(user_id uuid not null references public.profiles(id) on delete cascade,threshold integer not null check(threshold in (7,9)),last_alerted_at timestamptz not null,primary key(user_id,threshold));
alter table private.drink_safety_alerts enable row level security;
revoke all on private.drink_safety_alerts from public,anon,authenticated;
create index drink_requests_safety_count_idx on public.drink_requests(requester_id,completed_at) where status='completed' and alcohol is not null and strength<>'none';
create function private.drink_safety_alert() returns trigger language plpgsql security definer set search_path='' as $$
declare total integer; level integer; claimed integer;
begin
  if new.status<>'completed' or old.status='completed' or new.requester_id is null or new.alcohol is null or new.strength='none' then return new; end if;
  perform pg_advisory_xact_lock(hashtextextended(new.requester_id::text,729));
  select count(*) into total from public.drink_requests where requester_id=new.requester_id and status='completed' and alcohol is not null and strength<>'none' and completed_at>now()-interval '24 hours';
  level:=case when total>=9 then 9 when total>=7 then 7 else null end;
  if level is null then return new; end if;
  insert into private.drink_safety_alerts values(new.requester_id,level,now()) on conflict(user_id,threshold) do update set last_alerted_at=excluded.last_alerted_at
    where private.drink_safety_alerts.last_alerted_at<now()-interval '24 hours' returning threshold into claimed;
  if claimed is not null then
    if level=9 then
      update public.activity_notifications set read_at=coalesce(read_at,now()) where recipient=new.requester_id and kind='pace-warning' and read_at is null;
    end if;
    perform private.enqueue_drink2_push(new.requester_id,case when level=9 then 'safe-ride' else 'pace-warning' end,
      case when level=9 then 'Get home safely. Don’t drive.' else 'Time to slow down' end,
      case when level=9 then total||' alcoholic drinks marked served in 24 hours. Don’t drive. Get an Uber or go with a sober friend.'
        else total||' alcoholic drinks marked served in 24 hours. Take a break, switch to water and check in with a friend.' end,
      jsonb_build_object('screen','Home','eventId',new.event_id,'count',total,'action',case when level=9 then 'ride' else 'pace' end),
      'safety:'||new.requester_id||':'||level||':'||txid_current());
  end if;
  return new;
end $$;
revoke all on function private.drink_safety_alert() from public,anon,authenticated;
create trigger drink_safety_alert after update of status on public.drink_requests for each row execute function private.drink_safety_alert();

create table public.event_drink_drops (
  id uuid primary key default gen_random_uuid(),event_id uuid not null references public.events(id) on delete cascade,
  created_by uuid not null references public.profiles(id),client_key text not null check(length(client_key) between 8 and 120),
  name text not null check(length(btrim(name)) between 1 and 80),description text not null default '' check(length(description)<=180),
  alcohol text,mixer text,strength text not null check(strength in ('none','light','standard','strong')),ice boolean not null default true,
  total_spots integer not null check(total_spots between 1 and 500),claimed_spots integer not null default 0 check(claimed_spots>=0 and claimed_spots<=total_spots),
  created_at timestamptz not null default now(),expires_at timestamptz not null default now()+interval '1 hour',
  unique(created_by,client_key),check(alcohol is not null or mixer is not null),check(alcohol is not null or strength='none')
);
create index event_drink_drops_event_idx on public.event_drink_drops(event_id,created_at desc);
create index event_drink_drops_creator_idx on public.event_drink_drops(created_by);
create table public.drink_drop_claims (
  drop_id uuid not null references public.event_drink_drops(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  request_id uuid not null references public.drink_requests(id) on delete cascade,
  created_at timestamptz not null default now(),primary key(drop_id,user_id),unique(request_id)
);
create index drink_drop_claims_user_idx on public.drink_drop_claims(user_id);
alter table public.event_drink_drops enable row level security;
alter table public.drink_drop_claims enable row level security;
revoke all on public.event_drink_drops,public.drink_drop_claims from anon,authenticated;
grant select on public.event_drink_drops,public.drink_drop_claims to authenticated;
create policy "Members read limited drinks" on public.event_drink_drops for select to authenticated using ((select private.is_event_member(event_id)));
create policy "People read their own claims" on public.drink_drop_claims for select to authenticated using (user_id=(select auth.uid()));

create function private.create_drink_drop(target_event_id uuid,drink_name text,drink_description text,base text,mix text,drink_strength text,with_ice boolean,spots integer,action_key text)
returns uuid language plpgsql security definer set search_path='' as $$
declare saved uuid; person uuid; unrestricted boolean; ingredient text; expected_kind text;
begin
  if auth.uid() is null or not private.can_manage_event(target_event_id) then raise exception 'Only the bar team can create a limited drink'; end if;
  select guests_can_order_anything into unrestricted from public.events where id=target_event_id and status in ('upcoming','live') for update;
  if not found then raise exception 'This event has ended'; end if;
  select id into saved from public.event_drink_drops where created_by=auth.uid() and client_key=action_key and event_id=target_event_id;
  if saved is not null then return saved; end if;
  if (select count(*) from public.event_drink_drops where event_id=target_event_id and expires_at>now() and claimed_spots<total_spots)>=3 then raise exception 'Finish the active limited drinks first (maximum three)'; end if;
  base:=nullif(btrim(base),''); mix:=nullif(btrim(mix),'');
  for ingredient,expected_kind in select base,'alcohol' union all select mix,'mixer' loop
    if ingredient is null then continue; end if;
    if exists(select 1 from public.event_bar_items where event_id=target_event_id and lower(name)=lower(ingredient) and guest_disabled) then raise exception 'This ingredient is off the menu'; end if;
    if not exists(select 1 from public.event_bar_items where event_id=target_event_id and lower(name)=lower(ingredient) and kind in (expected_kind,case when expected_kind='mixer' then 'water' else expected_kind end) and available and (quantity is null or quantity>0))
      and not (unrestricted and exists(select 1 from private.drink2_menu_catalog where lower(name)=lower(ingredient) and kind in (expected_kind,case when expected_kind='mixer' then 'water' else expected_kind end))) then raise exception 'Choose stocked ingredients'; end if;
  end loop;
  insert into public.event_drink_drops(event_id,created_by,client_key,name,description,alcohol,mixer,strength,ice,total_spots)
    values(target_event_id,auth.uid(),action_key,btrim(drink_name),coalesce(btrim(drink_description),''),base,mix,case when base is null then 'none' else drink_strength end,with_ice,spots) returning id into saved;
  for person in select user_id from public.event_people where event_id=target_event_id and user_id is not null union select owner_id from public.events where id=target_event_id loop
    perform private.enqueue_drink2_push(person,'limited-drink',btrim(drink_name)||' just dropped',spots||' spots. One per person. Claim yours before they’re gone.',
      jsonb_build_object('screen','EventDetails','eventId',target_event_id,'dropId',saved,'action','claim'),'drop:'||saved);
  end loop;
  return saved;
end $$;
create function public.create_drink_drop(target_event_id uuid,drink_name text,drink_description text,base text,mix text,drink_strength text,with_ice boolean,spots integer,action_key text)
returns uuid language sql security invoker set search_path='' as $$ select private.create_drink_drop(target_event_id,drink_name,drink_description,base,mix,drink_strength,with_ice,spots,action_key) $$;
revoke all on function private.create_drink_drop(uuid,text,text,text,text,text,boolean,integer,text),public.create_drink_drop(uuid,text,text,text,text,text,boolean,integer,text) from public,anon;
grant execute on function private.create_drink_drop(uuid,text,text,text,text,text,boolean,integer,text),public.create_drink_drop(uuid,text,text,text,text,text,boolean,integer,text) to authenticated;

create function private.claim_drink_drop(target_drop_id uuid) returns uuid language plpgsql security definer set search_path='' as $$
declare drop_row public.event_drink_drops%rowtype; event_key uuid; ticket uuid; created record;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  select event_id into event_key from public.event_drink_drops where id=target_drop_id;
  if event_key is null or not private.is_event_member(event_key) then raise exception 'Join this event to claim'; end if;
  perform 1 from public.events where id=event_key for update;
  select request_id into ticket from public.drink_drop_claims where drop_id=target_drop_id and user_id=auth.uid();
  if ticket is not null then return ticket; end if;
  if not exists(select 1 from public.events where id=event_key and status in ('upcoming','live')) then raise exception 'This event has ended'; end if;
  select * into drop_row from public.event_drink_drops where id=target_drop_id for update;
  if drop_row.expires_at<=now() then raise exception 'This limited drink has ended'; end if;
  if drop_row.claimed_spots>=drop_row.total_spots then raise exception 'All spots have been claimed'; end if;
  select * into created from private.create_drink_request_options(event_key,null,drop_row.name,coalesce(drop_row.alcohol,''),coalesce(drop_row.mixer,''),drop_row.strength,
    'Serve: '||case when drop_row.ice then 'regular' else 'none' end||' ice | auto glass | '||case when drop_row.alcohol is null then '0:1' when drop_row.mixer is null then '1:0' else '1:4' end,
    '',false,'drop:'||drop_row.id||':'||auth.uid(),'delivery',null,250);
  ticket:=created.request_id;
  insert into public.drink_drop_claims(drop_id,user_id,request_id) values(target_drop_id,auth.uid(),ticket);
  update public.event_drink_drops set claimed_spots=claimed_spots+1 where id=target_drop_id;
  update public.activity_notifications set read_at=coalesce(read_at,now()) where recipient=auth.uid() and kind='limited-drink' and data->>'dropId'=target_drop_id::text and read_at is null;
  return ticket;
end $$;
create function public.claim_drink_drop(target_drop_id uuid) returns uuid language sql security invoker set search_path='' as $$ select private.claim_drink_drop(target_drop_id) $$;
revoke all on function private.claim_drink_drop(uuid),public.claim_drink_drop(uuid) from public,anon;
grant execute on function private.claim_drink_drop(uuid),public.claim_drink_drop(uuid) to authenticated;

-- Existing preferences are preserved. Nudges now use the preference that already existed.
create or replace function private.drink2_notification_allowed(person uuid,kind text)
returns boolean language sql stable security definer set search_path='' as $$
  select coalesce((select p.push_enabled and case kind
    when 'new-order' then p.new_orders when 'drink-ready' then p.drink_ready
    when 'event-invite' then p.bartender_invites when 'bartender-invite' then p.bartender_invites
    when 'event-ended' then p.event_ended when 'nudge' then p.order_nudges
    when 'event-access' then p.important_activity when 'event-update' then p.important_activity when 'order-cancelled' then p.important_activity
    when 'stock-empty' then p.important_activity when 'limited-drink' then p.important_activity when 'pace-warning' then p.important_activity when 'safe-ride' then p.important_activity else false end
    from public.notification_preferences p where p.user_id=person),kind in ('new-order','drink-ready','event-invite','bartender-invite','event-ended','nudge','event-access','event-update','order-cancelled','stock-empty','limited-drink','pace-warning','safe-ride'))
$$;
alter publication supabase_realtime add table public.event_stock_settings,public.event_drink_drops;
notify pgrst,'reload schema';
-- A focused feed filters stale notices before limiting, so old stock alerts cannot bury a drop.
create function public.get_service_notices() returns setof public.activity_notifications
language sql stable security invoker set search_path='' as $$
  select a.* from public.activity_notifications a where a.recipient=(select auth.uid()) and a.read_at is null and (
    (a.kind in ('pace-warning','safe-ride') and a.created_at>now()-interval '24 hours')
    or (a.kind='stock-empty' and exists(select 1 from public.event_bar_items b join public.events e on e.id=b.event_id
      where b.id=(a.data->>'itemId')::uuid and b.quantity=0 and b.available and e.status in ('live','upcoming') and private.can_manage_event(e.id)))
    or (a.kind='limited-drink' and exists(select 1 from public.event_drink_drops d join public.events e on e.id=d.event_id
      where d.id=(a.data->>'dropId')::uuid and d.claimed_spots<d.total_spots and d.expires_at>now() and e.status in ('live','upcoming')
      and private.is_event_member(e.id) and not exists(select 1 from public.drink_drop_claims c where c.drop_id=d.id and c.user_id=(select auth.uid()))))
  ) order by case a.kind when 'safe-ride' then 0 when 'pace-warning' then 1 when 'limited-drink' then 2 else 3 end,a.created_at desc limit 12
$$;
revoke all on function public.get_service_notices() from public,anon;
grant execute on function public.get_service_notices() to authenticated;
CREATE OR REPLACE FUNCTION private.create_drink_request_options(target_event_id uuid, target_preset_id uuid, requested_name text, requested_alcohol text, requested_mixer text, requested_strength text, requested_notes text, requested_for text, requested_unassigned boolean, client_order_key text, requested_fulfilment text, requested_ratio text, requested_volume_ml integer)
 RETURNS TABLE(request_id uuid, assigned_bartender_id uuid, assigned_bartender_name text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
declare actor uuid:=auth.uid(); prior public.drink_requests%rowtype; created record;
begin
  if actor is null then raise exception 'Authentication required'; end if;
  if requested_fulfilment is not null and requested_fulfilment not in ('pickup','delivery') then raise exception 'Choose pick up or delivery'; end if;
  if requested_volume_ml is null or requested_volume_ml not between 50 and 2000 then raise exception 'Choose a valid serving volume'; end if;
  perform 1 from public.events where id=target_event_id for update;
  if not private.is_event_member(target_event_id) then raise exception 'Join this event to order a drink'; end if;
  if client_order_key is not null then
    select * into prior from public.drink_requests where order_actor_id=actor and drink_requests.client_order_key=create_drink_request_options.client_order_key;
    if prior.id is not null then
      if prior.event_id<>target_event_id then raise exception 'This order key belongs to another event'; end if;
      -- Retry returns the original committed order; it never silently changes its pickup/recipe mode.
      return query select prior.id,prior.assigned_bartender_id,coalesce((select display_name from public.profiles where id=prior.assigned_bartender_id),'Event bar'); return;
    end if;
  end if;
  select * into created from private.create_drink_request_idempotent(target_event_id,target_preset_id,requested_name,
    requested_alcohol,requested_mixer,requested_strength,requested_notes,requested_for,requested_unassigned,client_order_key);
  update public.drink_requests set fulfilment_mode=coalesce(requested_fulfilment,'delivery'),serve_ratio=coalesce(requested_ratio,serve_ratio),serving_volume_ml=requested_volume_ml where id=created.request_id;
  return query select created.request_id,created.assigned_bartender_id,created.assigned_bartender_name;
end $function$
;

CREATE OR REPLACE FUNCTION private.dispatch_drink2_push()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare j record; r record; response jsonb; item jsonb; request_id bigint; batch jsonb; ids uuid[]; receipt_ids jsonb; pos integer;
begin
  if not pg_try_advisory_xact_lock(71240852) then return; end if;
  for j in select * from private.drink2_push_jobs where status in ('sending','checking') order by updated_at limit 500 for update skip locked loop
    select * into r from net._http_response where id=j.http_request_id;
    if r.id is null then
      if j.updated_at<now()-interval '2 minutes' then
        update private.drink2_push_jobs set status=case when j.status='checking' then 'accepted' when attempts<3 then 'pending' else 'failed' end,last_error='Transport response timed out',available_at=now()+interval '30 seconds',updated_at=now() where id=j.id;
      end if;
      continue;
    end if;
    begin response:=r.content::jsonb; exception when others then response:='{}'::jsonb; end;
    if coalesce(r.status_code,0)<>200 then
      update private.drink2_push_jobs set status=case when attempts>=3 or (r.status_code between 400 and 499 and r.status_code<>429) then 'failed' when j.status='checking' then 'accepted' else 'pending' end,last_error=coalesce(r.error_msg,'Push HTTP '||r.status_code),available_at=now()+interval '30 seconds',updated_at=now() where id=j.id;
      continue;
    end if;
    item:=case when j.status='checking' then response->'data'->j.receipt_id when jsonb_typeof(response->'data')='array' then response->'data'->j.ticket_index else response->'data' end;
    if item->>'status'='ok' and (j.status='checking' or item->>'id' is not null) then
      update private.drink2_push_jobs set status=case when j.status='checking' then 'delivered' else 'accepted' end,receipt_id=coalesce(item->>'id',j.receipt_id),available_at=now()+interval '1 minute',updated_at=now(),last_error=null where id=j.id;
    elsif item->>'status'='error' then
      if item->'details'->>'error'='DeviceNotRegistered' then delete from public.device_push_tokens where expo_push_token=j.token and user_id=j.recipient; end if;
      update private.drink2_push_jobs set status=case when item->'details'->>'error'='MessageRateExceeded' and attempts<3 then 'pending' else 'failed' end,last_error=left(item::text,1000),available_at=now()+interval '30 seconds',updated_at=now() where id=j.id;
    else
      update private.drink2_push_jobs set status=case when j.status='checking' and j.created_at>now()-interval '1 day' then 'accepted' else 'failed' end,last_error='Push receipt not yet available',available_at=now()+interval '5 minutes',updated_at=now() where id=j.id;
    end if;
  end loop;

  -- Batch receipt checks too. Every job retains its own receipt identity.
  receipt_ids:='[]'::jsonb; ids:='{}'::uuid[];
  for j in select * from private.drink2_push_jobs where status='accepted' and available_at<=now() order by created_at limit 100 for update skip locked loop
    if j.created_at<now()-interval '1 day' then update private.drink2_push_jobs set status='failed',last_error='Receipt expired' where id=j.id; continue; end if;
    receipt_ids:=receipt_ids||jsonb_build_array(j.receipt_id); ids:=array_append(ids,j.id);
  end loop;
  if cardinality(ids)>0 then
    request_id:=net.http_post(url:='https://exp.host/--/api/v2/push/getReceipts',headers:='{"Content-Type":"application/json","Accept":"application/json"}'::jsonb,body:=jsonb_build_object('ids',receipt_ids),timeout_milliseconds:=10000);
    update private.drink2_push_jobs set status='checking',http_request_id=request_id,updated_at=now() where id=any(ids);
  end if;

  batch:='[]'::jsonb; ids:='{}'::uuid[]; pos:=0;
  for j in select jobs.*,coalesce(p.notification_sound,true) as audible from private.drink2_push_jobs jobs left join public.notification_preferences p on p.user_id=jobs.recipient
    where jobs.status='pending' and jobs.available_at<=now() order by jobs.created_at limit 100 for update of jobs skip locked loop
    if j.created_at<now()-interval '1 hour' or not private.drink2_notification_allowed(j.recipient,j.kind)
      or not exists(select 1 from public.device_push_tokens where expo_push_token=j.token and user_id=j.recipient) then
      update private.drink2_push_jobs set status='skipped',updated_at=now() where id=j.id; continue;
    end if;
    -- Cancel a queued ready alert if the delivery was undone before transport.
    if j.kind='drink-ready' and not exists(select 1 from public.drink_requests where id=(j.payload->'data'->>'requestId')::uuid and status='completed' and picked_up_at is null) then
      update private.drink2_push_jobs set status='skipped',updated_at=now() where id=j.id; continue;
    end if;
    -- Re-check access after enqueueing: roles and membership can change while offline.
    if j.kind in ('new-order','drink-ready','event-ended','event-update','order-cancelled') and j.payload->'data'->>'eventId' is not null and (
      not exists(select 1 from public.events e where e.id=(j.payload->'data'->>'eventId')::uuid and (
        e.owner_id=j.recipient or exists(select 1 from public.event_people p where p.event_id=e.id and p.user_id=j.recipient)))
      or (j.kind='new-order' and not exists(select 1 from public.event_people p
        join public.events e on e.id=p.event_id where p.event_id=(j.payload->'data'->>'eventId')::uuid
        and p.user_id=j.recipient and p.role in ('host','bartender') and e.status in ('upcoming','live')))
      or (j.kind='new-order' and j.payload->'data'->>'requestId' is not null and not exists(
        select 1 from public.drink_requests where id=(j.payload->'data'->>'requestId')::uuid and status='assigned'))) then
      update private.drink2_push_jobs set status='skipped',updated_at=now() where id=j.id; continue;
    end if;
    -- Do not deliver stale invitations after an event ends or the request is answered.
    if j.kind in ('event-invite','bartender-invite') and (
      not exists(select 1 from public.events where id=(j.payload->'data'->>'eventId')::uuid and status in ('upcoming','live'))
      or (j.payload->'data'->>'inviteRequestId' is not null and not exists(
        select 1 from public.bartender_requests where id=(j.payload->'data'->>'inviteRequestId')::uuid and invitee_id=j.recipient and status='pending'))
      or (j.payload->'data'->>'screen'='EventDetails' and not exists(
        select 1 from public.event_people where event_id=(j.payload->'data'->>'eventId')::uuid and user_id=j.recipient))) then
      update private.drink2_push_jobs set status='skipped',updated_at=now() where id=j.id; continue;
    end if;
    -- Discard alerts that lost their audience or became stale while a phone was offline.
    if j.kind in ('nudge','stock-empty','limited-drink') and (
      not exists(select 1 from public.events e where e.id=(j.payload->'data'->>'eventId')::uuid and e.status in ('upcoming','live')
        and (e.owner_id=j.recipient or exists(select 1 from public.event_people p where p.event_id=e.id and p.user_id=j.recipient)))
      or (j.kind in ('nudge','stock-empty') and not exists(select 1 from public.event_people p where p.event_id=(j.payload->'data'->>'eventId')::uuid and p.user_id=j.recipient and p.role in ('host','bartender')))
      or (j.kind='nudge' and not exists(select 1 from public.drink_requests d where d.id=(j.payload->'data'->>'requestId')::uuid and d.status='assigned' and (d.assigned_bartender_id is null or d.assigned_bartender_id=j.recipient)))
      or (j.kind='stock-empty' and not exists(select 1 from public.event_bar_items b where b.id=(j.payload->'data'->>'itemId')::uuid and b.quantity=0 and b.available))
      or (j.kind='limited-drink' and not exists(select 1 from public.event_drink_drops d where d.id=(j.payload->'data'->>'dropId')::uuid and d.claimed_spots<d.total_spots and d.expires_at>now() and not exists(select 1 from public.drink_drop_claims c where c.drop_id=d.id and c.user_id=j.recipient)))
    ) then
      update private.drink2_push_jobs set status='skipped',updated_at=now() where id=j.id; continue;
    end if;
    batch:=batch||jsonb_build_array(j.payload||jsonb_build_object('to',j.token,'sound',case when j.audible then 'bell.wav' else null end,'channelId',case when j.audible then 'drink-bell-v1' else 'drink-silent-v1' end,'priority','high','ttl',3600,'data',j.payload->'data'||jsonb_build_object('notificationId',j.id)));
    ids:=array_append(ids,j.id);
    update private.drink2_push_jobs set ticket_index=pos where id=j.id;
    pos:=pos+1;
  end loop;
  if cardinality(ids)>0 then
    request_id:=net.http_post(url:='https://exp.host/--/api/v2/push/send',headers:='{"Content-Type":"application/json","Accept":"application/json"}'::jsonb,body:=batch,timeout_milliseconds:=10000);
    update private.drink2_push_jobs set status='sending',attempts=attempts+1,http_request_id=request_id,updated_at=now() where id=any(ids);
  end if;
  delete from private.drink2_push_jobs where created_at<now()-interval '7 days';
end $function$
;

