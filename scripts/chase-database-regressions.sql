-- Cops & Robbers chase. Run inside BEGIN / ROLLBACK. No fixture survives the transaction.
do $$
declare a uuid:=gen_random_uuid();b uuid:=gen_random_uuid();c uuid:=gen_random_uuid();e uuid;s jsonb;rid text;bad boolean;cop uuid;r1 uuid;r2 uuid;
begin
 insert into auth.users(id,email,raw_user_meta_data) values(a,a||'@game-qa.invalid','{"display_name":"Game A"}'),(b,b||'@game-qa.invalid','{"display_name":"Game B"}'),(c,c||'@game-qa.invalid','{"display_name":"Game C"}');
 insert into public.profiles(id,handle,display_name) values(a,'qa_'||substr(replace(a::text,'-',''),1,16),'Game A'),(b,'qa_'||substr(replace(b::text,'-',''),1,16),'Game B'),(c,'qa_'||substr(replace(c::text,'-',''),1,16),'Game C') on conflict(id) do nothing;
 perform set_config('request.jwt.claim.sub',a::text,true);set local role authenticated;
 select id into e from public.create_event_atomic('Chase QA','party',now()+interval '5 minutes','private','host',jsonb_build_array(jsonb_build_object('user_id',b,'name','Game B','role','guest'),jsonb_build_object('user_id',c,'name','Game C','role','guest')),'Pacific/Auckland');
 assert not has_table_privilege('authenticated','private.chase_positions','SELECT') and not has_table_privilege('authenticated','private.chase_rooms','SELECT'),'rooms and positions are private';
 s:=public.chase_action(e,'create',jsonb_build_object('head_start',60,'ping_every',60,'duration',900,'cops',1,'recruit',true));rid:=s->'room'->>'id';
 assert s->'room'->>'phase'='lobby' and jsonb_array_length(s->'room'->'players')=1 and s->'room'->>'role' is null,'the host opens a lobby';
 bad:=false;begin perform public.chase_action(e,'start',jsonb_build_object('id',rid));exception when others then bad:=true;end;assert bad,'a chase needs two players';
 perform set_config('request.jwt.claim.sub',b::text,true);perform public.chase_action(e,'join',jsonb_build_object('id',rid));
 bad:=false;begin perform public.chase_action(e,'start',jsonb_build_object('id',rid));exception when others then bad:=true;end;assert bad,'only the host starts';
 perform set_config('request.jwt.claim.sub',c::text,true);perform public.chase_action(e,'join',jsonb_build_object('id',rid));
 perform set_config('request.jwt.claim.sub',a::text,true);s:=public.chase_action(e,'settings',jsonb_build_object('id',rid,'cops',8));
 s:=public.chase_action(e,'start',jsonb_build_object('id',rid));
 assert s->'room'->>'phase'='live' and (select count(*) from jsonb_array_elements(s->'room'->'players') p where p->>'role'='cop')=2 and (select count(*) from jsonb_array_elements(s->'room'->'players') p where p->>'role'='robber')=1,'there is always a robber';
 perform public.chase_action(e,'end',jsonb_build_object('id',rid));
 s:=public.chase_action(e,'create',jsonb_build_object('head_start',60,'ping_every',60,'duration',900,'cops',1,'recruit',true));rid:=s->'room'->>'id';
 perform set_config('request.jwt.claim.sub',b::text,true);perform public.chase_action(e,'join',jsonb_build_object('id',rid));
 perform set_config('request.jwt.claim.sub',c::text,true);perform public.chase_action(e,'join',jsonb_build_object('id',rid));
 perform set_config('request.jwt.claim.sub',a::text,true);s:=public.chase_action(e,'start',jsonb_build_object('id',rid));
 select (p->>'id')::uuid into cop from jsonb_array_elements(s->'room'->'players') p where p->>'role'='cop';
 select (p->>'id')::uuid into r1 from jsonb_array_elements(s->'room'->'players') p where p->>'role'='robber' order by p->>'id' limit 1;
 select (p->>'id')::uuid into r2 from jsonb_array_elements(s->'room'->'players') p where p->>'role'='robber' order by p->>'id' desc limit 1;
 assert cop is not null and r1<>r2,'one cop, two robbers';
 -- Head start: robbers report, cops see nothing and cannot catch.
 perform set_config('request.jwt.claim.sub',r1::text,true);s:=public.chase_action(e,'report',jsonb_build_object('id',rid,'lat',10,'lng',20,'accuracy',8));
 assert s->'room'->>'role'='robber' and s->'room'->'pings'='[]'::jsonb and s->'room'->>'reported_at' is not null and s->'room'->>'ping_no' is null,'a robber sees no pings';
 bad:=false;begin perform public.chase_action(e,'report',jsonb_build_object('id',rid,'lat',91,'lng',20));exception when others then bad:=sqlerrm='That location is not valid';end;assert bad,'impossible coordinates are refused';
 perform set_config('request.jwt.claim.sub',cop::text,true);s:=public.chase_action(e,'report',jsonb_build_object('id',rid,'lat',1,'lng',1));
 assert s->'room'->>'role'='cop' and s->'room'->'pings'='[]'::jsonb,'cops see nothing during the head start';
 bad:=false;begin perform public.chase_action(e,'caught',jsonb_build_object('id',rid,'player',r1));exception when others then bad:=sqlerrm='The cops are not out yet';end;assert bad,'no catches during the head start';
 s:=public.chase_snapshot(e);assert s->'room'->'pings'='[]'::jsonb and s::text not like '%"lat"%','a cop''s own location is stored for alerts but never sent to anyone';
 reset role;assert (select count(*) from private.chase_positions where event_id=e)=2,'cops report too';delete from private.chase_positions where event_id=e and user_id=cop;
 -- The head start ends: ping 0 shows the fix from before it fired.
 update private.chase_rooms set started_at=started_at-interval '70 seconds',hunt_at=hunt_at-interval '70 seconds',ends_at=ends_at-interval '70 seconds' where event_id=e;
 update private.chase_positions set reported_at=reported_at-interval '70 seconds' where event_id=e;
 set local role authenticated;s:=public.chase_snapshot(e);
 assert (s->'room'->>'ping_no')::int=0 and jsonb_array_length(s->'room'->'pings')=2,'both free robbers are listed at ping 0';
 assert (select (p->>'lat')::int from jsonb_array_elements(s->'room'->'pings') p where p->>'id'=r1::text)=10 and (select p->>'lat' from jsonb_array_elements(s->'room'->'pings') p where p->>'id'=r2::text) is null,'a silent robber shows as no signal';
 perform set_config('request.jwt.claim.sub',r1::text,true);perform public.chase_action(e,'report',jsonb_build_object('id',rid,'lat',11,'lng',21,'accuracy',8));
 perform public.chase_action(e,'report',jsonb_build_object('id',rid,'lat',12,'lng',22,'accuracy',8));
 perform set_config('request.jwt.claim.sub',cop::text,true);s:=public.chase_snapshot(e);
 assert (select (p->>'lat')::int from jsonb_array_elements(s->'room'->'pings') p where p->>'id'=r1::text)=10,'moving after a ping does not update what the cops see';
 -- The next ping fires with no new report: the newest earlier fix is revealed.
 reset role;update private.chase_rooms set started_at=started_at-interval '60 seconds',hunt_at=hunt_at-interval '60 seconds',ends_at=ends_at-interval '60 seconds' where event_id=e;
 update private.chase_positions set reported_at=reported_at-interval '60 seconds',ping_reported_at=ping_reported_at-interval '60 seconds' where event_id=e;
 set local role authenticated;s:=public.chase_snapshot(e);
 assert (s->'room'->>'ping_no')::int=1 and (select (p->>'lat')::int from jsonb_array_elements(s->'room'->'pings') p where p->>'id'=r1::text)=12,'each ping reveals the position at that moment';
 perform set_config('request.jwt.claim.sub',r1::text,true);perform public.chase_action(e,'report',jsonb_build_object('id',rid,'lat',13,'lng',23));
 perform set_config('request.jwt.claim.sub',cop::text,true);s:=public.chase_snapshot(e);
 assert (select (p->>'lat')::int from jsonb_array_elements(s->'room'->'pings') p where p->>'id'=r1::text)=12,'the revealed ping holds until the next one';
 -- Catches.
 perform set_config('request.jwt.claim.sub',r2::text,true);
 bad:=false;begin perform public.chase_action(e,'caught',jsonb_build_object('id',rid,'player',r1));exception when others then bad:=true;end;
 s:=public.chase_snapshot(e);assert (select p->>'caught_at' from jsonb_array_elements(s->'room'->'players') p where p->>'id'=r1::text) is null,'a free robber cannot arrest another robber';
 reset role;update private.chase_rooms set players=(select jsonb_agg(p||jsonb_build_object('caught_at',null,'caught_by',null)) from jsonb_array_elements(players) p) where event_id=e;set local role authenticated;
 perform set_config('request.jwt.claim.sub',cop::text,true);s:=public.chase_action(e,'caught',jsonb_build_object('id',rid,'player',r1));
 assert s->'room'->>'phase'='live' and (select p->>'caught_by' from jsonb_array_elements(s->'room'->'players') p where p->>'id'=r1::text)=cop::text,'the cop is credited';
 reset role;assert not exists(select 1 from private.chase_positions where event_id=e and user_id=r1),'a caught robber''s location is deleted';set local role authenticated;
 perform set_config('request.jwt.claim.sub',r1::text,true);s:=public.chase_snapshot(e);
 assert s->'room'->>'role'='cop' and jsonb_array_length(s->'room'->'pings')=1,'a caught robber joins the hunt';
 perform set_config('request.jwt.claim.sub',a::text,true);s:=public.chase_action(e,'release',jsonb_build_object('id',rid,'player',r1));
 assert (select p->>'caught_at' from jsonb_array_elements(s->'room'->'players') p where p->>'id'=r1::text) is null,'the host can undo a mistaken catch';
 perform set_config('request.jwt.claim.sub',cop::text,true);perform public.chase_action(e,'caught',jsonb_build_object('id',rid,'player',r1));
 perform set_config('request.jwt.claim.sub',r2::text,true);s:=public.chase_action(e,'caught',jsonb_build_object('id',rid,'player',r1));
 assert s->'room'->>'phase'='finished' and s->'room'->>'outcome'='cops' and (select p->>'caught_by' from jsonb_array_elements(s->'room'->'players') p where p->>'id'=r2::text)=r1::text,'the last catch ends the chase for the cops';
 reset role;assert not exists(select 1 from private.chase_positions where event_id=e),'no location outlives the chase';set local role authenticated;
 -- Running out the clock.
 perform set_config('request.jwt.claim.sub',a::text,true);s:=public.chase_action(e,'create','{}');rid:=s->'room'->>'id';
 assert s->'room'->>'phase'='lobby' and (s->'room'->>'head_start')::int=300,'a finished chase makes way for a new lobby';
 perform set_config('request.jwt.claim.sub',b::text,true);perform public.chase_action(e,'join',jsonb_build_object('id',rid));
 perform set_config('request.jwt.claim.sub',a::text,true);perform public.chase_action(e,'start',jsonb_build_object('id',rid));
 reset role;update private.chase_rooms set hunt_at=clock_timestamp()-interval '31 minutes',ends_at=clock_timestamp()-interval '1 minute' where event_id=e;set local role authenticated;
 perform set_config('request.jwt.claim.sub',b::text,true);s:=public.chase_snapshot(e);
 assert s->'room'->>'phase'='finished' and s->'room'->>'outcome'='robbers','surviving the clock wins it for the robbers';
 -- Boundary, alerts and pushes: one cop, one robber, a 100 m circle around 0,0.
 reset role;insert into public.device_push_tokens(user_id,expo_push_token,platform) values(a,'ExponentPushToken[chaseqa'||substr(a::text,1,8)||']','ios'),(b,'ExponentPushToken[chaseqa'||substr(b::text,1,8)||']','ios');set local role authenticated;
 perform set_config('request.jwt.claim.sub',a::text,true);s:=public.chase_action(e,'create',jsonb_build_object('head_start',60,'ping_every',60,'duration',900));rid:=s->'room'->>'id';
 assert s->'room'->'boundary'='null'::jsonb,'a new lobby has no boundary yet';
 bad:=false;begin perform public.chase_action(e,'settings',jsonb_build_object('id',rid,'boundary',jsonb_build_object('lat',0,'lng',0,'radius',7)));exception when others then bad:=sqlerrm='That boundary is not valid';end;assert bad,'a boundary needs a sensible radius';
 s:=public.chase_action(e,'settings',jsonb_build_object('id',rid,'boundary',jsonb_build_object('lat',0,'lng',0,'radius',100)));
 assert (s->'room'->'boundary'->>'radius')::int=100,'the host draws the boundary in the lobby';
 s:=public.chase_action(e,'settings',jsonb_build_object('id',rid,'cops',1));assert (s->'room'->'boundary'->>'radius')::int=100,'other rule changes leave the boundary alone';
 perform set_config('request.jwt.claim.sub',b::text,true);perform public.chase_action(e,'join',jsonb_build_object('id',rid));
 bad:=false;begin perform public.chase_action(e,'settings',jsonb_build_object('id',rid,'boundary',jsonb_build_object('lat',5,'lng',5,'radius',100)));exception when others then bad:=true;end;assert bad,'only the host moves the boundary';
 perform set_config('request.jwt.claim.sub',a::text,true);s:=public.chase_action(e,'start',jsonb_build_object('id',rid));
 select (p->>'id')::uuid into cop from jsonb_array_elements(s->'room'->'players') p where p->>'role'='cop';
 select (p->>'id')::uuid into r1 from jsonb_array_elements(s->'room'->'players') p where p->>'role'='robber';
 reset role;
 assert (select count(*) from private.drink2_push_jobs j where j.kind='chase-alert' and j.status='pending' and j.payload->'data'->>'eventId'=e::text and j.available_at=(select hunt_at from private.chase_rooms where event_id=e))=2,'the release alert is queued for the end of the head start';
 assert (select j.payload->>'title' from private.drink2_push_jobs j where j.recipient=r1 and j.dedupe_key like 'chase-release:%')='The cops are coming' and private.drink2_notification_allowed(r1,'chase-alert'),'robbers are told the cops are coming';
 update private.chase_rooms set started_at=started_at-interval '70 seconds',hunt_at=hunt_at-interval '70 seconds',ends_at=ends_at-interval '70 seconds' where event_id=e;set local role authenticated;
 -- A cop 33 m away.
 perform set_config('request.jwt.claim.sub',cop::text,true);perform public.chase_action(e,'report',jsonb_build_object('id',rid,'lat',0,'lng',0.0003,'accuracy',6));
 perform set_config('request.jwt.claim.sub',r1::text,true);s:=public.chase_action(e,'report',jsonb_build_object('id',rid,'lat',0,'lng',0,'accuracy',6));
 assert s->'room'->>'out_since' is null and s->'room'->>'role'='robber','inside the boundary is safe';
 perform public.chase_action(e,'report',jsonb_build_object('id',rid,'lat',0,'lng',0.0001,'accuracy',6));
 reset role;assert (select count(*) from private.drink2_push_jobs j where j.recipient=r1 and j.dedupe_key like 'chase-near:%')=1,'a robber is warned once when a cop is close';set local role authenticated;
 -- Out of bounds: 222 m from the centre of a 100 m circle.
 s:=public.chase_action(e,'report',jsonb_build_object('id',rid,'lat',0,'lng',0.002,'accuracy',6));
 assert s->'room'->>'out_since' is not null and s->'room'->>'role'='robber','leaving the boundary starts the clock';
 s:=public.chase_action(e,'report',jsonb_build_object('id',rid,'lat',0,'lng',0.0009,'accuracy',6));
 assert s->'room'->>'out_since' is null,'stepping back inside stops the clock';
 s:=public.chase_action(e,'report',jsonb_build_object('id',rid,'lat',0,'lng',0.00095,'accuracy',40));
 assert s->'room'->>'out_since' is null,'a vague fix near the line gets the benefit of the doubt';
 perform public.chase_action(e,'report',jsonb_build_object('id',rid,'lat',0,'lng',0.002,'accuracy',6));
 s:=public.chase_action(e,'report',jsonb_build_object('id',rid,'lat',0,'lng',0.002,'accuracy',6));
 assert s->'room'->>'role'='robber' and s->'room'->>'phase'='live','the 20 seconds of grace are honoured';
 perform set_config('request.jwt.claim.sub',cop::text,true);perform public.chase_action(e,'report',jsonb_build_object('id',rid,'lat',0,'lng',0.01,'accuracy',6));
 s:=public.chase_snapshot(e);assert s->'room'->>'out_since' is null and s->'room'->>'phase'='live','cops are not held to the boundary';
 reset role;update private.chase_positions set out_since=out_since-interval '21 seconds' where event_id=e and user_id=r1;set local role authenticated;
 perform set_config('request.jwt.claim.sub',r1::text,true);s:=public.chase_action(e,'report',jsonb_build_object('id',rid,'lat',0,'lng',0.002,'accuracy',6));
 assert s->'room'->>'phase'='finished' and s->'room'->>'outcome'='cops' and (select (p->>'out')::boolean and p->>'caught_at' is not null and p->>'caught_by' is null from jsonb_array_elements(s->'room'->'players') p where p->>'id'=r1::text),'20 seconds outside the boundary is a catch';
 reset role;
 assert not exists(select 1 from private.chase_positions where event_id=e),'no location outlives the chase, cops included';
 assert exists(select 1 from private.drink2_push_jobs j where j.recipient=r1 and j.dedupe_key like 'chase-out:%' and j.status='pending'),'the robber is told why they were caught';
 assert not exists(select 1 from private.drink2_push_jobs j where j.dedupe_key like 'chase-release:%' and j.status='pending' and j.payload->'data'->>'eventId'=e::text),'unsent release alerts die with the chase';
