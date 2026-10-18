-- Real, member-scoped chat receipts and Tapbacks. Images use the outing's private shared album.
alter table public.outing_messages
 add column photo_id uuid constraint outing_messages_photo_id_fkey references public.event_photos(id) on delete set null,
 add column photo_width integer check(photo_width between 1 and 10000),
 add column photo_height integer check(photo_height between 1 and 10000);
create index outing_messages_photo_id_idx on public.outing_messages(photo_id) where photo_id is not null;
create table public.outing_chat_reads (
 event_id uuid not null references public.events(id) on delete cascade,
 user_id uuid not null references public.profiles(id) on delete cascade,
 read_through timestamptz not null, last_message_id uuid not null, updated_at timestamptz not null default now(),
 primary key(event_id,user_id)
);
create index outing_chat_reads_user_idx on public.outing_chat_reads(user_id);
create table public.outing_message_reactions (
 message_id uuid not null references public.outing_messages(id) on delete cascade,
 user_id uuid not null references public.profiles(id) on delete cascade,
 event_id uuid not null references public.events(id) on delete cascade,
 emoji text not null check(emoji in ('❤️','👍','👎','😂','‼️','❓')),
 primary key(message_id,user_id)
);
create index outing_message_reactions_event_idx on public.outing_message_reactions(event_id);
create index outing_message_reactions_user_idx on public.outing_message_reactions(user_id);
alter table public.outing_chat_reads enable row level security;
alter table public.outing_message_reactions enable row level security;
revoke all on public.outing_chat_reads,public.outing_message_reactions from public,anon,authenticated;
grant select on public.outing_chat_reads,public.outing_message_reactions to authenticated;
create policy "Outing members read receipts" on public.outing_chat_reads for select to authenticated using((select private.is_event_member(event_id)));
create policy "Outing members read reactions" on public.outing_message_reactions for select to authenticated using((select private.is_event_member(event_id)));
alter publication supabase_realtime add table public.outing_chat_reads,public.outing_message_reactions;
create or replace function private.update_outing(target_event_id uuid,operation text,payload jsonb,action_key text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare viewed public.outing_messages%rowtype; photo public.event_photos%rowtype; caption text; actor uuid:=auth.uid(); room public.events%rowtype; manager boolean; saved uuid; item public.outing_items%rowtype; recipient uuid;
 details public.outing_details%rowtype; observed timestamptz; eta_at timestamptz; seconds integer; lat double precision; lon double precision; accuracy double precision;
begin
 if actor is null or not private.is_event_member(target_event_id) then raise exception 'Join this outing to continue'; end if;
 select * into room from public.events where id=target_event_id and event_type='outings' for update;
 if not found then raise exception 'Outing not found'; end if;
 manager:=private.can_manage_event(room.id);
 if operation='chat-read' then
  if payload->>'message_id' is not null then
   select * into viewed from public.outing_messages where id=(payload->>'message_id')::uuid and event_id=room.id;
  else
   select * into viewed from public.outing_messages where event_id=room.id and created_at<=least(now(),(payload->>'through')::timestamptz) order by created_at desc,id desc limit 1;
  end if;
  if viewed.id is null then return '{}'::jsonb; end if;
  insert into public.outing_chat_reads(event_id,user_id,read_through,last_message_id) values(room.id,actor,viewed.created_at,viewed.id)
   on conflict(event_id,user_id) do update set read_through=excluded.read_through,last_message_id=excluded.last_message_id,updated_at=now()
   where (outing_chat_reads.read_through,outing_chat_reads.last_message_id)<(excluded.read_through,excluded.last_message_id);
  update public.activity_notifications a set read_at=now() where a.recipient=actor and a.kind='outing-chat' and a.data->>'eventId'=room.id::text and a.read_at is null
   and exists(select 1 from public.outing_messages m where m.id::text=a.data->>'messageId' and m.event_id=room.id and (m.created_at,m.id)<=(viewed.created_at,viewed.id));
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
  caption:=btrim(coalesce(payload->>'body',''));
  if payload->>'photo_id' is not null then
   select * into photo from public.event_photos where id=(payload->>'photo_id')::uuid and event_id=room.id and uploader_id=actor for key share;
   if photo.id is null then raise exception 'Choose a photo you uploaded to this outing'; end if;
   if (payload->>'photo_width')::integer is null or (payload->>'photo_height')::integer is null then raise exception 'Photo dimensions are required'; end if;
  end if;
  if caption='' and photo.id is null then raise exception 'Write a message or choose a photo'; end if;
  insert into public.outing_messages(event_id,sender_id,client_key,body,photo_id,photo_width,photo_height)
   values(room.id,actor,action_key,case when caption='' then 'Photo' else caption end,photo.id,
    case when photo.id is not null then (payload->>'photo_width')::integer end,case when photo.id is not null then (payload->>'photo_height')::integer end) returning id into saved;
  for recipient in select user_id from public.event_people where event_id=room.id and user_id is not null and user_id<>actor loop
   perform private.enqueue_drink2_push(recipient,'outing-chat',room.title,left(coalesce((select display_name from public.profiles where id=actor),'Someone')||': '||case when caption='' then 'Photo' else caption end,200),jsonb_build_object('screen','EventDetails','eventId',room.id,'outingTab','chat','messageId',saved),'outing-message:'||saved);
  end loop;
 when 'chat-react' then
  if not exists(select 1 from public.outing_messages where id=(payload->>'id')::uuid and event_id=room.id) then raise exception 'Message no longer available'; end if;
  if payload->>'emoji' is null then
   delete from public.outing_message_reactions where message_id=(payload->>'id')::uuid and user_id=actor;
  else
   insert into public.outing_message_reactions(event_id,message_id,user_id,emoji) values(room.id,(payload->>'id')::uuid,actor,payload->>'emoji')
    on conflict(message_id,user_id) do update set emoji=excluded.emoji;
  end if;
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



create function private.outing_chat_state(target_event_id uuid,message_ids uuid[]) returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or not private.is_event_member(target_event_id) then raise exception 'Join this outing to continue'; end if;
 if coalesce(cardinality(message_ids),0)>100 then raise exception 'Request at most 100 messages'; end if;
 return jsonb_build_object(
  'reactions',coalesce((select jsonb_agg(to_jsonb(r)) from (
   select x.message_id,x.emoji,count(*)::integer as count,bool_or(x.user_id=auth.uid()) as mine
   from public.outing_message_reactions x join public.outing_messages m on m.id=x.message_id
   where m.event_id=target_event_id and m.id=any(message_ids)
    and exists(select 1 from public.event_people p where p.event_id=target_event_id and p.user_id=x.user_id)
   group by x.message_id,x.emoji order by x.emoji
  ) r),'[]'::jsonb),
  'receipts',coalesce((select jsonb_agg(to_jsonb(r)) from (
   select m.id as message_id,array_agg(c.user_id order by c.user_id) as user_ids
   from public.outing_messages m join public.outing_chat_reads c on c.event_id=m.event_id and c.user_id<>m.sender_id and (c.read_through,c.last_message_id)>=(m.created_at,m.id)
   where m.event_id=target_event_id and m.id=any(message_ids)
    and exists(select 1 from public.event_people p where p.event_id=target_event_id and p.user_id=c.user_id)
   group by m.id
  ) r),'[]'::jsonb)
 );
end $$;
create function public.outing_chat_state(target_event_id uuid,message_ids uuid[]) returns jsonb language sql security invoker set search_path='' as $$ select private.outing_chat_state(target_event_id,message_ids) $$;
revoke all on function private.outing_chat_state(uuid,uuid[]),public.outing_chat_state(uuid,uuid[]) from public,anon;
grant execute on function private.outing_chat_state(uuid,uuid[]),public.outing_chat_state(uuid,uuid[]) to authenticated;
