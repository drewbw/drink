-- Store each actual deduction separately from the original pour, including repeat undo.
alter table private.drink_stock_ledger add column applied_amount numeric not null default 0 check(applied_amount>=0);
update private.drink_stock_ledger set applied_amount=case when active then amount else 0 end;
-- A claim becomes a regular order; both names must fit the same limit.
alter table public.event_drink_drops add constraint event_drink_drops_order_name_length check(length(btrim(name))<=60);
create or replace function private.track_drink_stock() returns trigger language plpgsql security definer set search_path='' as $$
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
  select c.needs into needs from private.drink2_menu_catalog c where c.kind='cocktail' and lower(c.name)=lower(new.drink_name)
    and lower(c.spirit) is not distinct from lower(new.alcohol) and lower(c.mix) is not distinct from lower(new.mixer) limit 1;
  if needs is null then select array_agg(item_key) into needs from public.event_bar_items b where b.event_id=new.event_id and b.kind<>'cocktail'
    and (lower(b.name)=lower(new.alcohol) or lower(b.name)=lower(new.mixer)); end if;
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
end $$;

create or replace function public.get_service_notices() returns setof public.activity_notifications
language sql stable security invoker set search_path='' as $$
  select a.* from public.activity_notifications a where a.recipient=(select auth.uid()) and a.read_at is null and (
    (a.kind in ('pace-warning','safe-ride') and a.created_at>now()-interval '24 hours'
      and (select count(*) from public.drink_requests r where r.requester_id=(select auth.uid()) and r.status='completed' and r.alcohol is not null and r.strength<>'none' and r.completed_at>now()-interval '24 hours') >= case when a.kind='safe-ride' then 9 else 7 end)
    or (a.kind='stock-empty' and exists(select 1 from public.event_bar_items b join public.events e on e.id=b.event_id
      where b.id=(a.data->>'itemId')::uuid and b.quantity=0 and b.available and e.status in ('live','upcoming') and private.can_manage_event(e.id)))
    or (a.kind='limited-drink' and exists(select 1 from public.event_drink_drops d join public.events e on e.id=d.event_id
      where d.id=(a.data->>'dropId')::uuid and d.claimed_spots<d.total_spots and d.expires_at>now() and e.status in ('live','upcoming')
      and private.is_event_member(e.id) and not exists(select 1 from public.drink_drop_claims c where c.drop_id=d.id and c.user_id=(select auth.uid()))))
  ) order by case a.kind when 'safe-ride' then 0 when 'pace-warning' then 1 when 'limited-drink' then 2 else 3 end,a.created_at desc limit 12
$$;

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
    -- Undo can lower the rolling count while the push waits for transport.
    if j.kind in ('pace-warning','safe-ride') and (
      (select count(*) from public.drink_requests d where d.requester_id=j.recipient and d.status='completed' and d.alcohol is not null and d.strength<>'none' and d.completed_at>now()-interval '24 hours') < case when j.kind='safe-ride' then 9 else 7 end
      or (j.kind='pace-warning' and exists(select 1 from public.activity_notifications a where a.recipient=j.recipient and a.kind='safe-ride' and a.created_at>now()-interval '24 hours'))
    ) then update private.drink2_push_jobs set status='skipped',updated_at=now() where id=j.id; continue; end if;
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


notify pgrst,'reload schema';
