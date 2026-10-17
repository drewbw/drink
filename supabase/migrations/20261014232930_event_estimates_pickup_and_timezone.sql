alter table public.events add column time_zone text not null default 'Pacific/Auckland';
alter table public.drink_requests
  add column fulfilment_mode text check(fulfilment_mode in ('pickup','delivery')),
  add column serve_ratio text,
  add column serving_volume_ml integer not null default 250 check(serving_volume_ml between 50 and 2000),
  add column estimated_sugar_g numeric;

create function private.validate_event_time_zone() returns trigger language plpgsql set search_path='' as $$
begin
  if length(new.time_zone)>80 or not exists(select 1 from pg_catalog.pg_timezone_names where name=new.time_zone) then raise exception 'Choose a valid event timezone'; end if;
  return new;
end $$;
revoke all on function private.validate_event_time_zone() from public,anon,authenticated;
create trigger validate_event_time_zone before insert or update of time_zone on public.events for each row execute function private.validate_event_time_zone();

-- Reference nutrition values per 100 mL, used as brand/recipe estimates, not clinical measurements.
-- Sources and modelling assumptions are recorded in docs/EVENT_STATS_AND_PICKUP.md.
create function private.drink_sugar_density(ingredient text) returns numeric language sql immutable set search_path='' as $$
  select case lower(btrim(ingredient))
    when 'coke' then 10.6 when 'coca-cola' then 10.6 when 'coca cola' then 10.6
    when 'diet coke' then 0 when 'coke zero' then 0 when 'coca-cola zero sugar' then 0
    when 'ginger ale' then 9.8 when 'diet ginger ale' then 0
    when 'lemonade' then 10.8 when 'lemon-lime soda' then 9.9 when 'sprite' then 9.9
    when 'tonic water' then 8.9 when 'diet tonic water' then 0 when 'ginger beer' then 11.2
    when 'red bull' then 10.8 when 'red bull sugarfree' then 0 when 'apple juice' then 11.2
    -- Unsweetened spirit/water and garnish assumptions. Flavoured/custom ingredients stay unknown.
    when 'vodka' then 0 when 'gin' then 0 when 'tequila' then 0 when 'bourbon' then 0
    when 'scotch' then 0 when 'whiskey' then 0 when 'brandy' then 0 when 'white rum' then 0 when 'dark rum' then 0
    when 'still water' then 0 when 'sparkling water' then 0 when 'soda water' then 0 when 'water' then 0
    when 'lime' then 0 when 'mint' then 0
    else null end;
$$;
revoke all on function private.drink_sugar_density(text) from public,anon,authenticated;

create function private.blended_sugar_density(ingredients text) returns numeric language sql immutable set search_path='' as $$
  select case when count(*) filter(where density is null)>0 then null else avg(density) end
  from (select private.drink_sugar_density(part) as density from regexp_split_to_table(ingredients, '\s*[,+]\s*') part
    where lower(btrim(part)) not in ('lime','mint') and btrim(part)<>'') items;
$$;
revoke all on function private.blended_sugar_density(text) from public,anon,authenticated;

create function private.measure_drink_estimate() returns trigger language plpgsql security definer set search_path='' as $$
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
  dm:=case when m=0 then 0 else private.blended_sugar_density(coalesce(new.mixer,case when new.alcohol is null then new.drink_name end)) end;
  new.estimated_sugar_g:=case when da is null or dm is null then null else round(new.serving_volume_ml*(a*da+m*dm)/(a+m)/100,3) end;
  -- Some catalog recipes include ingredients omitted from their short display description.
  if lower(new.drink_name)='mojito' then new.estimated_sugar_g:=null; end if;
  return new;
end $$;
revoke all on function private.measure_drink_estimate() from public,anon,authenticated;
create trigger measure_drink_estimate before insert or update of serve_ratio,serving_volume_ml,alcohol,mixer,strength on public.drink_requests
for each row execute function private.measure_drink_estimate();
-- Existing orders use the same documented estimates; unusual legacy notes are allowed to fall back.
update public.drink_requests set serve_ratio=case
  when substring(notes from 'Serve:[^\n]*\|[^\n]*\|\s*([0-9.]+:[0-9.]+)') ~ '^([0-9]+(?:\.[0-9]+)?):([0-9]+(?:\.[0-9]+)?)$'
    then substring(notes from 'Serve:[^\n]*\|[^\n]*\|\s*([0-9.]+:[0-9.]+)')
  else null end;

create function private.create_drink_request_options(target_event_id uuid,target_preset_id uuid,requested_name text,
 requested_alcohol text,requested_mixer text,requested_strength text,requested_notes text,requested_for text,
 requested_unassigned boolean,client_order_key text,requested_fulfilment text,requested_ratio text,requested_volume_ml integer)
