-- Heist. Run inside BEGIN / ROLLBACK. No fixture survives the transaction.
do $$
declare a uuid:=gen_random_uuid();b uuid:=gen_random_uuid();c uuid:=gen_random_uuid();e uuid;s jsonb;rid text;bad boolean;
begin
 insert into auth.users(id,email,raw_user_meta_data) values(a,a||'@game-qa.invalid','{"display_name":"Game A"}'),(b,b||'@game-qa.invalid','{"display_name":"Game B"}'),(c,c||'@game-qa.invalid','{"display_name":"Game C"}');
 insert into public.profiles(id,handle,display_name) values(a,'qa_'||substr(replace(a::text,'-',''),1,16),'Game A'),(b,'qa_'||substr(replace(b::text,'-',''),1,16),'Game B'),(c,'qa_'||substr(replace(c::text,'-',''),1,16),'Game C') on conflict(id) do nothing;
 perform set_config('request.jwt.claim.sub',a::text,true);set local role authenticated;
 select id into e from public.create_event_atomic('Heist QA','party',now()+interval '5 minutes','private','host',jsonb_build_array(jsonb_build_object('user_id',b,'name','Game B','role','guest'),jsonb_build_object('user_id',c,'name','Game C','role','guest')),'Pacific/Auckland');
 s:=public.party_action(e,'create',jsonb_build_object('kind','heist','rounds',5));rid:=s->'room'->>'id';
 perform set_config('request.jwt.claim.sub',b::text,true);perform public.party_action(e,'join',jsonb_build_object('id',rid));
 perform set_config('request.jwt.claim.sub',a::text,true);
 bad:=false;begin perform public.party_action(e,'start',jsonb_build_object('id',rid,'round',0));exception when others then bad:=true;end;assert bad,'a heist needs three players';
 perform set_config('request.jwt.claim.sub',c::text,true);perform public.party_action(e,'join',jsonb_build_object('id',rid));
 perform set_config('request.jwt.claim.sub',a::text,true);s:=public.party_action(e,'start',jsonb_build_object('id',rid,'round',0));
 assert s->'room'->>'phase'='vote' and jsonb_array_length(s->'room'->'choices')=4 and s->'room'->>'prompt'<>'','a district with four targets is dealt';
 bad:=false;begin perform public.party_action(e,'answer',jsonb_build_object('id',rid,'round',1,'answer','4'));exception when others then bad:=sqlerrm='Choose a valid target';end;assert bad,'only the four targets are valid';
 bad:=false;begin perform public.party_action(e,'answer',jsonb_build_object('id',rid,'round',1,'answer',b::text));exception when others then bad:=sqlerrm='Choose a valid target';end;assert bad,'players are not targets';
 -- Round 1: A holds the badge and stakes out the top target; B walks into it, C takes the small job.
 s:=public.party_action(e,'answer',jsonb_build_object('id',rid,'round',1,'answer','3'));
 perform set_config('request.jwt.claim.sub',b::text,true);s:=public.party_snapshot(e);
 assert s->'room'->>'mine' is null and s->'room'->'result'='null'::jsonb and s->'room'->'submitted'=jsonb_build_array(a),'a sealed stakeout stays private';
 s:=public.party_action(e,'answer',jsonb_build_object('id',rid,'round',1,'answer','3'));
 perform set_config('request.jwt.claim.sub',c::text,true);s:=public.party_action(e,'answer',jsonb_build_object('id',rid,'round',1,'answer','0'));
 assert s->'room'->>'phase'='reveal','all picks reveal together';
 assert s->'room'->'result'->'cops'=jsonb_build_array(a) and s->'room'->'result'->'guarded'='["3"]'::jsonb,'the first seat holds the badge in round one';
 assert s->'room'->'result'->'gains'=jsonb_build_object(a,4,b,0,c,1),'bust pays the cop, the unguarded job pays the robber';
 assert (select jsonb_agg((p->>'score')::int order by o) from jsonb_array_elements(s->'room'->'players') with ordinality x(p,o))='[4,0,1]'::jsonb,'loot is banked once';
 reset role;assert (select ballots='{}'::jsonb from private.party_rooms where event_id=e),'individual picks erased';set local role authenticated;
 -- Round 2: the badge moves to B. A and C crew up on an unguarded target for the bonus.
 perform set_config('request.jwt.claim.sub',a::text,true);s:=public.party_action(e,'next',jsonb_build_object('id',rid,'round',1));
 assert s->'room'->>'phase'='vote' and (s->'room'->>'round')::int=2,'next night';
 s:=public.party_action(e,'answer',jsonb_build_object('id',rid,'round',2,'answer','2'));
 perform set_config('request.jwt.claim.sub',b::text,true);s:=public.party_action(e,'answer',jsonb_build_object('id',rid,'round',2,'answer','skip'));
 perform set_config('request.jwt.claim.sub',c::text,true);s:=public.party_action(e,'answer',jsonb_build_object('id',rid,'round',2,'answer','2'));
 assert s->'room'->'result'->'cops'=jsonb_build_array(b) and s->'room'->'result'->'guarded'='[]'::jsonb and (s->'room'->'result'->>'skipped')::int=1,'the badge rotates; an off-duty cop guards nothing';
 assert s->'room'->'result'->'gains'=jsonb_build_object(a,4,c,4),'a crew earns the bonus';
 assert (select jsonb_agg((p->>'score')::int order by o) from jsonb_array_elements(s->'room'->'players') with ordinality x(p,o))='[8,0,5]'::jsonb,'scores accumulate';
 perform set_config('request.jwt.claim.sub',a::text,true);perform public.party_action(e,'end',jsonb_build_object('id',rid));
end $$;
select 'PARTY_HEIST_DATABASE_REGRESSIONS_OK' result;