end $$;
-- A drawn boundary, the pen, and the robbers' radio.
do $$
declare a uuid:=gen_random_uuid();b uuid:=gen_random_uuid();c uuid:=gen_random_uuid();e uuid;s jsonb;rid text;bad boolean;cop uuid;r1 uuid;r2 uuid;clip text:=repeat('QUJD',100);
 square jsonb:='{"points":[{"lat":0.001,"lng":0.001},{"lat":0.001,"lng":-0.001},{"lat":-0.001,"lng":-0.001},{"lat":-0.001,"lng":0.001}]}';
begin
 insert into auth.users(id,email,raw_user_meta_data) values(a,a||'@game-qa.invalid','{"display_name":"Game A"}'),(b,b||'@game-qa.invalid','{"display_name":"Game B"}'),(c,c||'@game-qa.invalid','{"display_name":"Game C"}');
 insert into public.profiles(id,handle,display_name) values(a,'qa_'||substr(replace(a::text,'-',''),1,16),'Game A'),(b,'qa_'||substr(replace(b::text,'-',''),1,16),'Game B'),(c,'qa_'||substr(replace(c::text,'-',''),1,16),'Game C') on conflict(id) do nothing;
 -- The shape sums on their own: a square about 222 m across, centred on 0,0.
 assert not private.chase_outside(private.chase_boundary(square),0,0,5) and not private.chase_outside(private.chase_boundary(square),0.0009,-0.0009,5),'inside a drawn shape';
 assert private.chase_outside(private.chase_boundary(square),0,0.002,5) and private.chase_outside(private.chase_boundary(square),0.003,0.003,5),'outside a drawn shape';
 assert not private.chase_outside(private.chase_boundary(square),0,0.0011,40) and private.chase_outside(private.chase_boundary(square),0,0.0011,3),'a vague fix near the drawn line gets up to 25 m of doubt';
 assert private.chase_outside('{"lat":0,"lng":0,"radius":100}',0,0.002,6) and not private.chase_outside('{"lat":0,"lng":0,"radius":100}',0,0.0005,6) and not private.chase_outside('{"lat":0,"lng":0,"radius":0}',5,5,6) and not private.chase_outside(null,5,5,6),'circles and no boundary still work';
 assert (private.chase_boundary(square)->>'radius')::int between 150 and 165 and abs((private.chase_boundary(square)->>'lat')::double precision)<1e-9,'a drawn shape carries its centre and reach';
 perform set_config('request.jwt.claim.sub',a::text,true);set local role authenticated;
 select id into e from public.create_event_atomic('Chase QA 2','party',now()+interval '5 minutes','private','host',jsonb_build_array(jsonb_build_object('user_id',b,'name','Game B','role','guest'),jsonb_build_object('user_id',c,'name','Game C','role','guest')),'Pacific/Auckland');
 s:=public.chase_action(e,'create',jsonb_build_object('head_start',60,'ping_every',60,'duration',900));rid:=s->'room'->>'id';
 perform set_config('request.jwt.claim.sub',b::text,true);perform public.chase_action(e,'join',jsonb_build_object('id',rid));
 bad:=false;begin perform public.chase_action(e,'boundary',jsonb_build_object('id',rid,'boundary',square));exception when others then bad:=sqlerrm like 'Only the host or the player drawing%';end;assert bad,'a player without the pen cannot draw';
 perform set_config('request.jwt.claim.sub',c::text,true);perform public.chase_action(e,'join',jsonb_build_object('id',rid));
 perform set_config('request.jwt.claim.sub',a::text,true);s:=public.chase_action(e,'settings',jsonb_build_object('id',rid,'drawer',b));
 assert s->'room'->>'drawer'=b::text,'the host hands the pen to a player';
 perform set_config('request.jwt.claim.sub',b::text,true);
 bad:=false;begin perform public.chase_action(e,'boundary',jsonb_build_object('id',rid,'boundary','{"points":[{"lat":0,"lng":0},{"lat":0,"lng":1}]}'::jsonb));exception when others then bad:=sqlerrm like 'A drawn boundary needs%';end;assert bad,'a shape needs three corners';
 s:=public.chase_action(e,'boundary',jsonb_build_object('id',rid,'boundary',square));
 assert jsonb_array_length(s->'room'->'boundary'->'points')=4 and (s->'room'->'boundary'->>'radius')::int>0,'the player with the pen draws the boundary';
 perform set_config('request.jwt.claim.sub',a::text,true);s:=public.chase_action(e,'settings',jsonb_build_object('id',rid,'drawer',null));
 assert s->'room'->>'drawer' is null and jsonb_array_length(s->'room'->'boundary'->'points')=4,'the host takes the pen back and the drawing stays';
 s:=public.chase_action(e,'settings',jsonb_build_object('id',rid,'drawer',c));perform set_config('request.jwt.claim.sub',c::text,true);s:=public.chase_action(e,'leave',jsonb_build_object('id',rid));
 assert s->'room'->>'drawer' is null,'the pen does not leave with a player';perform public.chase_action(e,'join',jsonb_build_object('id',rid));
 perform set_config('request.jwt.claim.sub',a::text,true);s:=public.chase_action(e,'start',jsonb_build_object('id',rid));
 select (p->>'id')::uuid into cop from jsonb_array_elements(s->'room'->'players') p where p->>'role'='cop';
 select (p->>'id')::uuid into r1 from jsonb_array_elements(s->'room'->'players') p where p->>'role'='robber' order by p->>'id' limit 1;
 select (p->>'id')::uuid into r2 from jsonb_array_elements(s->'room'->'players') p where p->>'role'='robber' order by p->>'id' desc limit 1;
 bad:=false;begin perform public.chase_action(e,'boundary',jsonb_build_object('id',rid,'boundary',square));exception when others then bad:=true;end;assert bad,'the boundary is fixed once the chase starts';
 -- The radio.
 perform set_config('request.jwt.claim.sub',r2::text,true);s:=public.chase_radio(e,rid::uuid);
 assert (s->>'open')::boolean and (s->>'last')::bigint=0 and s->'clips'='[]'::jsonb,'a robber tunes in to an empty channel';
 perform set_config('request.jwt.claim.sub',r1::text,true);s:=public.chase_radio(e,rid::uuid,0,clip,2.5);
 assert (s->>'open')::boolean and s->'clips'='[]'::jsonb and (s->>'last')::bigint>0,'a robber never hears their own message back';
 bad:=false;begin perform public.chase_radio(e,rid::uuid,0,'not base64 !!'||repeat('x',300),1);exception when others then bad:=sqlerrm='That message could not be sent';end;assert bad,'only audio is accepted';
 perform set_config('request.jwt.claim.sub',r2::text,true);s:=public.chase_radio(e,rid::uuid,0);
 assert jsonb_array_length(s->'clips')=1 and s->'clips'->0->>'from'=r1::text and s->'clips'->0->>'audio'=clip,'the other robber hears it';
 s:=public.chase_radio(e,rid::uuid,(s->>'last')::bigint);assert s->'clips'='[]'::jsonb,'each message is heard once';
 s:=public.chase_radio(e,rid::uuid);assert s->'clips'='[]'::jsonb,'tuning in late does not replay old messages';
 perform set_config('request.jwt.claim.sub',cop::text,true);s:=public.chase_radio(e,rid::uuid,0);
 assert (s->>'open')::boolean and s->>'team'='cop' and s->'clips'='[]'::jsonb,'the police channel never carries the robbers';
 s:=public.chase_radio(e,rid::uuid,0,repeat('WFla',100),1);
 perform set_config('request.jwt.claim.sub',r2::text,true);s:=public.chase_radio(e,rid::uuid,0);
 assert s->>'team'='robber' and jsonb_array_length(s->'clips')=1 and s->'clips'->0->>'from'=r1::text,'the robbers never hear the police';
 -- Leaving a drawn boundary is still a catch.
 reset role;update private.chase_rooms set started_at=started_at-interval '70 seconds',hunt_at=hunt_at-interval '70 seconds',ends_at=ends_at-interval '70 seconds' where event_id=e;set local role authenticated;
 perform set_config('request.jwt.claim.sub',r1::text,true);s:=public.chase_action(e,'report',jsonb_build_object('id',rid,'lat',0,'lng',0,'accuracy',5));assert s->'room'->>'out_since' is null,'inside the drawing';
 s:=public.chase_action(e,'report',jsonb_build_object('id',rid,'lat',0,'lng',0.003,'accuracy',5));assert s->'room'->>'out_since' is not null,'outside the drawing starts the clock';
 reset role;update private.chase_positions set out_since=out_since-interval '21 seconds' where event_id=e and user_id=r1;set local role authenticated;
 s:=public.chase_action(e,'report',jsonb_build_object('id',rid,'lat',0,'lng',0.003,'accuracy',5));
 assert (select (p->>'out')::boolean from jsonb_array_elements(s->'room'->'players') p where p->>'id'=r1::text) and s->'room'->>'role'='cop','20 seconds outside the drawing is a catch';
 s:=public.chase_radio(e,rid::uuid,0);
 assert s->>'team'='cop' and jsonb_array_length(s->'clips')=1 and s->'clips'->0->>'from'=cop::text and s->'clips'->0->>'audio'=repeat('WFla',100),'a recruited robber switches to the police channel';
 perform set_config('request.jwt.claim.sub',r2::text,true);s:=public.chase_radio(e,rid::uuid,0,clip,1);
 perform set_config('request.jwt.claim.sub',r1::text,true);s:=public.chase_radio(e,rid::uuid,0);
 assert not exists(select 1 from jsonb_array_elements(s->'clips') x where x->>'from'=r2::text),'and stops hearing the robbers';
 perform set_config('request.jwt.claim.sub',a::text,true);perform public.chase_action(e,'end',jsonb_build_object('id',rid));
 reset role;assert not exists(select 1 from private.chase_radio_clips where event_id=e),'no message outlives the chase';
