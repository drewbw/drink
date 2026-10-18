alter table public.outing_rsvps add column location_enabled boolean not null default false;
delete from public.outing_locations;
create or replace function private.update_outing(target_event_id uuid,operation text,payload jsonb,action_key text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); room public.events%rowtype; manager boolean; saved uuid; item public.outing_items%rowtype; recipient uuid;
 details public.outing_details%rowtype; observed timestamptz; eta_at timestamptz; seconds integer; lat double precision; lon double precision; accuracy double precision;
begin
 if actor is null or not private.is_event_member(target_event_id) then raise exception 'Join this outing to continue'; end if;
 select * into room from public.events where id=target_event_id and event_type='outings' for update;
 if not found then raise exception 'Outing not found'; end if;
 manager:=private.can_manage_event(room.id);
 if operation='chat-read' then
  update public.activity_notifications a set read_at=now() where a.recipient=actor and a.kind='outing-chat' and a.data->>'eventId'=room.id::text and a.read_at is null and a.created_at<=least(now(),(payload->>'through')::timestamptz);
  return '{}'::jsonb;
 end if;
 if operation='location-stop' then update public.outing_rsvps set location_enabled=false where event_id=room.id and user_id=actor; delete from public.outing_locations where event_id=room.id and user_id=actor; return '{}'::jsonb; end if;
 if room.status not in ('upcoming','live') then raise exception 'This outing has ended'; end if;
 if payload is null or jsonb_typeof(payload)<>'object' then raise exception 'Invalid outing update'; end if;
 case operation
 when 'rsvp' then
  if payload->>'response' is null or payload->>'response' not in ('yes','maybe','no') then raise exception 'Choose Coming, Maybe or Not coming'; end if;
  insert into public.outing_rsvps(event_id,user_id,response) values(room.id,actor,payload->>'response') on conflict(event_id,user_id) do update set response=excluded.response,updated_at=now();
  if payload->>'response'<>'yes' then update public.outing_rsvps set location_enabled=false where event_id=room.id and user_id=actor; delete from public.outing_locations where event_id=room.id and user_id=actor; end if;
 when 'details' then
  if not manager then raise exception 'Only organizers can change the plan'; end if;
  if payload ? 'starts_at' then
   if (payload->>'starts_at')::timestamptz<now()-interval '1 day' then raise exception 'Choose a valid meeting time'; end if;
   update public.events set starts_at=(payload->>'starts_at')::timestamptz where id=room.id;
  end if;
  insert into public.outing_details(event_id,description,place_name,latitude,longitude) values(room.id,coalesce(payload->>'description',''),coalesce(payload->>'place_name',''),(payload->>'latitude')::double precision,(payload->>'longitude')::double precision)
   on conflict(event_id) do update set description=excluded.description,place_name=excluded.place_name,latitude=excluded.latitude,longitude=excluded.longitude,updated_at=clock_timestamp();
  -- Old routes must not be compared with a changed destination or meeting time.
  update public.outing_locations set eta_seconds=null where event_id=room.id;
  for recipient in select user_id from public.event_people where event_id=room.id and user_id is not null and user_id<>actor loop
   perform private.enqueue_drink2_push(recipient,'outing-plan','Plan updated',room.title||': check the meeting time and place.',jsonb_build_object('screen','EventDetails','eventId',room.id),'outing-plan:'||room.id||':'||extract(epoch from clock_timestamp()));
  end loop;
 when 'item-add' then
  if action_key is null or length(action_key) not between 8 and 120 then raise exception 'An action key is required'; end if;
  select id into saved from public.outing_items where created_by=actor and client_key=action_key;
  if saved is not null then
   if not exists(select 1 from public.outing_items where id=saved and event_id=room.id) then raise exception 'This action belongs to another outing'; end if;
   return jsonb_build_object('id',saved);
  end if;
  if (select count(*) from public.outing_items where event_id=room.id)>=300 then raise exception 'This outing already has 300 list items'; end if;
  insert into public.outing_items(event_id,created_by,client_key,kind,name,quantity,cost) values(room.id,actor,action_key,payload->>'kind',btrim(payload->>'name'),coalesce(payload->>'quantity',''),nullif(payload->>'cost','')::numeric) returning id into saved;
 when 'item-update' then
  select * into item from public.outing_items where id=(payload->>'id')::uuid and event_id=room.id for update;
  if not found then raise exception 'This list item is no longer available'; end if;
  if payload ? 'done' then update public.outing_items set done=(payload->>'done')::boolean where id=item.id; end if;
  if payload ? 'claim' then
   if item.claimed_by is not null and item.claimed_by<>actor and not manager then raise exception 'Someone has already claimed this item'; end if;
   update public.outing_items set claimed_by=case when (payload->>'claim')::boolean then actor else null end where id=item.id;
  end if;
 when 'item-delete' then
  delete from public.outing_items where id=(payload->>'id')::uuid and event_id=room.id and (created_by=actor or manager);
  if not found then raise exception 'Only the item creator or organizers can remove it'; end if;
 when 'chat-send' then
  if action_key is null or length(action_key) not between 8 and 120 then raise exception 'A message key is required'; end if;
  select id into saved from public.outing_messages where sender_id=actor and client_key=action_key;
  if saved is not null then
   if not exists(select 1 from public.outing_messages where id=saved and event_id=room.id) then raise exception 'This message belongs to another outing'; end if;
   return jsonb_build_object('id',saved);
  end if;
  if exists(select 1 from public.outing_messages where sender_id=actor and created_at>clock_timestamp()-interval '1 second') then raise exception 'Give your last message a moment'; end if;
  insert into public.outing_messages(event_id,sender_id,client_key,body) values(room.id,actor,action_key,btrim(payload->>'body')) returning id into saved;
  for recipient in select user_id from public.event_people where event_id=room.id and user_id is not null and user_id<>actor loop
   perform private.enqueue_drink2_push(recipient,'outing-chat',room.title,left(coalesce((select display_name from public.profiles where id=actor),'Someone')||': '||btrim(payload->>'body'),200),jsonb_build_object('screen','EventDetails','eventId',room.id,'outingTab','chat','messageId',saved),'outing-message:'||saved);
  end loop;
 when 'chat-delete' then
  delete from public.outing_messages where id=(payload->>'id')::uuid and event_id=room.id and (sender_id=actor or manager);
  if not found then raise exception 'Only the sender or organizers can delete this message'; end if;
 when 'location-start' then
  if not exists(select 1 from public.outing_rsvps where event_id=room.id and user_id=actor and response='yes') then raise exception 'Set your RSVP to Coming before sharing location'; end if;
  update public.outing_rsvps set location_enabled=true where event_id=room.id and user_id=actor;
 when 'location' then
  if not exists(select 1 from public.outing_rsvps where event_id=room.id and user_id=actor and response='yes') then raise exception 'Set your RSVP to Coming before sharing location'; end if;
  if not exists(select 1 from public.outing_rsvps where event_id=room.id and user_id=actor and location_enabled) then raise exception 'Location sharing is off. Start sharing again'; end if;
  observed:=(payload->>'recorded_at')::timestamptz;
  if observed is null or observed<now()-interval '3 minutes' or observed>now()+interval '1 minute' then raise exception 'Location is too old. Get a fresh position'; end if;
  lat:=(payload->>'latitude')::double precision; lon:=(payload->>'longitude')::double precision; accuracy:=(payload->>'accuracy')::double precision;
  select * into details from public.outing_details where event_id=room.id;
  eta_at:=(payload->>'eta_recorded_at')::timestamptz;
  seconds:=case when eta_at between now()-interval '3 minutes' and now()+interval '1 minute' and (payload->>'meeting_version')::timestamptz=details.updated_at then (payload->>'eta_seconds')::integer else null end;
  insert into public.outing_locations(event_id,user_id,latitude,longitude,accuracy,eta_seconds,eta_recorded_at,travel_mode,recorded_at,expires_at,meeting_version)
   values(room.id,actor,lat,lon,accuracy,seconds,eta_at,coalesce(payload->>'travel_mode','driving'),observed,now()+interval '3 minutes',details.updated_at)
   on conflict(event_id,user_id) do update set latitude=excluded.latitude,longitude=excluded.longitude,accuracy=excluded.accuracy,eta_seconds=excluded.eta_seconds,eta_recorded_at=excluded.eta_recorded_at,travel_mode=excluded.travel_mode,recorded_at=excluded.recorded_at,expires_at=excluded.expires_at,meeting_version=excluded.meeting_version
   where outing_locations.recorded_at<=excluded.recorded_at;
  if seconds is not null and seconds>60 and accuracy<=150 and eta_at+make_interval(secs=>seconds)>room.starts_at+interval '1 minute'
   and room.starts_at between now()-interval '2 hours' and now()+interval '6 hours' then
    perform private.enqueue_drink2_push(actor,'outing-late','You are running late',room.title||': your estimated arrival is after the meeting time.',jsonb_build_object('screen','EventDetails','eventId',room.id,'outingTab','location','meetingTime',room.starts_at,'meetingVersion',details.updated_at),'outing-late:'||room.id||':'||room.starts_at||':'||coalesce(details.updated_at::text,''));
  end if;
 when 'finish' then
  if not manager then raise exception 'Only organizers can finish this outing'; end if;
  update public.events set status='completed',ended_at=now(),ended_by=actor where id=room.id;
  update public.outing_rsvps set location_enabled=false where event_id=room.id;
  delete from public.outing_locations where event_id=room.id;
 else raise exception 'Unknown outing action';
 end case;
 return jsonb_build_object('id',saved);
end $$;


create or replace function private.cleanup_outing_location() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_table_name='event_people' then
  delete from public.outing_locations where event_id=old.event_id and user_id=old.user_id;
  update public.outing_rsvps set location_enabled=false where event_id=old.event_id and user_id=old.user_id;
 elsif new.status in ('completed','cancelled') or new.event_type<>'outings' then
  delete from public.outing_locations where event_id=new.id;
  update public.outing_rsvps set location_enabled=false where event_id=new.id;
 end if;return null;
end $$;

drop policy "Outing members read fresh opted-in locations" on public.outing_locations;
create policy "Outing members read fresh opted-in locations" on public.outing_locations for select to authenticated using (
 (select private.is_event_member(outing_locations.event_id)) and expires_at>now()
 and exists(select 1 from public.events e where e.id=outing_locations.event_id and e.event_type='outings' and e.status in ('live','upcoming'))
 and exists(select 1 from public.outing_rsvps r where r.event_id=outing_locations.event_id and r.user_id=outing_locations.user_id and r.response='yes' and r.location_enabled)
 and exists(select 1 from public.event_people p where p.event_id=outing_locations.event_id and p.user_id=outing_locations.user_id)
);

