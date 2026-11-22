-- Guests (and the bar team's New Order sheet) can pick up to two mixers: "Vodka, soda & lime".
-- `mixer` keeps the first one, so old app builds still read and send a normal single-mixer order;
-- the optional second one lives in `mixer_2` and is validated, costed and taken off stock like the first.
begin;

alter table public.drink_requests add column if not exists mixer_2 text;
alter table public.drink_requests drop constraint if exists drink_requests_mixer_2_check;
alter table public.drink_requests add constraint drink_requests_mixer_2_check check (mixer_2 is null or (mixer is not null
  and char_length(btrim(mixer_2)) between 1 and 60 and lower(btrim(mixer_2))<>lower(btrim(mixer))));
alter table public.drink_presets add column if not exists mixer_2 text;
alter table public.drink_presets drop constraint if exists drink_presets_mixer_2_check;
alter table public.drink_presets add constraint drink_presets_mixer_2_check check (mixer_2 is null or (mixer is not null
  and char_length(btrim(mixer_2)) between 1 and 60 and lower(btrim(mixer_2))<>lower(btrim(mixer))));

-- Each order function gains a trailing, optional requested_mixer_2. The old signatures are dropped so
-- positional callers (drink drops, rounds) never hit an ambiguous overload.
drop function if exists public.create_drink_request(uuid,uuid,text,text,text,text,text,text,boolean,text,text,text,integer);
drop function if exists public.request_bartender_round_drink(uuid,uuid,uuid,text,text,text,text,text,text,boolean,text,text,text,integer);
drop function if exists private.request_bartender_round_drink(uuid,uuid,uuid,text,text,text,text,text,text,boolean,text,text,text,integer);
drop function if exists private.create_drink_request_options(uuid,uuid,text,text,text,text,text,text,boolean,text,text,text,integer);
drop function if exists private.create_drink_request_idempotent(uuid,uuid,text,text,text,text,text,text,boolean,text);
drop function if exists private.create_drink_request(uuid,uuid,text,text,text,text,text,text,boolean);
drop function if exists public.get_uncollected_pickups(uuid);
drop function if exists public.get_event_drink_requests(uuid);
drop function if exists private.get_event_drink_requests(uuid);
drop function if exists public.get_recent_drink_orders(uuid,integer);
drop function if exists private.get_recent_drink_orders(uuid,integer);

CREATE OR REPLACE FUNCTION private.create_drink_request(target_event_id uuid, target_preset_id uuid, requested_name text, requested_alcohol text, requested_mixer text, requested_strength text, requested_notes text, requested_for text DEFAULT ''::text, requested_unassigned boolean DEFAULT false, requested_mixer_2 text DEFAULT NULL::text)
 RETURNS TABLE(request_id uuid, assigned_bartender_id uuid, assigned_bartender_name text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  current_user_id uuid := (select auth.uid());
  matched_profile_id uuid;
  separate_person_id uuid;
  saved_request_id uuid;
  typed_name text := nullif(btrim(requested_for), '');
  typed_handle text := regexp_replace(lower(coalesce(nullif(btrim(requested_for), ''), '')), '^@', '');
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
  if requested_unassigned and typed_name is null then
    raise exception 'Add the person''s name or handle';
  end if;

  if requested_unassigned then
    select profiles.id into matched_profile_id
    from public.event_people as people
    join public.profiles as profiles on profiles.id = people.user_id
    where people.event_id = target_event_id
      and (lower(profiles.handle) = typed_handle or (lower(btrim(profiles.display_name))=lower(typed_name)
        and (select count(*) from public.event_people ep join public.profiles pp on pp.id=ep.user_id where ep.event_id=target_event_id and lower(btrim(pp.display_name))=lower(typed_name))=1))
    limit 1;

    if matched_profile_id is null then
      insert into public.event_walk_up_people (event_id, name, created_by)
      values (target_event_id, typed_name, current_user_id)
      on conflict (event_id, lower(btrim(name)))
      do update set name = excluded.name
      returning id into separate_person_id;
    end if;
  end if;

  insert into public.drink_requests (
    event_id, requester_id, assigned_bartender_id, preset_id,
    drink_name, alcohol, mixer, mixer_2, strength, notes,
    walk_up, logged_by, for_name, walk_up_person_id
  ) values (
    target_event_id,
    case
      when not requested_unassigned then current_user_id
      when matched_profile_id is not null then matched_profile_id
      else null
    end,
    null,
    target_preset_id,
    trim(requested_name), nullif(trim(requested_alcohol), ''), nullif(trim(requested_mixer), ''), nullif(trim(requested_mixer_2), ''),
    requested_strength, nullif(trim(requested_notes), ''),
    requested_unassigned,
    case when requested_unassigned then current_user_id end,
    case when requested_unassigned and matched_profile_id is null then typed_name end,
    separate_person_id
  ) returning id into saved_request_id;

  update public.events set status = 'live' where id = target_event_id and status = 'upcoming';
  return query select saved_request_id, null::uuid, 'Event bar'::text;
end;
$function$;

CREATE OR REPLACE FUNCTION private.create_drink_request_idempotent(target_event_id uuid, target_preset_id uuid, requested_name text, requested_alcohol text, requested_mixer text, requested_strength text, requested_notes text, requested_for text, requested_unassigned boolean, client_order_key text, requested_mixer_2 text DEFAULT NULL::text)
 RETURNS TABLE(request_id uuid, assigned_bartender_id uuid, assigned_bartender_name text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
declare actor uuid:=auth.uid(); prior public.drink_requests%rowtype; created record;
begin
  if actor is null then raise exception 'Authentication required'; end if;
  perform 1 from public.events where id=target_event_id for update;
  if not private.is_event_member(target_event_id) then raise exception 'Join this event to order a drink'; end if;
  if client_order_key is not null then
    if length(client_order_key)>80 or length(client_order_key)<10 then raise exception 'Invalid order key'; end if;
    select * into prior from public.drink_requests where order_actor_id=actor and drink_requests.client_order_key=create_drink_request_idempotent.client_order_key;
    if prior.id is not null then
      if prior.event_id<>target_event_id then raise exception 'This order key belongs to another event'; end if;
      return query select prior.id,prior.assigned_bartender_id,coalesce((select display_name from public.profiles where id=prior.assigned_bartender_id),'Event bar'); return;
    end if;
  end if;
  select * into created from private.create_drink_request(target_event_id,target_preset_id,requested_name,requested_alcohol,requested_mixer,requested_strength,requested_notes,requested_for,requested_unassigned,requested_mixer_2);
  update public.drink_requests set order_actor_id=actor,client_order_key=create_drink_request_idempotent.client_order_key where id=created.request_id;
  return query select created.request_id,created.assigned_bartender_id,created.assigned_bartender_name;
end $function$;

CREATE OR REPLACE FUNCTION private.create_drink_request_options(target_event_id uuid, target_preset_id uuid, requested_name text, requested_alcohol text, requested_mixer text, requested_strength text, requested_notes text, requested_for text, requested_unassigned boolean, client_order_key text, requested_fulfilment text, requested_ratio text, requested_volume_ml integer, requested_mixer_2 text DEFAULT NULL::text)
 RETURNS TABLE(request_id uuid, assigned_bartender_id uuid, assigned_bartender_name text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
declare actor uuid:=auth.uid(); prior public.drink_requests%rowtype; created record;
begin
  if lower(btrim(requested_mixer))='v' then requested_mixer:='V Green'; end if;
  if lower(btrim(requested_mixer_2))='v' then requested_mixer_2:='V Green'; end if;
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
    requested_alcohol,requested_mixer,requested_strength,requested_notes,requested_for,requested_unassigned,client_order_key,requested_mixer_2);
  update public.drink_requests set fulfilment_mode=coalesce(requested_fulfilment,'delivery'),serve_ratio=coalesce(requested_ratio,serve_ratio),serving_volume_ml=requested_volume_ml where id=created.request_id;
  return query select created.request_id,created.assigned_bartender_id,created.assigned_bartender_name;
end $function$;

CREATE OR REPLACE FUNCTION public.create_drink_request(target_event_id uuid, target_preset_id uuid, requested_name text, requested_alcohol text, requested_mixer text, requested_strength text, requested_notes text, requested_for text DEFAULT ''::text, requested_unassigned boolean DEFAULT false, client_order_key text DEFAULT NULL::text, requested_fulfilment text DEFAULT NULL::text, requested_ratio text DEFAULT NULL::text, requested_volume_ml integer DEFAULT 250, requested_mixer_2 text DEFAULT NULL::text)
 RETURNS TABLE(request_id uuid, assigned_bartender_id uuid, assigned_bartender_name text)
 LANGUAGE sql
 SET search_path TO ''
AS $function$
 select * from private.create_drink_request_options(target_event_id,target_preset_id,requested_name,requested_alcohol,requested_mixer,
 requested_strength,requested_notes,requested_for,requested_unassigned,client_order_key,requested_fulfilment,requested_ratio,requested_volume_ml,requested_mixer_2)
$function$;

CREATE OR REPLACE FUNCTION private.request_bartender_round_drink(target_round_id uuid, target_event_id uuid, target_preset_id uuid, requested_name text, requested_alcohol text, requested_mixer text, requested_strength text, requested_notes text, requested_for text, requested_unassigned boolean, client_order_key text, requested_fulfilment text, requested_ratio text, requested_volume_ml integer, requested_mixer_2 text DEFAULT NULL::text)
 RETURNS TABLE(request_id uuid, assigned_bartender_id uuid, assigned_bartender_name text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  select * into created from private.create_drink_request_options(target_event_id,target_preset_id,requested_name,requested_alcohol,requested_mixer,requested_strength,requested_notes,'',false,client_order_key,requested_fulfilment,requested_ratio,requested_volume_ml,requested_mixer_2);
  insert into public.bartender_round_orders(round_id,user_id,request_id) values(round.id,auth.uid(),created.request_id);
  update public.bartender_rounds set ordered_drinks=ordered_drinks+1 where id=round.id;
  update public.activity_notifications set read_at=now() where recipient=auth.uid() and kind='bartender-round' and data->>'roundId'=round.id::text and read_at is null;
  return query select created.request_id,created.assigned_bartender_id,created.assigned_bartender_name;
end $function$;

CREATE OR REPLACE FUNCTION public.request_bartender_round_drink(target_round_id uuid, target_event_id uuid, target_preset_id uuid, requested_name text, requested_alcohol text, requested_mixer text, requested_strength text, requested_notes text, requested_for text DEFAULT ''::text, requested_unassigned boolean DEFAULT false, client_order_key text DEFAULT NULL::text, requested_fulfilment text DEFAULT NULL::text, requested_ratio text DEFAULT NULL::text, requested_volume_ml integer DEFAULT 250, requested_mixer_2 text DEFAULT NULL::text)
 RETURNS TABLE(request_id uuid, assigned_bartender_id uuid, assigned_bartender_name text)
 LANGUAGE sql
 SET search_path TO ''
AS $function$
  select * from private.request_bartender_round_drink(target_round_id,target_event_id,target_preset_id,requested_name,requested_alcohol,requested_mixer,requested_strength,requested_notes,requested_for,requested_unassigned,client_order_key,requested_fulfilment,requested_ratio,requested_volume_ml,requested_mixer_2)
$function$;

CREATE OR REPLACE FUNCTION private.validate_drink2_order()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare unrestricted boolean; recipe record; ingredient text; ingredient_kind text;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if new.walk_up and not private.can_manage_event(new.event_id) then raise exception 'Only the bar team can log orders for other people'; end if;
  if length(btrim(new.drink_name)) not between 1 and 80 or length(coalesce(new.notes,''))>1000 or length(coalesce(new.for_name,''))>60 then raise exception 'Invalid order details'; end if;
  -- A second mixer is optional, needs a first one, and must be a different one. Two is the most a drink takes.
  new.mixer_2 := nullif(btrim(new.mixer_2),'');
  if new.mixer_2 is not null then
    if nullif(btrim(new.mixer),'') is null then raise exception 'Choose your first mixer'; end if;
    if lower(new.mixer_2)=lower(btrim(new.mixer)) then raise exception 'Pick two different mixers'; end if;
    if length(new.mixer_2)>60 or new.mixer_2 ~ '[,+]' then raise exception 'Pick up to 2 mixers'; end if;
  end if;
  select guests_can_order_anything into unrestricted from public.events where id=new.event_id;
  select * into recipe from private.drink2_menu_catalog where kind='cocktail' and lower(name)=lower(new.drink_name)
    and ((lower(nullif(btrim(new.alcohol),'')) is not distinct from lower(nullif(btrim(spirit),''))
      and lower(nullif(btrim(new.mixer),'')) is not distinct from lower(nullif(btrim(mix),'')))
      or (new.alcohol is null and new.mixer is null)) and new.mixer_2 is null limit 1;
  if found then
    if exists(select 1 from public.event_bar_items where event_id=new.event_id and kind='cocktail' and item_key=recipe.item_key and case when unrestricted then guest_disabled else not available end) then
      raise exception 'This drink has been taken off the menu';
    end if;
    if not unrestricted and exists(select 1 from unnest(recipe.needs) need where not exists(
      select 1 from public.event_bar_items where event_id=new.event_id and item_key=need and available and (quantity is null or quantity>0))) then
      raise exception 'This drink is no longer stocked';
    end if;
    new.alcohol := recipe.spirit;
    new.mixer := recipe.mix;
    return new;
  end if;
  if exists(select 1 from public.event_bar_items where event_id=new.event_id and kind='cocktail' and custom and lower(name)=lower(new.drink_name) and available and (not unrestricted or not guest_disabled)) and new.mixer_2 is null then return new; end if;
  -- Coffee is made to order from the coffee shelf. It must be a real coffee from the menu, and its
  -- base (beans, chocolate, chai or matcha) must be on the bar and switched on.
  if new.alcohol is null and new.mixer is null and coalesce(new.notes,'') ~ '(^|\n)Coffee: ' then
    declare base text[] := case
      when new.drink_name ~* 'hot chocolate' then array['chocolate']
      when new.drink_name ~* 'chai latte' then array['chai']
      when new.drink_name ~* 'matcha latte' then array['matcha']
      when new.drink_name ~* '(flat white|latte|cappuccino|long black|americano|espresso|macchiato|piccolo|cortado|mocha)' then array['espresso-beans','decaf-beans']
      else null end;
    begin
      if base is null then raise exception 'Choose a drink from the menu'; end if;
      if coalesce(unrestricted,false) then
        if not exists(select 1 from unnest(base) k where not exists(select 1 from public.event_bar_items b where b.event_id=new.event_id and b.kind='coffee' and b.item_key=k and (b.guest_disabled or b.quantity=0))) then
          raise exception 'Coffee isn''t on the bar right now';
        end if;
      elsif not exists(select 1 from public.event_bar_items b where b.event_id=new.event_id and b.kind='coffee' and b.item_key=any(base) and b.available and (b.quantity is null or b.quantity>0)) then
        raise exception 'Coffee isn''t on the bar right now';
      end if;
    end;
    return new;
  end if;
  if new.alcohol is null and new.mixer is null then raise exception 'Choose a drink from the menu'; end if;
  for ingredient,ingredient_kind in select new.alcohol,'alcohol' union all select new.mixer,'mixer' union all select new.mixer_2,'mixer' loop
    if ingredient is null then continue; end if;
    if new.walk_up and private.can_manage_event(new.event_id)
      and not exists(select 1 from public.event_bar_items where event_id=new.event_id and lower(name)=lower(ingredient)) then
      if length(btrim(ingredient)) not between 1 and 60 then raise exception 'Keep custom ingredient names between 1 and 60 characters'; end if;
      continue;
    end if;
    if unrestricted then
      if exists(select 1 from public.event_bar_items where event_id=new.event_id and lower(name)=lower(ingredient) and (kind=ingredient_kind or (ingredient_kind='mixer' and kind='water')) and guest_disabled) then raise exception 'This drink has been taken off the menu'; end if;
      if not exists(select 1 from private.drink2_menu_catalog where lower(name)=lower(ingredient) and (kind=ingredient_kind or (ingredient_kind='mixer' and kind='water')))
        and not exists(select 1 from public.event_bar_items where event_id=new.event_id and lower(name)=lower(ingredient) and custom and available and not guest_disabled and (quantity is null or quantity>0) and (kind=ingredient_kind or (ingredient_kind='mixer' and kind='water'))) then raise exception 'Choose a drink from the menu'; end if;
    elsif not exists(select 1 from public.event_bar_items where event_id=new.event_id and lower(name)=lower(ingredient) and available and (quantity is null or quantity>0) and (kind=ingredient_kind or (ingredient_kind='mixer' and kind='water'))) then
      raise exception 'This drink is no longer stocked';
    end if;
  end loop;
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION private.measure_drink_estimate()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare parts text[]; a numeric; m numeric; da numeric; dm numeric; saved_ratio text;
begin
  saved_ratio:=case when tg_op='INSERT' and new.serve_ratio is null then substring(new.notes from 'Serve:[^\n]*\|[^\n]*\|\s*([0-9.]+:[0-9.]+)') else new.serve_ratio end;
  new.serve_ratio:=coalesce(saved_ratio,case when new.alcohol is null then '0:1' when new.mixer is null then '1:0'
    when new.strength='light' then '15:235' when new.strength='strong' then '60:190' else '30:220' end);
  parts:=regexp_match(new.serve_ratio,'^([0-9]+(?:\.[0-9]+)?):([0-9]+(?:\.[0-9]+)?)$');
  if parts is null then raise exception 'Choose a valid serving ratio'; end if;
  a:=parts[1]::numeric; m:=parts[2]::numeric;
  if a+m<=0 or a>1000 or m>1000 then raise exception 'Choose a valid serving ratio'; end if;
  if new.alcohol is null and new.mixer is not null and a>0 or new.mixer is null and new.alcohol is not null and m>0 then raise exception 'The serving ratio does not match this drink'; end if;
  da:=case when a=0 then 0 else private.blended_sugar_density(new.alcohol) end;
  dm:=case when m=0 then 0 else private.blended_sugar_density(coalesce(new.mixer||coalesce(', '||new.mixer_2,''),case when new.alcohol is null then new.drink_name end)) end;
  new.estimated_sugar_g:=case when da is null or dm is null then null else round(new.serving_volume_ml*(a*da+m*dm)/(a+m)/100,3) end;
  -- Some catalog recipes include ingredients omitted from their short display description.
  if lower(new.drink_name)='mojito' then new.estimated_sugar_g:=null; end if;
  return new;
end $function$;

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
      select least(coalesce(quantity,1),entry.amount) into used from public.event_bar_items where id=entry.item_id for update;
      update public.event_bar_items set quantity=greatest(0,coalesce(quantity,1)-used) where id=entry.item_id;
      update private.drink_stock_ledger set applied_amount=used,active=true where request_id=new.id and item_id=entry.item_id;
    end loop;
    return new;
  end if;
  select consumption_rate into rate from public.event_stock_settings where event_id=new.event_id and auto_quantity;
  if not found then return new; end if;
  perform private.prepare_event_stock(new.event_id);
  select c.needs into needs from private.drink2_menu_catalog c where c.kind='cocktail' and lower(c.name)=lower(new.drink_name)
    and lower(c.spirit) is not distinct from lower(new.alcohol) and lower(c.mix) is not distinct from lower(new.mixer) and new.mixer_2 is null limit 1;
  if needs is null then select array_agg(item_key) into needs from public.event_bar_items b where b.event_id=new.event_id and b.kind<>'cocktail'
    and (lower(b.name)=lower(new.alcohol) or lower(b.name)=lower(case when lower(new.mixer)='v' then 'V Green' else new.mixer end) or lower(b.name)=lower(new.mixer_2)); end if;
  needs:=coalesce(needs,'{}'::text[]);
  select count(*) filter(where lower(b.name)=lower(new.alcohol) or (new.alcohol='Everything' and b.kind='alcohol')),
    count(*) filter(where not (lower(b.name)=lower(coalesce(new.alcohol,'')) or (new.alcohol='Everything' and b.kind='alcohol')))
    into primary_count,other_count from public.event_bar_items b where b.event_id=new.event_id and b.item_key=any(needs) and b.kind<>'cocktail' and b.available;
  parts:=string_to_array(coalesce(case when new.serve_ratio ~ '^[0-9]{1,3}(\.[0-9]{1,4})?:[0-9]{1,3}(\.[0-9]{1,4})?$' then new.serve_ratio end,case when new.alcohol is null then '0:1' when new.mixer is null then '1:0' else '1:4' end),':');
  if parts[1]::numeric+parts[2]::numeric=0 then parts:=case when new.alcohol is null then array['0','1'] when new.mixer is null then array['1','0'] else array['1','4'] end; end if;
  volume:=coalesce(new.serving_volume_ml,250);
  if new.mixer is null and volume=250 then volume:=case when lower(new.alcohol) in ('beer','cider','hard seltzer') then 330 when lower(new.alcohol) in ('red wine','white wine','ros'||chr(233),'prosecco','champagne') then 150 else 50 end; end if;
  base_ml:=volume*parts[1]::numeric/nullif(parts[1]::numeric+parts[2]::numeric,0);
  mixer_ml:=volume-base_ml;
  for ingredient in select * from public.event_bar_items b where b.event_id=new.event_id and b.available and b.kind<>'cocktail' and (b.item_key=any(needs) or b.item_key='ice') order by b.id for update loop
    if ingredient.item_key='ice' then
      used:=case when new.notes ilike '%Serve: none ice%' then 0 when new.notes ilike '%Serve: extra ice%' then 200 when new.notes ilike '%Serve: light ice%' then 75
        when new.notes ilike '%Serve: regular ice%' or (new.mixer is not null and new.alcohol is not null) then 150 else 0 end;
      used:=used/2000*rate;
    else
      primary_line:=lower(ingredient.name)=lower(coalesce(new.alcohol,'')) or (new.alcohol='Everything' and ingredient.kind='alcohol');
      unit_size:=case when ingredient.item_key in ('v-energy','v-blue','red-bull') then 250 when ingredient.item_key in ('beer','cider','hard-seltzer') then 330 when ingredient.item_key in ('red-wine','white-wine','rose-wine','prosecco','champagne') then 750 when ingredient.kind='alcohol' then 700 else 1000 end;
      used:=round((case when primary_line then base_ml/greatest(primary_count,1) else mixer_ml/greatest(other_count,1) end)/unit_size*rate,4);
    end if;
    if used>0 then
      -- Save only what was deducted; undo cannot manufacture stock when a pour drained the last unit.
      used:=least(coalesce(ingredient.quantity,1),used);
      insert into private.drink_stock_ledger(request_id,item_id,amount,active,applied_amount) values(new.id,ingredient.id,used,true,used);
      update public.event_bar_items set quantity=greatest(0,coalesce(quantity,1)-used) where id=ingredient.id;
    end if;
  end loop;
  return new;
end $function$;

CREATE OR REPLACE FUNCTION private.get_event_drink_requests(target_event_id uuid)
 RETURNS TABLE(request_id uuid, requester_id uuid, requester_name text, assigned_bartender_id uuid, assigned_bartender_name text, drink_name text, alcohol text, mixer text, strength text, notes text, request_status text, created_at timestamp with time zone, completed_at timestamp with time zone, walk_up boolean, logged_by uuid, logged_by_name text, fulfilment_mode text, serve_ratio text, serving_volume_ml integer, mixer_2 text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select
    requests.id,
    requests.requester_id,
    coalesce(requester.display_name, walk_up_person.name, nullif(btrim(requests.for_name), ''), 'Walk-up guest'),
    requests.assigned_bartender_id,
    coalesce(bartender.display_name, 'Event bar'),
    requests.drink_name, requests.alcohol, requests.mixer, requests.strength,
    requests.notes, requests.status, requests.created_at, requests.completed_at,
    requests.walk_up, requests.logged_by, logger.display_name,
    requests.fulfilment_mode, requests.serve_ratio, requests.serving_volume_ml, requests.mixer_2
  from public.drink_requests as requests
  left join public.profiles as requester on requester.id = requests.requester_id
  left join public.event_walk_up_people as walk_up_person on walk_up_person.id = requests.walk_up_person_id
  left join public.profiles as bartender on bartender.id = requests.assigned_bartender_id
  left join public.profiles as logger on logger.id = requests.logged_by
  where requests.event_id = target_event_id
    and (
      requests.requester_id = (select auth.uid())
      or requests.assigned_bartender_id = (select auth.uid())
      or (select private.can_manage_event(target_event_id))
    )
  order by case requests.status when 'assigned' then 0 when 'completed' then 1 else 2 end, requests.created_at;
$function$;

CREATE OR REPLACE FUNCTION public.get_event_drink_requests(target_event_id uuid)
 RETURNS TABLE(request_id uuid, requester_id uuid, requester_name text, assigned_bartender_id uuid, assigned_bartender_name text, drink_name text, alcohol text, mixer text, strength text, notes text, request_status text, created_at timestamp with time zone, completed_at timestamp with time zone, walk_up boolean, logged_by uuid, logged_by_name text, fulfilment_mode text, serve_ratio text, serving_volume_ml integer, mixer_2 text)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$ select * from private.get_event_drink_requests(target_event_id) $function$;

CREATE OR REPLACE FUNCTION public.get_uncollected_pickups(target_event_id uuid)
 RETURNS TABLE(request_id uuid, requester_id uuid, requester_name text, assigned_bartender_id uuid, assigned_bartender_name text, drink_name text, alcohol text, mixer text, strength text, notes text, request_status text, created_at timestamp with time zone, completed_at timestamp with time zone, walk_up boolean, logged_by uuid, logged_by_name text, fulfilment_mode text, serve_ratio text, serving_volume_ml integer, mixer_2 text)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select q.* from public.get_event_drink_requests(target_event_id) q
  join public.drink_requests d on d.id=q.request_id
  where d.requester_id=auth.uid() and d.status='completed' and d.fulfilment_mode='pickup' and d.picked_up_at is null
  order by d.completed_at,d.id
$function$;

CREATE OR REPLACE FUNCTION private.get_recent_drink_orders(target_event_id uuid, result_limit integer)
 RETURNS TABLE(drink_name text, alcohol text, mixer text, strength text, mixer_2 text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if auth.uid() is null or not private.is_event_member(target_event_id) then raise exception 'Event access required'; end if;
  return query with recent as (
    select r.drink_name,r.alcohol,r.mixer,r.mixer_2,r.strength,r.created_at from public.drink_requests r
    where r.status<>'cancelled' and ((private.can_manage_event(target_event_id) and r.event_id=target_event_id) or r.requester_id=auth.uid() or r.logged_by=auth.uid())
    order by r.created_at desc limit 100
  ), combos as (select distinct on (recent.drink_name,recent.alcohol,recent.mixer,recent.mixer_2,recent.strength) * from recent order by recent.drink_name,recent.alcohol,recent.mixer,recent.mixer_2,recent.strength,recent.created_at desc)
  select combos.drink_name,combos.alcohol,combos.mixer,combos.strength,combos.mixer_2 from combos order by combos.created_at desc limit least(12,greatest(1,result_limit));
end $function$;

CREATE OR REPLACE FUNCTION public.get_recent_drink_orders(target_event_id uuid, result_limit integer DEFAULT 8)
 RETURNS TABLE(drink_name text, alcohol text, mixer text, strength text, mixer_2 text)
 LANGUAGE sql
 SET search_path TO ''
AS $function$ select * from private.get_recent_drink_orders(target_event_id,result_limit) $function$;

drop trigger if exists measure_drink_estimate on public.drink_requests;
create trigger measure_drink_estimate before insert or update of serve_ratio, serving_volume_ml, alcohol, mixer, mixer_2, strength
  on public.drink_requests for each row execute function private.measure_drink_estimate();

revoke all on function private.create_drink_request(uuid,uuid,text,text,text,text,text,text,boolean,text) from public, anon;
grant execute on function private.create_drink_request(uuid,uuid,text,text,text,text,text,text,boolean,text) to authenticated;
revoke all on function private.create_drink_request_idempotent(uuid,uuid,text,text,text,text,text,text,boolean,text,text) from public, anon;
grant execute on function private.create_drink_request_idempotent(uuid,uuid,text,text,text,text,text,text,boolean,text,text) to authenticated;
revoke all on function private.create_drink_request_options(uuid,uuid,text,text,text,text,text,text,boolean,text,text,text,integer,text) from public, anon;
grant execute on function private.create_drink_request_options(uuid,uuid,text,text,text,text,text,text,boolean,text,text,text,integer,text) to authenticated;
revoke all on function private.request_bartender_round_drink(uuid,uuid,uuid,text,text,text,text,text,text,boolean,text,text,text,integer,text) from public, anon;
grant execute on function private.request_bartender_round_drink(uuid,uuid,uuid,text,text,text,text,text,text,boolean,text,text,text,integer,text) to authenticated;
revoke all on function private.get_event_drink_requests(uuid) from public, anon;
grant execute on function private.get_event_drink_requests(uuid) to authenticated;
revoke all on function private.get_recent_drink_orders(uuid,integer) from public, anon;
grant execute on function private.get_recent_drink_orders(uuid,integer) to authenticated;
revoke all on function public.create_drink_request(uuid,uuid,text,text,text,text,text,text,boolean,text,text,text,integer,text) from public, anon;
grant execute on function public.create_drink_request(uuid,uuid,text,text,text,text,text,text,boolean,text,text,text,integer,text) to authenticated, service_role;
revoke all on function public.request_bartender_round_drink(uuid,uuid,uuid,text,text,text,text,text,text,boolean,text,text,text,integer,text) from public, anon;
grant execute on function public.request_bartender_round_drink(uuid,uuid,uuid,text,text,text,text,text,text,boolean,text,text,text,integer,text) to authenticated, service_role;
revoke all on function public.get_event_drink_requests(uuid) from public, anon;
grant execute on function public.get_event_drink_requests(uuid) to authenticated, service_role;
revoke all on function public.get_uncollected_pickups(uuid) from public, anon;
grant execute on function public.get_uncollected_pickups(uuid) to authenticated, service_role;
revoke all on function public.get_recent_drink_orders(uuid,integer) from public, anon;
grant execute on function public.get_recent_drink_orders(uuid,integer) to authenticated, service_role;

insert into supabase_migrations.schema_migrations(version, name, statements)
values ('20261122210000', 'two_mixers', array['two mixers: drink_requests.mixer_2, drink_presets.mixer_2, order RPCs, validation, stock and estimates'])
on conflict (version) do nothing;

commit;

notify pgrst, 'reload schema';