end $$;
-- Robbers seeing the cops, on the cops' own timer.
do $$
declare a uuid:=gen_random_uuid();b uuid:=gen_random_uuid();e uuid;s jsonb;rid text;bad boolean;cop uuid;r1 uuid;
begin
 insert into auth.users(id,email,raw_user_meta_data) values(a,a||'@game-qa.invalid','{"display_name":"Game A"}'),(b,b||'@game-qa.invalid','{"display_name":"Game B"}');
 insert into public.profiles(id,handle,display_name) values(a,'qa_'||substr(replace(a::text,'-',''),1,16),'Game A'),(b,'qa_'||substr(replace(b::text,'-',''),1,16),'Game B') on conflict(id) do nothing;
 perform set_config('request.jwt.claim.sub',a::text,true);set local role authenticated;
 select id into e from public.create_event_atomic('Chase QA 3','party',now()+interval '5 minutes','private','host',jsonb_build_array(jsonb_build_object('user_id',b,'name','Game B','role','guest')),'Pacific/Auckland');
 s:=public.chase_action(e,'create',jsonb_build_object('head_start',60,'ping_every',600,'duration',900));rid:=s->'room'->>'id';
 assert not (s->'room'->>'cop_pings')::boolean and (s->'room'->>'cop_ping_every')::int=300,'cops are hidden unless the host says otherwise';
 bad:=false;begin perform public.chase_action(e,'settings',jsonb_build_object('id',rid,'cop_ping_every',7));exception when others then bad:=true;end;assert bad,'the cops'' timer takes the same choices as the robbers''';
 perform set_config('request.jwt.claim.sub',b::text,true);perform public.chase_action(e,'join',jsonb_build_object('id',rid));
 perform set_config('request.jwt.claim.sub',a::text,true);s:=public.chase_action(e,'start',jsonb_build_object('id',rid));
 select (p->>'id')::uuid into cop from jsonb_array_elements(s->'room'->'players') p where p->>'role'='cop';
 select (p->>'id')::uuid into r1 from jsonb_array_elements(s->'room'->'players') p where p->>'role'='robber';
 reset role;update private.chase_rooms set started_at=started_at-interval '70 seconds',hunt_at=hunt_at-interval '70 seconds',ends_at=ends_at-interval '70 seconds' where event_id=e;set local role authenticated;
 perform set_config('request.jwt.claim.sub',cop::text,true);perform public.chase_action(e,'report',jsonb_build_object('id',rid,'lat',5,'lng',6,'accuracy',9));
 perform set_config('request.jwt.claim.sub',r1::text,true);s:=public.chase_snapshot(e);
 assert s->'room'->'cop_fixes'='[]'::jsonb and s->'room'->>'next_cop_ping_at' is null and s::text not like '%"lat"%','with the setting off the robbers see nothing of the cops';
 -- Switched on (set directly: the rules are fixed once a chase is live).
 reset role;update private.chase_rooms set cop_pings=true,cop_ping_every=60 where event_id=e;set local role authenticated;
 s:=public.chase_snapshot(e);
 assert jsonb_array_length(s->'room'->'cop_fixes')=1 and s->'room'->'cop_fixes'->0->>'id'=cop::text and (s->'room'->'cop_fixes'->0->>'lat')::int=5 and s->'room'->>'next_cop_ping_at' is not null,'the robbers see each cop as of the last cop ping';
 perform set_config('request.jwt.claim.sub',cop::text,true);perform public.chase_action(e,'report',jsonb_build_object('id',rid,'lat',7,'lng',8,'accuracy',9));
 s:=public.chase_snapshot(e);assert s->'room'->'cop_fixes'='[]'::jsonb,'cops are not sent the cops';
 perform set_config('request.jwt.claim.sub',r1::text,true);s:=public.chase_snapshot(e);
 assert (s->'room'->'cop_fixes'->0->>'lat')::int=5,'a cop moving after the ping does not update what the robbers see';
 -- The next cop ping fires a minute later; the robbers' own ten-minute ping has not.
 reset role;update private.chase_rooms set started_at=started_at-interval '60 seconds',hunt_at=hunt_at-interval '60 seconds',ends_at=ends_at-interval '60 seconds' where event_id=e;
 update private.chase_positions set reported_at=reported_at-interval '60 seconds',ping_reported_at=ping_reported_at-interval '60 seconds' where event_id=e;set local role authenticated;
 s:=public.chase_snapshot(e);assert (s->'room'->'cop_fixes'->0->>'lat')::int=7 and (s->'room'->>'ping_no')::int=0,'the cops are revealed on their own timer';
 perform set_config('request.jwt.claim.sub',a::text,true);s:=public.chase_action(e,'end',jsonb_build_object('id',rid));
 s:=public.chase_action(e,'create',jsonb_build_object('cop_pings',true,'cop_ping_every',120));rid:=s->'room'->>'id';
 assert (s->'room'->>'cop_pings')::boolean and (s->'room'->>'cop_ping_every')::int=120,'the setting is chosen when the chase is set up';
 s:=public.chase_action(e,'settings',jsonb_build_object('id',rid,'cop_pings',false));assert not (s->'room'->>'cop_pings')::boolean and (s->'room'->>'cop_ping_every')::int=120,'and can be changed in the lobby';
 reset role;
