-- Cops & Robbers chase: a real-world game for an event. Robbers get a head start, then every cop sees each free
-- robber's position as it was at the last ping. Live positions never leave the private schema.
create table private.chase_rooms(
 event_id uuid primary key references public.events(id) on delete cascade,
 id uuid not null default gen_random_uuid(),host uuid not null,
 phase text not null default 'lobby' check(phase in ('lobby','live','finished')),
 head_start integer not null default 300 check(head_start in (60,120,300,600)),
 ping_every integer not null default 300 check(ping_every in (60,120,300,600)),
 duration integer not null default 1800 check(duration in (900,1800,2700,3600)),
 cops integer not null default 1 check(cops between 1 and 8),
 recruit boolean not null default true,
 -- [{id,name,avatar,role,caught_at,caught_by}]; role is null until the game starts.
 players jsonb not null default '[]',
 started_at timestamptz,hunt_at timestamptz,ends_at timestamptz,ended_at timestamptz,outcome text check(outcome in ('cops','robbers','ended')),
 version integer not null default 1,updated_at timestamptz not null default now(),host_seen timestamptz not null default now()
);
-- One row per free robber: the newest fix, and the fix that was current at ping number ping_no.
create table private.chase_positions(
 event_id uuid not null references private.chase_rooms(event_id) on delete cascade,user_id uuid not null,
 lat double precision not null,lng double precision not null,accuracy real,reported_at timestamptz not null,
 ping_lat double precision,ping_lng double precision,ping_accuracy real,ping_reported_at timestamptz,ping_no integer not null default -1,
 primary key(event_id,user_id)
);
alter table private.chase_rooms enable row level security;
alter table private.chase_positions enable row level security;
revoke all on private.chase_rooms,private.chase_positions from public,anon,authenticated;

create function private.chase_view(r private.chase_rooms) returns jsonb language plpgsql stable set search_path='' as $$
declare me text:=auth.uid()::text;mine jsonb;my_role text;hunting boolean;k integer;pings jsonb:='[]';my_fix timestamptz;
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
 if r.phase='live' and my_role='robber' then select reported_at into my_fix from private.chase_positions where event_id=r.event_id and user_id::text=me;end if;
 return jsonb_build_object('id',r.id,'host',r.host,'phase',r.phase,'head_start',r.head_start,'ping_every',r.ping_every,'duration',r.duration,'cops',r.cops,'recruit',r.recruit,
  'players',r.players,'started_at',r.started_at,'hunt_at',r.hunt_at,'ends_at',r.ends_at,'ended_at',r.ended_at,'outcome',r.outcome,'version',r.version,
  'can_takeover',r.host_seen<clock_timestamp()-interval '90 seconds','role',my_role,'ping_no',k,
  'ping_at',case when hunting then r.hunt_at+make_interval(secs=>k*r.ping_every) end,
  'next_ping_at',case when hunting then r.hunt_at+make_interval(secs=>(k+1)*r.ping_every) end,'pings',pings,'reported_at',my_fix);
end $$;

-- A hunt that ran out of time belongs to the robbers. Settled lazily by whoever looks next.
create function private.chase_settle(target_event_id uuid) returns void language plpgsql set search_path='' as $$
declare r private.chase_rooms;
begin
 select * into r from private.chase_rooms where event_id=target_event_id and phase='live' and ends_at<=clock_timestamp() for update;
 if r.id is null then return;end if;
 update private.chase_rooms set phase='finished',outcome='robbers',ended_at=ends_at,version=version+1,updated_at=clock_timestamp() where event_id=target_event_id;
 delete from private.chase_positions where event_id=target_event_id;
 insert into public.party_game_signals as g(event_id,version) values(target_event_id,r.version+1) on conflict(event_id) do update set version=g.version+1;
end $$;

