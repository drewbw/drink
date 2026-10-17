-- Energy-drink stock is counted in the 250 mL cans shown in the app.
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
      unit_size:=case when ingredient.item_key in ('v-energy','v-blue','red-bull') then 250 when ingredient.item_key in ('beer','cider','hard-seltzer') then 330 when ingredient.item_key in ('red-wine','white-wine','rose-wine','prosecco','champagne') then 750 when ingredient.kind='alcohol' then 700 else 1000 end;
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
