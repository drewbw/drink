-- Cops & Robbers: a play-area boundary, background reporting for every player, and alerts.
--  * The host draws a circle in the lobby. A free robber who stays outside it for 20 seconds is caught.
--  * Cops report their position too, so a robber can be warned when one is close. A cop's position is never shown
--    to anyone: it is only compared, on the server, with the robber's own.
--  * Robbers get a push the moment the cops are released, and when a cop is within about 100 metres.
alter table private.chase_rooms add column boundary jsonb;
alter table private.chase_positions add column out_since timestamptz,add column near_alert_at timestamptz;

create function private.chase_metres(lat1 double precision,lng1 double precision,lat2 double precision,lng2 double precision) returns double precision language sql immutable set search_path='' as $$
 select 2*6371000*asin(least(1,sqrt(power(sin(radians(lat2-lat1)/2),2)+cos(radians(lat1))*cos(radians(lat2))*power(sin(radians(lng2-lng1)/2),2))))$$;

-- {lat,lng,radius}. A radius of 0 is the host choosing to play without a boundary; SQL null is "not set yet".
create function private.chase_boundary(b jsonb) returns jsonb language plpgsql immutable set search_path='' as $$
declare lat double precision;lng double precision;radius integer;
begin
 if b is null or jsonb_typeof(b)<>'object' then return null;end if;
 lat:=(b->>'lat')::double precision;lng:=(b->>'lng')::double precision;radius:=(b->>'radius')::int;
 if lat is null or lng is null or radius is null or lat not between -90 and 90 or lng not between -180 and 180 or not (radius=0 or radius between 50 and 5000) then raise exception 'That boundary is not valid';end if;
 return jsonb_build_object('lat',lat,'lng',lng,'radius',radius);
end $$;

-- Chase alerts go straight to the push queue: they are of the moment and do not belong in the activity list.
create function private.chase_push(person uuid,target_event_id uuid,title text,body text,dedupe text,send_at timestamptz default now()) returns void language plpgsql security definer set search_path='' as $$
begin
 insert into private.drink2_push_jobs(recipient,token,kind,payload,dedupe_key,available_at)
 select person,t.expo_push_token,'chase-alert',jsonb_build_object('title',title,'body',body,'data',jsonb_build_object('eventId',target_event_id,'screen','ChaseGame','notificationKind','chase-alert')),dedupe,send_at
 from public.device_push_tokens t
 where t.user_id=person and exists(select 1 from public.profiles p where p.id=person) and private.drink2_notification_allowed(person,'chase-alert')
 on conflict(dedupe_key,token) do nothing;
exception when others then null; -- An alert must never break the game.
end $$;

-- Nothing outlives a chase: positions go, and so does any alert that has not been sent yet.
create function private.chase_clear(target_event_id uuid) returns void language sql security definer set search_path='' as $$
 delete from private.chase_positions where event_id=target_event_id;
 delete from private.drink2_push_jobs where kind='chase-alert' and status='pending' and payload->'data'->>'eventId'=target_event_id::text;
$$;

create or replace function private.drink2_notification_allowed(person uuid, kind text) returns boolean
language sql stable security definer set search_path = '' as $$
  select case
    when kind = 'direct-message' then coalesce((select p.push_enabled from public.notification_preferences p where p.user_id = person), true)
    when kind = 'price-drop' then coalesce((select p.push_enabled and p.price_drops from public.notification_preferences p where p.user_id = person), true)
    when kind = 'app-update' then coalesce((select p.push_enabled from public.notification_preferences p where p.user_id = person), true)
    when kind = 'chase-alert' then coalesce((select p.push_enabled from public.notification_preferences p where p.user_id = person), true)
    when kind = 'moment-comment' then coalesce((select p.push_enabled and p.moment_reactions from public.notification_preferences p where p.user_id = person), true)
    when kind in ('stay-room', 'stay-announcement', 'stay-amenity-request', 'stay-amenity-on-the-way', 'stay-amenity-delivered') then coalesce((select p.push_enabled and p.important_activity from public.notification_preferences p where p.user_id = person), true)
    else private.drink2_notification_allowed_before_market(person, kind)
  end;
$$;

