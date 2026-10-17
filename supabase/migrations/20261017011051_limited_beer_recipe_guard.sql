create or replace function private.create_drink_drop(target_event_id uuid,drink_name text,drink_description text,base text,mix text,drink_strength text,with_ice boolean,spots integer,action_key text)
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
end $$;

