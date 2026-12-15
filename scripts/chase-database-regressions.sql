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
 reset role;assert (select count(*) from private.chase_positions where event_id=e)=1,'a cop''s location is never stored';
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
 reset role;
end $$;
select 'CHASE_DATABASE_REGRESSIONS_OK' result;