create or replace function private.chase_view(r private.chase_rooms) returns jsonb language plpgsql stable set search_path='' as $$
declare me text:=auth.uid()::text;mine jsonb;my_role text;hunting boolean;k integer;pings jsonb:='[]';my_fix timestamptz;my_out timestamptz;
begin
 select p into mine from jsonb_array_elements(r.players) p where p->>'id'=me;
 hunting:=r.phase='live' and clock_timestamp()>=r.hunt_at;
 -- A caught robber hunts with the cops when recruiting is on.
 my_role:=case when mine is null or r.phase='lobby' then null when mine->>'role'='cop' or (r.recruit and mine->>'caught_at' is not null) then 'cop' when mine->>'caught_at' is not null then 'caught' else 'robber' end;
 if hunting then
   k:=floor(extract(epoch from clock_timestamp()-r.hunt_at)/r.ping_every)::int;
   if my_role='cop' then
     -- The fix that was newest when the ping fired: the saved one, or the latest if nothing has arrived since.
     select coalesce(jsonb_agg(jsonb_build_object('id',p->>'id',
       'lat',case when x.ping_no=k then x.ping_lat else x.lat end,'lng',case when x.ping_no=k then x.ping_lng else x.lng end,
       'accuracy',case when x.ping_no=k then x.ping_accuracy else x.accuracy end,'seen_at',case when x.ping_no=k then x.ping_reported_at else x.reported_at end)),'[]')
     into pings from jsonb_array_elements(r.players) p left join private.chase_positions x on x.event_id=r.event_id and x.user_id::text=p->>'id'
     where p->>'role'='robber' and p->>'caught_at' is null;
   end if;
 end if;
 if r.phase='live' and my_role in ('robber','cop') then select reported_at,out_since into my_fix,my_out from private.chase_positions where event_id=r.event_id and user_id::text=me;end if;
 return jsonb_build_object('id',r.id,'host',r.host,'phase',r.phase,'head_start',r.head_start,'ping_every',r.ping_every,'duration',r.duration,'cops',r.cops,'recruit',r.recruit,
  'players',r.players,'started_at',r.started_at,'hunt_at',r.hunt_at,'ends_at',r.ends_at,'ended_at',r.ended_at,'outcome',r.outcome,'version',r.version,
  'can_takeover',r.host_seen<clock_timestamp()-interval '90 seconds','role',my_role,'ping_no',k,
  'ping_at',case when hunting then r.hunt_at+make_interval(secs=>k*r.ping_every) end,
  'next_ping_at',case when hunting then r.hunt_at+make_interval(secs=>(k+1)*r.ping_every) end,'pings',pings,'reported_at',my_fix,
  'boundary',r.boundary,'out_since',case when my_role='robber' then my_out end);
end $$;

create or replace function private.chase_settle(target_event_id uuid) returns void language plpgsql set search_path='' as $$
declare r private.chase_rooms;
begin
 select * into r from private.chase_rooms where event_id=target_event_id and phase='live' and ends_at<=clock_timestamp() for update;
 if r.id is null then return;end if;
 update private.chase_rooms set phase='finished',outcome='robbers',ended_at=ends_at,version=version+1,updated_at=clock_timestamp() where event_id=target_event_id;
 perform private.chase_clear(target_event_id);
 insert into public.party_game_signals as g(event_id,version) values(target_event_id,r.version+1) on conflict(event_id) do update set version=g.version+1;
end $$;

create or replace function private.chase_action(target_event_id uuid,operation text,payload jsonb default '{}') returns jsonb language plpgsql security definer set search_path='' as $$
declare r private.chase_rooms;me uuid:=auth.uid();player jsonb;target text;host_action boolean;playing boolean;n integer;k integer;lat double precision;lng double precision;acc real;free integer;by_id text;
 robber boolean;hunter boolean;outside boolean:=false;since timestamptz;expel boolean:=false;alerted timestamptz;at_lat double precision;at_lng double precision;
