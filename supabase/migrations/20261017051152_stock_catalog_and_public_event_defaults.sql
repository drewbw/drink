-- Full-menu choices must have real inventory rows before stock is displayed or deducted.
alter table public.events alter column visibility set default 'public';
alter table public.notification_preferences alter column private_events set default false;

update private.drink2_menu_catalog set name='V Green' where kind='mixer' and item_key='v-energy';
insert into private.drink2_menu_catalog(kind,item_key,name,needs,spirit,mix)
values('mixer','v-blue','V Blue',array['v-blue'],null,null)
on conflict(kind,item_key) do update set name=excluded.name;
update public.event_bar_items set name='V Green' where kind='mixer' and item_key='v-energy' and name='V';

create or replace function private.prepare_event_stock(target_event_id uuid)
returns void language plpgsql security definer set search_path='' as $$
declare unlimited boolean; automatic boolean;
begin
  if auth.uid() is null or not private.can_manage_event(target_event_id) then raise exception 'Only the bar team can prepare stock'; end if;
  select guests_can_order_anything into unlimited from public.events where id=target_event_id and status in ('upcoming','live') for update;
  if not found or not unlimited then return; end if;
  select coalesce(s.auto_quantity,false) into automatic from public.event_stock_settings s where event_id=target_event_id;
  insert into public.event_bar_items(event_id,kind,item_key,name,available,quantity,created_by)
    select target_event_id,c.kind,c.item_key,c.name,true,case when automatic then 10 else null end,auth.uid()
    from private.drink2_menu_catalog c where c.kind<>'cocktail'
    on conflict(event_id,kind,item_key) do nothing;
  update public.event_bar_items b set available=true
    where b.event_id=target_event_id and not b.available and not b.guest_disabled and b.kind<>'cocktail'
      and exists(select 1 from private.drink2_menu_catalog c where c.kind=b.kind and c.item_key=b.item_key);
end $$;
create or replace function public.prepare_event_stock(target_event_id uuid)
returns void language sql security invoker set search_path='' as $$ select private.prepare_event_stock(target_event_id) $$;
revoke all on function private.prepare_event_stock(uuid),public.prepare_event_stock(uuid) from public,anon;
grant execute on function private.prepare_event_stock(uuid),public.prepare_event_stock(uuid) to authenticated;

create or replace function private.set_stock_automation(target_event_id uuid,enabled boolean,rate numeric)
returns void language plpgsql security definer set search_path='' as $$
begin
  if auth.uid() is null or not private.can_manage_event(target_event_id) then raise exception 'Only the bar team can change stock tracking'; end if;
  if rate is null or rate not between .25 and 3 or enabled is null then raise exception 'Choose a valid usage rate'; end if;
  perform 1 from public.events where id=target_event_id and status in ('upcoming','live') for update;
  if not found then raise exception 'This event has ended'; end if;
  if enabled then perform private.prepare_event_stock(target_event_id); end if;
  if enabled and not exists(select 1 from public.event_stock_settings where event_id=target_event_id and auto_quantity) then
    update public.event_bar_items set quantity=10 where event_id=target_event_id and available and quantity is null and kind<>'cocktail';
  end if;
  insert into public.event_stock_settings values(target_event_id,enabled,rate,now())
    on conflict(event_id) do update set auto_quantity=excluded.auto_quantity,consumption_rate=excluded.consumption_rate,updated_at=now();
end $$;