returns table(request_id uuid,assigned_bartender_id uuid,assigned_bartender_name text)
language plpgsql security definer set search_path='' as $$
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
  update public.drink_requests set fulfilment_mode=requested_fulfilment,serve_ratio=coalesce(requested_ratio,serve_ratio),serving_volume_ml=requested_volume_ml where id=created.request_id;
  return query select created.request_id,created.assigned_bartender_id,created.assigned_bartender_name;
end $$;
revoke all on function private.create_drink_request_options(uuid,uuid,text,text,text,text,text,text,boolean,text,text,text,integer) from public,anon;
grant execute on function private.create_drink_request_options(uuid,uuid,text,text,text,text,text,text,boolean,text,text,text,integer) to authenticated;
drop function public.create_drink_request(uuid,uuid,text,text,text,text,text,text,boolean,text);
create function public.create_drink_request(target_event_id uuid,target_preset_id uuid,requested_name text,requested_alcohol text,
 requested_mixer text,requested_strength text,requested_notes text,requested_for text default '',requested_unassigned boolean default false,
 client_order_key text default null,requested_fulfilment text default null,requested_ratio text default null,requested_volume_ml integer default 250)
returns table(request_id uuid,assigned_bartender_id uuid,assigned_bartender_name text) language sql set search_path='' as $$
 select * from private.create_drink_request_options(target_event_id,target_preset_id,requested_name,requested_alcohol,requested_mixer,
 requested_strength,requested_notes,requested_for,requested_unassigned,client_order_key,requested_fulfilment,requested_ratio,requested_volume_ml)
$$;
revoke all on function public.create_drink_request(uuid,uuid,text,text,text,text,text,text,boolean,text,text,text,integer) from public,anon;
grant execute on function public.create_drink_request(uuid,uuid,text,text,text,text,text,text,boolean,text,text,text,integer) to authenticated;

create function private.get_event_fun_stats(target_event_id uuid)
returns table(total_served bigint,sugar_grams numeric,sugar_unknown bigint,volume_ml numeric,cup_stack_metres numeric,bathtub_count numeric)
language plpgsql stable security definer set search_path='' as $$
begin
  if auth.uid() is null or not (private.is_event_member(target_event_id) or private.owns_event(target_event_id)) then raise exception 'Event access required'; end if;
  return query select count(*),case when count(*)=0 then 0 else sum(r.estimated_sugar_g) end,count(*) filter(where r.estimated_sugar_g is null),
    coalesce(sum(coalesce(r.serving_volume_ml,250)),0)::numeric,count(*)*0.09::numeric,
    coalesce(sum(coalesce(r.serving_volume_ml,250)),0)::numeric/150000
    from public.event_drinks d left join public.drink_requests r on r.id=d.request_id where d.event_id=target_event_id;
end $$;
revoke all on function private.get_event_fun_stats(uuid) from public,anon;
grant execute on function private.get_event_fun_stats(uuid) to authenticated;
create function public.get_event_fun_stats(target_event_id uuid)
returns table(total_served bigint,sugar_grams numeric,sugar_unknown bigint,volume_ml numeric,cup_stack_metres numeric,bathtub_count numeric)
language sql stable set search_path='' as $$select * from private.get_event_fun_stats(target_event_id)$$;
revoke all on function public.get_event_fun_stats(uuid) from public,anon;
grant execute on function public.get_event_fun_stats(uuid) to authenticated;

create function private.get_event_clock(target_event_id uuid default null)
returns table(event_id uuid,event_title text,time_zone text,starts_at timestamptz,server_time timestamptz,celebration_at timestamptz,celebration_year integer)
language sql stable security definer set search_path='' as $$
 select e.id,e.title,e.time_zone,e.starts_at,clock_timestamp(),b.wall_boundary at time zone e.time_zone,extract(year from b.wall_boundary)::integer from public.events e
 cross join lateral(select case when (now() at time zone e.time_zone)::date=date_trunc('year',now() at time zone e.time_zone)::date
   then date_trunc('year',now() at time zone e.time_zone) else date_trunc('year',now() at time zone e.time_zone)+interval '1 year' end as wall_boundary) b
 where auth.uid() is not null and (target_event_id is null or e.id=target_event_id) and e.status in ('live','upcoming')
 and e.starts_at<now()+interval '24 hours' and (private.is_event_member(e.id) or private.owns_event(e.id))
 order by case e.status when 'live' then 0 else 1 end,case when e.starts_at<=now() then 0 else 1 end,abs(extract(epoch from e.starts_at-now())) limit 1