end $$;
-- The zone: the boundary closes in through the hunt, and the closed line is the one that catches.
do $$
declare a uuid:=gen_random_uuid();b uuid:=gen_random_uuid();e uuid;rid text;s jsonb;r1 uuid;ring jsonb:='{"lat":0,"lng":0,"radius":250}';t timestamptz:=now();path jsonb;z0 jsonb;z1 jsonb;z4 jsonb;moved boolean:=false;
begin
 assert private.chase_zone(ring,null,t,t+interval '1600 seconds',t-interval '5 seconds')=ring and private.chase_zone(ring,null,t,t+interval '1600 seconds',t+interval '100 seconds')=ring,'the zone holds through the head start and the first half-stage';
 assert (private.chase_zone(ring,null,t,t+interval '1600 seconds',t+interval '400 seconds')->>'radius')::int=ceil(250*power(0.05,0.25))::int,'a stage ends on its line';
 assert (private.chase_zone(ring,null,t,t+interval '1600 seconds',t+interval '300 seconds')->>'radius')::int between ceil(250*power(0.05,0.25))::int+1 and 249,'and closes to it through its second half';
 assert (private.chase_zone(ring,null,t,t+interval '1600 seconds',t+interval '9999 seconds')->>'radius')::int=13,'it ends about 25 m across';
 assert jsonb_array_length(private.chase_zone('{"lat":0,"lng":0,"radius":112,"points":[{"lat":0.001,"lng":0},{"lat":-0.001,"lng":0.001},{"lat":-0.001,"lng":-0.001}]}',null,t,t+interval '100 seconds',t+interval '100 seconds')->'points')=3,'a drawn boundary keeps its corners';
 assert private.chase_zone(null,null,t,t,t) is null and private.chase_zone('{"lat":0,"lng":0,"radius":0}',null,t,t+interval '9 seconds',t+interval '5 seconds')->>'radius'='0','no boundary, no zone';
 -- A path: five offsets, each zone inside the one before, the last anywhere inside the boundary.
 for i in 1..30 loop
   path:=private.chase_zone_path(ring);
   assert jsonb_array_length(path)=5 and (path->0->>'lat')::float=0,'a path has a start and four stage ends';
   z4:=private.chase_zone(ring,path,t,t+interval '1600 seconds',t+interval '9999 seconds');
   assert not private.chase_outside(ring,(z4->>'lat')::float,(z4->>'lng')::float,0),'the last zone is inside the boundary';
   moved:=moved or private.chase_metres(0,0,(z4->>'lat')::float,(z4->>'lng')::float)>20;
   for k in 1..4 loop
     z0:=private.chase_zone(ring,path,t,t+interval '1600 seconds',t+make_interval(secs=>(k-1)*400));z1:=private.chase_zone(ring,path,t,t+interval '1600 seconds',t+make_interval(secs=>k*400));
     assert private.chase_metres((z0->>'lat')::float,(z0->>'lng')::float,(z1->>'lat')::float,(z1->>'lng')::float)+(z1->>'radius')::int<=(z0->>'radius')::int+1,'each zone sits inside the one before';
   end loop;
 end loop;
 assert moved,'the zone does not always close on the middle';
 assert private.chase_zone_path('{"lat":0,"lng":0,"radius":0}') is null and private.chase_zone_path(null) is null,'no boundary, no path';
 insert into auth.users(id,email,raw_user_meta_data) values(a,a||'@game-qa.invalid','{"display_name":"Zone A"}'),(b,b||'@game-qa.invalid','{"display_name":"Zone B"}');
 insert into public.profiles(id,handle,display_name) values(a,'qa_'||substr(replace(a::text,'-',''),1,16),'Zone A'),(b,'qa_'||substr(replace(b::text,'-',''),1,16),'Zone B') on conflict(id) do nothing;
 perform set_config('request.jwt.claim.sub',a::text,true);set local role authenticated;
 select id into e from public.create_event_atomic('Zone QA','party',now()+interval '5 minutes','private','host',jsonb_build_array(jsonb_build_object('user_id',b,'name','Zone B','role','guest')),'Pacific/Auckland');
 s:=public.chase_action(e,'create',jsonb_build_object('head_start',60,'ping_every',60,'duration',900,'boundary',ring));rid:=s->'room'->>'id';
 assert (s->'room'->>'zone')::boolean,'the zone is on unless the host says otherwise';
 s:=public.chase_action(e,'settings',jsonb_build_object('id',rid,'zone',false));assert not (s->'room'->>'zone')::boolean,'and can be switched off in the lobby';
 s:=public.chase_action(e,'settings',jsonb_build_object('id',rid,'zone',true));
 perform set_config('request.jwt.claim.sub',b::text,true);perform public.chase_action(e,'join',jsonb_build_object('id',rid));
 perform set_config('request.jwt.claim.sub',a::text,true);s:=public.chase_action(e,'start',jsonb_build_object('id',rid));
 select (p->>'id')::uuid into r1 from jsonb_array_elements(s->'room'->'players') p where p->>'role'='robber';
 assert jsonb_array_length(s->'room'->'zone_path')=5,'the path is picked when the chase starts and sent to the players';
 -- A centred path, so the spots below are inside or out for certain.
 reset role;update private.chase_rooms set zone_path=null where event_id=e;set local role authenticated;
 -- Early in the hunt a robber 200 m out is inside the line.
 reset role;update private.chase_rooms set started_at=started_at-interval '70 seconds',hunt_at=hunt_at-interval '70 seconds',ends_at=ends_at-interval '70 seconds' where event_id=e;set local role authenticated;
 perform set_config('request.jwt.claim.sub',r1::text,true);
 s:=public.chase_action(e,'report',jsonb_build_object('id',rid,'lat',0,'lng',0.0018,'accuracy',5));assert s->'room'->>'out_since' is null,'inside the zone while it is still wide';
 -- Near the end the same spot is well outside it.
 reset role;update private.chase_rooms set started_at=started_at-interval '800 seconds',hunt_at=hunt_at-interval '800 seconds',ends_at=ends_at-interval '800 seconds' where event_id=e;set local role authenticated;
 s:=public.chase_action(e,'report',jsonb_build_object('id',rid,'lat',0,'lng',0.0018,'accuracy',5));assert s->'room'->>'out_since' is not null,'the closed zone starts the 20 seconds';
 -- With the zone off the boundary stays where it was drawn.
 reset role;update private.chase_rooms set zone=false where event_id=e;update private.chase_positions set out_since=null where event_id=e;set local role authenticated;
 s:=public.chase_action(e,'report',jsonb_build_object('id',rid,'lat',0,'lng',0.0018,'accuracy',5));assert s->'room'->>'out_since' is null,'no zone, no closing';
 reset role;
end $$;
select 'CHASE_DATABASE_REGRESSIONS_OK' result;