begin
 if me is null or not private.is_event_member(target_event_id) then raise exception 'Join this event to play';end if;
 if operation='report' then
   -- Hot path: no event lock, no version bump, nobody else is told (unless the report ends in a boundary catch).
   select * into r from private.chase_rooms where event_id=target_event_id and phase='live' and ends_at>clock_timestamp();
   if r.id is null or r.id::text is distinct from payload->>'id' then return private.chase_snapshot(target_event_id);end if;
   select p into player from jsonb_array_elements(r.players) p where p->>'id'=me::text;
   robber:=coalesce(player->>'role'='robber' and player->>'caught_at' is null,false);
   hunter:=coalesce(player->>'role'='cop' or (r.recruit and player->>'role'='robber' and player->>'caught_at' is not null),false);
   if not (robber or hunter) then return private.chase_snapshot(target_event_id);end if;
   lat:=(payload->>'lat')::double precision;lng:=(payload->>'lng')::double precision;acc:=least(greatest(coalesce((payload->>'accuracy')::real,0),0),100000);
   if lat is null or lng is null or lat not between -90 and 90 or lng not between -180 and 180 then raise exception 'That location is not valid';end if;
   at_lat:=lat;at_lng:=lng;
   k:=case when clock_timestamp()>=r.hunt_at then floor(extract(epoch from clock_timestamp()-r.hunt_at)/r.ping_every)::int else -1 end;
   -- Only free robbers are held to the boundary. A fix is given the benefit of its own uncertainty, up to 25 m.
   if robber and coalesce((r.boundary->>'radius')::int,0)>0 then
     outside:=private.chase_metres((r.boundary->>'lat')::double precision,(r.boundary->>'lng')::double precision,lat,lng)-least(acc,25)>(r.boundary->>'radius')::int;
     if outside then
       select x.out_since into since from private.chase_positions x where x.event_id=target_event_id and x.user_id=me;
       expel:=since is not null and clock_timestamp()-since>=interval '20 seconds';
     end if;
   end if;
   if expel then
     -- Still outside after the 20 seconds of grace. The room is locked before anything else so this cannot cross a catch.
     select * into r from private.chase_rooms where event_id=target_event_id and id=r.id and phase='live' for update;
     if r.id is not null and exists(select 1 from jsonb_array_elements(r.players) p where p->>'id'=me::text and p->>'role'='robber' and p->>'caught_at' is null) then
       select jsonb_agg(case when p->>'id'=me::text then p||jsonb_build_object('caught_at',clock_timestamp(),'caught_by',null,'out',true) else p end order by o) into r.players from jsonb_array_elements(r.players) with ordinality x(p,o);
       delete from private.chase_positions where event_id=target_event_id and user_id=me;
       select count(*) into free from jsonb_array_elements(r.players) p where p->>'role'='robber' and p->>'caught_at' is null;
       if free=0 then r.phase:='finished';r.outcome:='cops';r.ended_at:=clock_timestamp();perform private.chase_clear(target_event_id);end if;
       update private.chase_rooms set players=r.players,phase=r.phase,outcome=r.outcome,ended_at=r.ended_at,version=r.version+1,updated_at=clock_timestamp() where event_id=target_event_id;
       insert into public.party_game_signals as g(event_id,version) values(target_event_id,r.version+1) on conflict(event_id) do update set version=g.version+1;
       perform private.chase_push(me,target_event_id,'Out of bounds','You were outside the play area for 20 seconds. You’re caught.','chase-out:'||r.id||':'||me);
     end if;
     return private.chase_snapshot(target_event_id);
   end if;
   insert into private.chase_positions as x(event_id,user_id,lat,lng,accuracy,reported_at,out_since) values(target_event_id,me,lat,lng,acc,clock_timestamp(),case when outside then clock_timestamp() end)
   on conflict(event_id,user_id) do update set
     -- First fix after a ping fires: what the cops see is the fix from just before it.
     ping_lat=case when x.ping_no<k then x.lat else x.ping_lat end,ping_lng=case when x.ping_no<k then x.lng else x.ping_lng end,
     ping_accuracy=case when x.ping_no<k then x.accuracy else x.ping_accuracy end,ping_reported_at=case when x.ping_no<k then x.reported_at else x.ping_reported_at end,
     ping_no=greatest(x.ping_no,k),lat=excluded.lat,lng=excluded.lng,accuracy=excluded.accuracy,reported_at=excluded.reported_at,
     out_since=case when outside then coalesce(x.out_since,excluded.out_since) end
   returning x.near_alert_at into alerted;
   -- A cop is close: told to the robber on the robber's own report, at most once every three minutes.
   if robber and k>=0 and acc<=60 and (alerted is null or alerted<clock_timestamp()-interval '3 minutes') and exists(
     select 1 from private.chase_positions x join jsonb_array_elements(r.players) p on p->>'id'=x.user_id::text
     where x.event_id=target_event_id and x.user_id<>me and (p->>'role'='cop' or (r.recruit and p->>'caught_at' is not null))
       and x.reported_at>clock_timestamp()-interval '45 seconds' and coalesce(x.accuracy,0)<=60 and private.chase_metres(at_lat,at_lng,x.lat,x.lng)<=100) then
     update private.chase_positions set near_alert_at=clock_timestamp() where event_id=target_event_id and user_id=me;
     perform private.chase_push(me,target_event_id,'A cop is close','One of them is within 100 metres of you. Move.','chase-near:'||r.id||':'||me||':'||floor(extract(epoch from clock_timestamp()))::bigint);
   end if;
   return private.chase_snapshot(target_event_id);
 end if;
 -- Serializes creation and every other action.
 perform 1 from public.events where id=target_event_id and status in ('live','upcoming') for update;
 if not found then raise exception 'This event has ended';end if;
 perform private.chase_settle(target_event_id);
 select * into r from private.chase_rooms where event_id=target_event_id for update;
 select jsonb_build_object('id',me,'name',left(ep.name,24),'avatar',p.avatar_url,'role',null,'caught_at',null,'caught_by',null) into player from public.event_people ep left join public.profiles p on p.id=ep.user_id where ep.event_id=target_event_id and ep.user_id=me order by ep.created_at limit 1;
 if operation='create' then
   if r.id is not null and r.phase<>'finished' and r.updated_at>now()-interval '12 hours' then return private.chase_snapshot(target_event_id);end if;
   delete from private.chase_rooms where event_id=target_event_id;
   insert into private.chase_rooms(event_id,host,head_start,ping_every,duration,cops,recruit,boundary,players)
   values(target_event_id,me,coalesce((payload->>'head_start')::int,300),coalesce((payload->>'ping_every')::int,300),coalesce((payload->>'duration')::int,1800),coalesce((payload->>'cops')::int,1),coalesce((payload->>'recruit')::boolean,true),private.chase_boundary(payload->'boundary'),jsonb_build_array(player)) returning * into r;
 else
   if r.id is null or r.id::text is distinct from payload->>'id' then raise exception 'The game changed. Refresh and try again';end if;
   host_action:=r.host=me;playing:=exists(select 1 from jsonb_array_elements(r.players) p where p->>'id'=me::text);
   if operation='join' then
     if r.phase<>'lobby' then raise exception 'This chase has started. Join the next one';end if;
     if not playing then
       if jsonb_array_length(r.players)>=24 then raise exception 'This chase is full (24 players)';end if;
       r.players:=r.players||jsonb_build_array(player);
     end if;
   elsif operation='leave' or operation='remove' then
     if r.phase<>'lobby' then raise exception 'The player list is locked for this chase';end if;
     target:=case when operation='leave' then me::text else payload->>'player' end;
     if operation='remove' and not host_action then raise exception 'Only the game host can remove players';end if;
     select coalesce(jsonb_agg(p order by o),'[]') into r.players from jsonb_array_elements(r.players) with ordinality x(p,o) where p->>'id'<>target;
     if jsonb_array_length(r.players)=0 then r.phase:='finished';r.outcome:='ended';r.ended_at:=clock_timestamp();elsif target=r.host::text then r.host:=(r.players->0->>'id')::uuid;r.host_seen:=clock_timestamp();end if;
   elsif operation='settings' then
     if not host_action or r.phase<>'lobby' then raise exception 'Only the host can change the rules before the chase starts';end if;
     r.head_start:=coalesce((payload->>'head_start')::int,r.head_start);r.ping_every:=coalesce((payload->>'ping_every')::int,r.ping_every);r.duration:=coalesce((payload->>'duration')::int,r.duration);
     r.cops:=coalesce((payload->>'cops')::int,r.cops);r.recruit:=coalesce((payload->>'recruit')::boolean,r.recruit);
     if payload ? 'boundary' then r.boundary:=private.chase_boundary(payload->'boundary');end if;
   elsif operation='takeover' then
     if r.host_seen>clock_timestamp()-interval '90 seconds' then raise exception 'The game host is still connected';end if;
     if not playing then raise exception 'Only a player can take over';end if;
     r.host:=me;r.host_seen:=clock_timestamp();
   elsif operation='end' then
     if not host_action and not exists(select 1 from public.events e where e.id=target_event_id and e.owner_id=me) and not exists(select 1 from public.event_people ep where ep.event_id=target_event_id and ep.user_id=me and ep.role='host') then raise exception 'Only the game host or event hosts can end this chase';end if;
     if r.phase<>'finished' then r.phase:='finished';r.outcome:='ended';r.ended_at:=clock_timestamp();end if;
   elsif operation='start' then
     if not host_action then raise exception 'Only the game host can start the chase';end if;
     if r.phase<>'lobby' then return private.chase_snapshot(target_event_id);end if;
     -- People who left the event are not dealt in.
     select coalesce(jsonb_agg(p order by o),'[]') into r.players from jsonb_array_elements(r.players) with ordinality x(p,o) where exists(select 1 from public.event_people ep where ep.event_id=target_event_id and ep.user_id::text=p->>'id');
     n:=jsonb_array_length(r.players);
     if n<2 then raise exception 'At least 2 event members must be playing';end if;
     -- Badges are dealt at random; there is always at least one robber.
     select jsonb_agg(d.p||jsonb_build_object('role',case when d.seat<=least(r.cops,n-1) then 'cop' else 'robber' end,'caught_at',null,'caught_by',null) order by d.o) into r.players
     from (select p,o,row_number() over(order by random()) seat from jsonb_array_elements(r.players) with ordinality x(p,o)) d;
     r.phase:='live';r.started_at:=clock_timestamp();r.hunt_at:=r.started_at+make_interval(secs=>r.head_start);r.ends_at:=r.hunt_at+make_interval(secs=>r.duration);r.ended_at:=null;r.outcome:=null;
     perform private.chase_clear(target_event_id);
     -- Queued now, sent the moment the head start ends, even to a phone that is locked in a pocket.
     perform private.chase_push((p->>'id')::uuid,target_event_id,
       case when p->>'role'='cop' then 'You’re released' else 'The cops are coming' end,
       case when p->>'role'='cop' then 'The head start is over. Open drink2 to see where the robbers are.' else 'The head start is over and they can see where you are. Keep moving.' end,
       'chase-release:'||r.id||':'||(p->>'id'),r.hunt_at)
     from jsonb_array_elements(r.players) p;
   elsif operation='caught' or operation='release' then
     if r.phase<>'live' then return private.chase_snapshot(target_event_id);end if;
     if not playing then raise exception 'Join the game first';end if;
     select p into player from jsonb_array_elements(r.players) p where p->>'id'=me::text;
     if operation='release' then
       if not host_action then raise exception 'Only the game host can undo a catch';end if;
       target:=payload->>'player';by_id:=null;
       if not exists(select 1 from jsonb_array_elements(r.players) p where p->>'id'=target and p->>'role'='robber' and p->>'caught_at' is not null) then return private.chase_snapshot(target_event_id);end if;
     else
       if clock_timestamp()<r.hunt_at then raise exception 'The cops are not out yet';end if;
       if player->>'role'='robber' and player->>'caught_at' is null then
         -- A robber turning themselves in may name the cop who got them.
         target:=me::text;by_id:=payload->>'player';
         if by_id is not null and not exists(select 1 from jsonb_array_elements(r.players) p where p->>'id'=by_id and (p->>'role'='cop' or p->>'caught_at' is not null)) then by_id:=null;end if;
       else
         if not (player->>'role'='cop' or r.recruit) then raise exception 'Only cops can make a catch';end if;
         target:=payload->>'player';by_id:=me::text;
       end if;
       if not exists(select 1 from jsonb_array_elements(r.players) p where p->>'id'=target and p->>'role'='robber' and p->>'caught_at' is null) then return private.chase_snapshot(target_event_id);end if;
     end if;
     select jsonb_agg(case when p->>'id'=target then (p-'out')||jsonb_build_object('caught_at',case when operation='caught' then clock_timestamp() end,'caught_by',by_id) else p end order by o) into r.players from jsonb_array_elements(r.players) with ordinality x(p,o);
     delete from private.chase_positions where event_id=target_event_id and user_id::text=target;
     select count(*) into free from jsonb_array_elements(r.players) p where p->>'role'='robber' and p->>'caught_at' is null;
     if free=0 then r.phase:='finished';r.outcome:='cops';r.ended_at:=clock_timestamp();end if;
   else raise exception 'Unknown game action';end if;
   if r.phase='finished' then perform private.chase_clear(target_event_id);end if;
   r.version:=r.version+1;r.updated_at:=clock_timestamp();if r.host=me then r.host_seen:=clock_timestamp();end if;
   update private.chase_rooms set host=r.host,phase=r.phase,head_start=r.head_start,ping_every=r.ping_every,duration=r.duration,cops=r.cops,recruit=r.recruit,boundary=r.boundary,players=r.players,started_at=r.started_at,hunt_at=r.hunt_at,ends_at=r.ends_at,ended_at=r.ended_at,outcome=r.outcome,version=r.version,updated_at=r.updated_at,host_seen=r.host_seen where event_id=target_event_id;
 end if;
 insert into public.party_game_signals as g(event_id,version) values(target_event_id,r.version) on conflict(event_id) do update set version=g.version+1;
 return private.chase_snapshot(target_event_id);
end $$;

revoke all on function private.chase_metres(double precision,double precision,double precision,double precision),private.chase_boundary(jsonb),private.chase_push(uuid,uuid,text,text,text,timestamptz),private.chase_clear(uuid) from public,anon,authenticated;