$$;
revoke all on function private.get_event_clock(uuid) from public,anon;
grant execute on function private.get_event_clock(uuid) to authenticated;
create function public.get_event_clock(target_event_id uuid default null)
returns table(event_id uuid,event_title text,time_zone text,starts_at timestamptz,server_time timestamptz,celebration_at timestamptz,celebration_year integer)
language sql stable set search_path='' as $$select * from private.get_event_clock(target_event_id)$$;
revoke all on function public.get_event_clock(uuid) from public,anon;
grant execute on function public.get_event_clock(uuid) to authenticated;


drop function public.create_event_atomic(text,text,timestamptz,text,text,jsonb);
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
    coalesce(input_visibility, 'private'),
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
revoke all on function public.create_event_atomic(text,text,timestamptz,text,text,jsonb,text) from public,anon;
grant execute on function public.create_event_atomic(text,text,timestamptz,text,text,jsonb,text) to authenticated;

drop function public.get_event_drink_requests(uuid);
drop function private.get_event_drink_requests(uuid);
CREATE OR REPLACE FUNCTION private.get_event_drink_requests(target_event_id uuid)
 RETURNS TABLE(request_id uuid, requester_id uuid, requester_name text, assigned_bartender_id uuid, assigned_bartender_name text, drink_name text, alcohol text, mixer text, strength text, notes text, request_status text, created_at timestamp with time zone, completed_at timestamp with time zone, walk_up boolean, logged_by uuid, logged_by_name text, fulfilment_mode text, serve_ratio text, serving_volume_ml integer)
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
    requests.fulfilment_mode, requests.serve_ratio, requests.serving_volume_ml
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
$function$
;
revoke all on function private.get_event_drink_requests(uuid) from public,anon;
grant execute on function private.get_event_drink_requests(uuid) to authenticated;
CREATE OR REPLACE FUNCTION public.get_event_drink_requests(target_event_id uuid)
 RETURNS TABLE(request_id uuid, requester_id uuid, requester_name text, assigned_bartender_id uuid, assigned_bartender_name text, drink_name text, alcohol text, mixer text, strength text, notes text, request_status text, created_at timestamp with time zone, completed_at timestamp with time zone, walk_up boolean, logged_by uuid, logged_by_name text, fulfilment_mode text, serve_ratio text, serving_volume_ml integer)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$ select * from private.get_event_drink_requests(target_event_id) $function$
;
revoke all on function public.get_event_drink_requests(uuid) from public,anon;
grant execute on function public.get_event_drink_requests(uuid) to authenticated;
CREATE OR REPLACE FUNCTION private.queue_drink2_activity()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare person uuid; name text; event_title text; data jsonb;
begin
  if tg_table_name='drink_requests' then
    select title into event_title from public.events where id=new.event_id;
    select display_name into name from public.profiles where id=new.requester_id;
    data:=jsonb_build_object('eventId',new.event_id,'requestId',new.id,'screen','EventDetails');
    if tg_op='INSERT' and new.status='assigned' then
      -- Every host/bartender can see new orders, including tickets assigned to a teammate.
      for person in select distinct user_id from public.event_people where event_id=new.event_id
        and role in ('host','bartender') and user_id is not null
        and user_id is distinct from new.requester_id and user_id is distinct from new.logged_by loop
        perform private.enqueue_drink2_push(person,'new-order','Someone ordered a drink',
          coalesce(name,new.for_name,'A guest')||' ordered '||new.drink_name||' at '||coalesce(event_title,'the bar')||'.',data,'order:'||new.id);
      end loop;
    elsif tg_op='UPDATE' and new.status='completed' and old.status<>'completed' then
      perform private.enqueue_drink2_push(new.requester_id,'drink-ready',
        case when new.fulfilment_mode='pickup' then 'Ready for collection' else 'Your drink was delivered' end,
        new.drink_name||case when new.fulfilment_mode='pickup' then ' is ready for collection at ' else ' was marked as delivered at ' end||coalesce(event_title,'the bar')||'.',
        data||jsonb_build_object('fulfilmentMode',new.fulfilment_mode),'ready:'||new.id);
    end if;
  elsif tg_table_name='bartender_requests' then
    if new.status='pending' and (tg_op='INSERT' or old.status is distinct from new.status) then
      select title into event_title from public.events where id=new.event_id and status in ('upcoming','live');
      if event_title is not null then
        select display_name into name from public.profiles where id=new.requester_id;
        perform private.enqueue_drink2_push(new.invitee_id,'event-invite','Event invitation',
          coalesce(name,'A host')||' invited you to bartend at '||event_title||'.',
          jsonb_build_object('screen','Home','eventId',new.event_id,'inviteRequestId',new.id),
          'bartender:'||new.id||':'||extract(epoch from new.created_at));
      end if;
    end if;
  end if;
  -- Friend requests, reminders and moderation are handled inside the app.
  return new;
end;
$function$
;