CREATE OR REPLACE FUNCTION private.create_drink_request_options(target_event_id uuid, target_preset_id uuid, requested_name text, requested_alcohol text, requested_mixer text, requested_strength text, requested_notes text, requested_for text, requested_unassigned boolean, client_order_key text, requested_fulfilment text, requested_ratio text, requested_volume_ml integer)
 RETURNS TABLE(request_id uuid, assigned_bartender_id uuid, assigned_bartender_name text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
declare actor uuid:=auth.uid(); prior public.drink_requests%rowtype; created record;
begin
  if lower(btrim(requested_mixer))='v' then requested_mixer:='V Green'; end if;
  if actor is null then raise exception 'Authentication required'; end if;
  if requested_fulfilment is not null and requested_fulfilment not in ('pickup','delivery') then raise exception 'Choose pick up or delivery'; end if;
  if requested_ratio is not null then
    if requested_ratio !~ '^[0-9]{1,3}(\.[0-9]{1,4})?:[0-9]{1,3}(\.[0-9]{1,4})?$' then raise exception 'Choose a valid serving ratio'; end if;
    if split_part(requested_ratio,':',1)::numeric+split_part(requested_ratio,':',2)::numeric=0 then raise exception 'Choose a valid serving ratio'; end if;
  end if;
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

CREATE OR REPLACE FUNCTION private.track_drink_stock()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare rate numeric; ingredient record; entry record; needs text[]; primary_count integer; other_count integer;
  parts text[]; base_ml numeric; mixer_ml numeric; volume numeric; used numeric; unit_size numeric; primary_line boolean;
begin
  if new.status is not distinct from old.status then return new; end if;
  -- Undo uses the original measurement, even after a rate change or Auto quantity is turned off.
  if old.status='completed' and new.status<>'completed' then
    for entry in select * from private.drink_stock_ledger where request_id=new.id and active order by item_id for update loop
      update public.event_bar_items set quantity=least(999,coalesce(quantity,0)+entry.applied_amount) where id=entry.item_id;
      update private.drink_stock_ledger set active=false where request_id=new.id and item_id=entry.item_id;
    end loop;
    return new;
  end if;
  if new.status<>'completed' then return new; end if;
  -- A re-completion reapplies exactly the original recipe once.
  if exists(select 1 from private.drink_stock_ledger where request_id=new.id) then
    for entry in select * from private.drink_stock_ledger where request_id=new.id and not active order by item_id for update loop
      select least(coalesce(quantity,10),entry.amount) into used from public.event_bar_items where id=entry.item_id for update;
      update public.event_bar_items set quantity=greatest(0,coalesce(quantity,10)-used) where id=entry.item_id;
      update private.drink_stock_ledger set applied_amount=used,active=true where request_id=new.id and item_id=entry.item_id;
    end loop;
    return new;
  end if;
  select consumption_rate into rate from public.event_stock_settings where event_id=new.event_id and auto_quantity;
  if not found then return new; end if;
  perform private.prepare_event_stock(new.event_id);
  select c.needs into needs from private.drink2_menu_catalog c where c.kind='cocktail' and lower(c.name)=lower(new.drink_name)
    and lower(c.spirit) is not distinct from lower(new.alcohol) and lower(c.mix) is not distinct from lower(new.mixer) limit 1;
  if needs is null then select array_agg(item_key) into needs from public.event_bar_items b where b.event_id=new.event_id and b.kind<>'cocktail'
    and (lower(b.name)=lower(new.alcohol) or lower(b.name)=lower(case when lower(new.mixer)='v' then 'V Green' else new.mixer end)); end if;
  needs:=coalesce(needs,'{}'::text[]);
  select count(*) filter(where lower(b.name)=lower(new.alcohol) or (new.alcohol='Everything' and b.kind='alcohol')),
    count(*) filter(where not (lower(b.name)=lower(coalesce(new.alcohol,'')) or (new.alcohol='Everything' and b.kind='alcohol')))
    into primary_count,other_count from public.event_bar_items b where b.event_id=new.event_id and b.item_key=any(needs) and b.kind<>'cocktail' and b.available;
  parts:=string_to_array(coalesce(case when new.serve_ratio ~ '^[0-9]{1,3}(\.[0-9]{1,4})?:[0-9]{1,3}(\.[0-9]{1,4})?$' then new.serve_ratio end,case when new.alcohol is null then '0:1' when new.mixer is null then '1:0' else '1:4' end),':');
  if parts[1]::numeric+parts[2]::numeric=0 then parts:=case when new.alcohol is null then array['0','1'] when new.mixer is null then array['1','0'] else array['1','4'] end; end if;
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
      insert into private.drink_stock_ledger(request_id,item_id,amount,active,applied_amount) values(new.id,ingredient.id,used,true,used);
      update public.event_bar_items set quantity=greatest(0,coalesce(quantity,10)-used) where id=ingredient.id;
    end if;
  end loop;
  return new;
end $function$
;

CREATE OR REPLACE FUNCTION public.create_event_atomic(input_title text, input_event_type text, input_starts_at timestamp with time zone, input_visibility text, input_own_role text, input_people jsonb DEFAULT '[]'::jsonb, input_time_zone text DEFAULT 'Pacific/Auckland'::text)
 RETURNS events
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  creator_id uuid := (select auth.uid());
  created_event public.events;
  host_name text;
  person jsonb;
begin
  if creator_id is null then
    raise exception 'Authentication required';
  end if;
  if input_people is null or jsonb_typeof(input_people) <> 'array' then
    raise exception 'People must be an array';
  end if;
  if jsonb_array_length(input_people) > 200 then
    raise exception 'An event can start with at most 200 people';
  end if;

  insert into public.events (owner_id, title, event_type, starts_at, status, visibility, time_zone)
  values (
    creator_id,
    coalesce(nullif(btrim(input_title), ''), 'Untitled event'),
    coalesce(input_event_type, 'other'),
    coalesce(input_starts_at, now()),
    'upcoming',
    coalesce(input_visibility, 'public'),
    coalesce(nullif(btrim(input_time_zone), ''), 'Pacific/Auckland')
  ) returning * into created_event;

  select coalesce(nullif(btrim(display_name), ''), 'Host')
  into host_name
  from public.profiles
  where id = creator_id;

  insert into public.event_people (event_id, user_id, name, role, added_by)
  values (created_event.id, creator_id, coalesce(host_name, 'Host'),
    coalesce(input_own_role, 'host'), creator_id);

  for person in select value from jsonb_array_elements(input_people) loop
    if jsonb_typeof(person) <> 'object' then
      raise exception 'Each person must be an object';
    end if;
    insert into public.event_people (event_id, user_id, name, role, added_by)
    values (
      created_event.id,
      nullif(person->>'user_id', '')::uuid,
      btrim(person->>'name'),
      person->>'role',
      creator_id
    );
  end loop;

  return created_event;
end;
$function$
;

CREATE OR REPLACE FUNCTION private.create_drink_drop(target_event_id uuid, drink_name text, drink_description text, base text, mix text, drink_strength text, with_ice boolean, spots integer, action_key text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare saved uuid; person uuid; unrestricted boolean; ingredient text; expected_kind text;
begin
  if lower(btrim(mix))='v' then mix:='V Green'; end if;
  if auth.uid() is null or not private.can_manage_event(target_event_id) then raise exception 'Only the bar team can create a limited drink'; end if;
  select guests_can_order_anything into unrestricted from public.events where id=target_event_id and status in ('upcoming','live') for update;
  if not found then raise exception 'This event has ended'; end if;
  select id into saved from public.event_drink_drops where created_by=auth.uid() and client_key=action_key and event_id=target_event_id;
  if saved is not null then return saved; end if;
  if (select count(*) from public.event_drink_drops where event_id=target_event_id and expires_at>now() and claimed_spots<total_spots)>=3 then raise exception 'Finish the active limited drinks first (maximum three)'; end if;
  base:=nullif(btrim(base),''); mix:=nullif(btrim(mix),'');
  if lower(base)='beer' then
    if mix is not null then raise exception 'Beer is served on its own'; end if;
    with_ice:=false;
  end if;
  if lower(mix)='ice' then raise exception 'Choose a mixer, not ice'; end if;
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
end $function$
;