create function private.chase_snapshot(target_event_id uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare r private.chase_rooms;title text;active boolean;
begin
 if auth.uid() is null or not private.is_event_member(target_event_id) then raise exception 'Join this event to play';end if;
 perform private.chase_settle(target_event_id);
 select e.title,e.status in ('live','upcoming') into title,active from public.events e where e.id=target_event_id;
 select * into r from private.chase_rooms where event_id=target_event_id and updated_at>now()-interval '12 hours';
 if r.host=auth.uid() then update private.chase_rooms set host_seen=clock_timestamp() where event_id=target_event_id and id=r.id;end if;
 return jsonb_build_object('user_id',auth.uid(),'title',title,'event_open',active,'server_now',clock_timestamp(),
  'can_manage',exists(select 1 from public.events e where e.id=target_event_id and e.owner_id=auth.uid()) or exists(select 1 from public.event_people ep where ep.event_id=target_event_id and ep.user_id=auth.uid() and ep.role='host'),
  'room',case when r.id is not null and active then private.chase_view(r) else null end);
end $$;

create function private.chase_action(target_event_id uuid,operation text,payload jsonb default '{}') returns jsonb language plpgsql security definer set search_path='' as $$
declare r private.chase_rooms;me uuid:=auth.uid();player jsonb;target text;host_action boolean;playing boolean;n integer;k integer;lat double precision;lng double precision;acc real;free integer;by_id text;
begin
 if me is null or not private.is_event_member(target_event_id) then raise exception 'Join this event to play';end if;
 if operation='report' then
   -- Hot path: no event lock, no version bump, nobody else is told.
   select * into r from private.chase_rooms where event_id=target_event_id and phase='live' and ends_at>clock_timestamp();
   if r.id is not null and r.id::text=payload->>'id' and exists(select 1 from jsonb_array_elements(r.players) p where p->>'id'=me::text and p->>'role'='robber' and p->>'caught_at' is null) then
     lat:=(payload->>'lat')::double precision;lng:=(payload->>'lng')::double precision;acc:=least(greatest(coalesce((payload->>'accuracy')::real,0),0),100000);
     if lat is null or lng is null or lat not between -90 and 90 or lng not between -180 and 180 then raise exception 'That location is not valid';end if;
     k:=case when clock_timestamp()>=r.hunt_at then floor(extract(epoch from clock_timestamp()-r.hunt_at)/r.ping_every)::int else -1 end;
     insert into private.chase_positions as x(event_id,user_id,lat,lng,accuracy,reported_at) values(target_event_id,me,lat,lng,acc,clock_timestamp())
     on conflict(event_id,user_id) do update set
       -- First fix after a ping fires: what the cops see is the fix from just before it.
       ping_lat=case when x.ping_no<k then x.lat else x.ping_lat end,ping_lng=case when x.ping_no<k then x.lng else x.ping_lng end,
       ping_accuracy=case when x.ping_no<k then x.accuracy else x.ping_accuracy end,ping_reported_at=case when x.ping_no<k then x.reported_at else x.ping_reported_at end,
       ping_no=greatest(x.ping_no,k),lat=excluded.lat,lng=excluded.lng,accuracy=excluded.accuracy,reported_at=excluded.reported_at;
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
   insert into private.chase_rooms(event_id,host,head_start,ping_every,duration,cops,recruit,players)
   values(target_event_id,me,coalesce((payload->>'head_start')::int,300),coalesce((payload->>'ping_every')::int,300),coalesce((payload->>'duration')::int,1800),coalesce((payload->>'cops')::int,1),coalesce((payload->>'recruit')::boolean,true),jsonb_build_array(player)) returning * into r;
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
     delete from private.chase_positions where event_id=target_event_id;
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
     select jsonb_agg(case when p->>'id'=target then p||jsonb_build_object('caught_at',case when operation='caught' then clock_timestamp() end,'caught_by',by_id) else p end order by o) into r.players from jsonb_array_elements(r.players) with ordinality x(p,o);
     delete from private.chase_positions where event_id=target_event_id and user_id::text=target;
     select count(*) into free from jsonb_array_elements(r.players) p where p->>'role'='robber' and p->>'caught_at' is null;
     if free=0 then r.phase:='finished';r.outcome:='cops';r.ended_at:=clock_timestamp();end if;
   else raise exception 'Unknown game action';end if;
   if r.phase='finished' then delete from private.chase_positions where event_id=target_event_id;end if;
   r.version:=r.version+1;r.updated_at:=clock_timestamp();if r.host=me then r.host_seen:=clock_timestamp();end if;
   update private.chase_rooms set host=r.host,phase=r.phase,head_start=r.head_start,ping_every=r.ping_every,duration=r.duration,cops=r.cops,recruit=r.recruit,players=r.players,started_at=r.started_at,hunt_at=r.hunt_at,ends_at=r.ends_at,ended_at=r.ended_at,outcome=r.outcome,version=r.version,updated_at=r.updated_at,host_seen=r.host_seen where event_id=target_event_id;
 end if;
 insert into public.party_game_signals as g(event_id,version) values(target_event_id,r.version) on conflict(event_id) do update set version=g.version+1;
 return private.chase_snapshot(target_event_id);
end $$;

create function public.chase_snapshot(target_event_id uuid) returns jsonb language sql security invoker set search_path='' as $$select private.chase_snapshot(target_event_id)$$;
create function public.chase_action(target_event_id uuid,operation text,payload jsonb default '{}') returns jsonb language sql security invoker set search_path='' as $$select private.chase_action(target_event_id,operation,payload)$$;
revoke all on function private.chase_view(private.chase_rooms),private.chase_settle(uuid) from public,anon,authenticated;
revoke all on function private.chase_snapshot(uuid),public.chase_snapshot(uuid),private.chase_action(uuid,text,jsonb),public.chase_action(uuid,text,jsonb) from public,anon;
grant execute on function private.chase_snapshot(uuid),public.chase_snapshot(uuid),private.chase_action(uuid,text,jsonb),public.chase_action(uuid,text,jsonb) to authenticated;
