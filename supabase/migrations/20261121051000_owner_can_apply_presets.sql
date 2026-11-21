-- The event owner can always stock their own bar (e.g. Auto stock bar when they join as a guest).
create or replace function private.apply_bar_stock_preset(target_event_id uuid, stock_items jsonb)
 returns void language plpgsql security definer set search_path to '' as $function$
declare item jsonb; automatic boolean;
begin
  if auth.uid() is null or not (private.can_manage_event(target_event_id) or exists(select 1 from public.events where id=target_event_id and owner_id=auth.uid())) then raise exception 'Only the bar team can apply stock presets'; end if;
  perform 1 from public.events where id=target_event_id and status in ('live','upcoming') for update;
  if not found then raise exception 'This event has ended'; end if;
  if stock_items is null or jsonb_typeof(stock_items)<>'array' or jsonb_array_length(stock_items) not between 1 and 200 then raise exception 'Choose 1–200 stock items'; end if;
  for item in select value from jsonb_array_elements(stock_items) loop
    if item->>'kind' is null or item->>'kind' not in ('alcohol','mixer','water','cocktail','coffee')
      or coalesce(item->>'item_key','') !~ '^[a-z0-9][a-z0-9-]{0,99}$'
      or length(btrim(coalesce(item->>'name',''))) not between 1 and 60
      or length(coalesce(item->>'detail',''))>180
      or coalesce(item->>'quantity','') !~ '^[0-9]{1,3}(\.[0-9]{1,4})?$'
      or (item->>'quantity')::numeric<=0 or (item->>'quantity')::numeric>999
      then raise exception 'Check the preset items and quantities'; end if;
  end loop;
  if exists(select 1 from jsonb_array_elements(stock_items) v group by v->>'kind',v->>'item_key' having count(*)>1) then raise exception 'A preset cannot contain duplicate items'; end if;
  select auto_quantity into automatic from public.event_stock_settings where event_id=target_event_id;
  if automatic then update public.event_stock_settings set auto_quantity=false where event_id=target_event_id; end if;
  insert into public.event_bar_items(event_id,kind,item_key,name,detail,available,guest_disabled,custom,position,quantity,created_by)
  select target_event_id,v->>'kind',v->>'item_key',btrim(v->>'name'),nullif(btrim(v->>'detail'),''),true,false,coalesce((v->>'custom')::boolean,false),900,(v->>'quantity')::numeric,auth.uid()
    from jsonb_array_elements(stock_items) v
  on conflict(event_id,kind,item_key) do update set name=excluded.name,detail=excluded.detail,available=true,guest_disabled=false,quantity=excluded.quantity;
  if automatic then update public.event_stock_settings set auto_quantity=true where event_id=target_event_id; end if;
end $function$;
