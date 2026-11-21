-- Run inside BEGIN / ROLLBACK. No fixture survives the transaction.
do $$
declare a uuid:=gen_random_uuid();b uuid:=gen_random_uuid();c uuid:=gen_random_uuid();e uuid;s jsonb;x jsonb;rid text;k text;cur integer;v integer;bad boolean;turn integer;
begin
 insert into auth.users(id,email,raw_user_meta_data) values(a,a||'@game-qa.invalid','{"display_name":"Game A"}'),(b,b||'@game-qa.invalid','{"display_name":"Game B"}'),(c,c||'@game-qa.invalid','{"display_name":"Game C"}');
 insert into public.profiles(id,handle,display_name) values(a,'qa_'||substr(replace(a::text,'-',''),1,16),'Game A'),(b,'qa_'||substr(replace(b::text,'-',''),1,16),'Game B'),(c,'qa_'||substr(replace(c::text,'-',''),1,16),'Game C') on conflict(id) do nothing;
 perform set_config('request.jwt.claim.sub',a::text,true);set local role authenticated;
 select id into e from public.create_event_atomic('Library QA','party',now()+interval '5 minutes','private','host',jsonb_build_array(jsonb_build_object('user_id',b,'name','Game B','role','guest'),jsonb_build_object('user_id',c,'name','Game C','role','guest')),'Pacific/Auckland');
 foreach k in array array['takes','charades','mindmeld'] loop
  bad:=false;begin perform public.party_action(e,'create',jsonb_build_object('kind',k,'rounds',5));exception when others then bad:=sqlerrm='Choose one of the six current games';end;assert bad,'retired game cannot be created';
 end loop;
 foreach k in array array['rather'] loop
  perform set_config('request.jwt.claim.sub',a::text,true);
  s:=public.party_action(e,'create',jsonb_build_object('kind',k,'rounds',5));rid:=s->'room'->>'id';
  perform set_config('request.jwt.claim.sub',b::text,true);perform public.party_action(e,'join',jsonb_build_object('id',rid));
  perform set_config('request.jwt.claim.sub',a::text,true);s:=public.party_action(e,'start',jsonb_build_object('id',rid,'round',0));
  assert jsonb_array_length(s->'room'->'players')=2,'new games support two players';
  if k='rather' then assert jsonb_array_length(s->'room'->'choices')=2,'two options delivered';end if;
  s:=public.party_action(e,'answer',jsonb_build_object('id',rid,'round',1,'answer',case when k='mindmeld' then '  ＡＰＰＬＥ  ' else 'a' end));
  perform set_config('request.jwt.claim.sub',b::text,true);s:=public.party_snapshot(e);
  assert s->'room'->>'mine' is null and s->'room'->'result'='null'::jsonb,'sealed text and choices stay private';
  s:=public.party_action(e,'answer',jsonb_build_object('id',rid,'round',1,'answer',case when k='mindmeld' then 'apple' else 'b' end));
  assert s->'room'->>'phase'='reveal','all answers reveal together';
  if k='mindmeld' then
   assert jsonb_array_length(s->'room'->'result'->'matches')=1,'Unicode NFKC and capitals match';
   assert (select sum((p->>'score')::int) from jsonb_array_elements(s->'room'->'players') p)=2,'one point each for a pair';
  else assert s->'room'->'result'->'counts'='{"a":1,"b":1}'::jsonb,'binary split is correct';assert (select sum((p->>'score')::int) from jsonb_array_elements(s->'room'->'players') p)=0,'opinion games do not score';end if;
  reset role;assert (select ballots='{}'::jsonb from private.party_rooms where event_id=e),'individual answers erased';set local role authenticated;
  perform set_config('request.jwt.claim.sub',a::text,true);perform public.party_action(e,'end',jsonb_build_object('id',rid));
 end loop;
 foreach k in array array['quickfire','taboo'] loop
  perform set_config('request.jwt.claim.sub',a::text,true);s:=public.party_action(e,'create',jsonb_build_object('kind',k,'rounds',1));rid:=s->'room'->>'id';
  perform set_config('request.jwt.claim.sub',b::text,true);perform public.party_action(e,'join',jsonb_build_object('id',rid));
  perform set_config('request.jwt.claim.sub',a::text,true);s:=public.party_action(e,'start',jsonb_build_object('id',rid,'round',0));cur:=(s->'room'->>'cursor')::int;
  assert s->'room'->>'rounds'='2' and s->'room'->>'performer'=a::text,'equal turns follow the lobby order';
  if k='quickfire' then assert s->'room'->>'prompt'='','speed category hidden before start';else assert length(s->'room'->>'prompt')>0,'actor receives private card';end if;
  if k='taboo' then assert jsonb_array_length(s->'room'->'forbidden')=5,'five private forbidden clues';end if;
  perform set_config('request.jwt.claim.sub',b::text,true);s:=public.party_snapshot(e);
  assert s->'room'->>'prompt'='' and s->'room'->'forbidden'='[]'::jsonb,'other players cannot inspect private cards';
  bad:=false;begin perform public.party_action(e,'perform-start',jsonb_build_object('id',rid,'round',1,'cursor',cur));exception when others then bad:=sqlerrm='Only the current player can control this turn';end;assert bad,'only actor controls turn';
  perform set_config('request.jwt.claim.sub',a::text,true);s:=public.party_action(e,'perform-start',jsonb_build_object('id',rid,'round',1,'cursor',cur));
  x:=public.party_action(e,'perform-start',jsonb_build_object('id',rid,'round',1,'cursor',cur));assert x->'room'->>'deadline'=s->'room'->>'deadline','start retry does not reset clock';
  if k='quickfire' then
   bad:=false;begin perform public.party_action(e,'perform-hit',jsonb_build_object('id',rid,'round',1,'cursor',cur));exception when others then bad:=sqlerrm='Read the category first';end;assert bad,'reading period cannot score';
   reset role;update private.party_rooms set deadline=clock_timestamp()+interval '4 seconds' where event_id=e;set local role authenticated;
  end if;
  s:=public.party_action(e,'perform-hit',jsonb_build_object('id',rid,'round',1,'cursor',cur));v:=(s->'room'->>'version')::int;
  x:=public.party_action(e,'perform-hit',jsonb_build_object('id',rid,'round',1,'cursor',cur));assert x->'room'->>'version'=v::text,'retry cannot award another point';
  if k<>'quickfire' then
   assert (s->'room'->>'cursor')::int=cur+1,'correct guess advances card';cur:=cur+1;
   s:=public.party_action(e,'perform-skip',jsonb_build_object('id',rid,'round',1,'cursor',cur));cur:=cur+1;
   assert s->'room'->>'turn_points'='1' and s->'room'->>'passed'='1','passing earns no point';
   if k='taboo' then
    reset role;update private.party_rooms set deck=deck[1:2] where event_id=e;set local role authenticated;
    for turn in 1..3 loop s:=public.party_action(e,'perform-skip',jsonb_build_object('id',rid,'round',1,'cursor',cur));cur:=cur+1;end loop;
    assert s->'room'->>'phase'='perform' and (s->'room'->>'cursor')::int=cur,'deck exhaustion preserves timer and monotonic retry cursor';
   end if;
   reset role;update private.party_rooms set deadline=clock_timestamp()-interval '1 second' where event_id=e;set local role authenticated;
   s:=public.party_action(e,'perform-hit',jsonb_build_object('id',rid,'round',1,'cursor',cur));
  end if;
  assert s->'room'->>'phase'='reveal' and s->'room'->'result'->>'points'='1','expired or judged turn reveals score';
  assert (s->'room'->'players'->0->>'score')::int=1,'actor score awarded once';
  x:=public.party_action(e,'perform-end',jsonb_build_object('id',rid,'round',1,'cursor',cur));assert x->'room'->'players'=s->'room'->'players','finish retry cannot score twice';
  s:=public.party_action(e,'next',jsonb_build_object('id',rid,'round',1));assert s->'room'->>'performer'=b::text,'next actor gets next turn';
  reset role;update private.party_rooms set deadline=clock_timestamp()-interval '61 seconds' where event_id=e;set local role authenticated;
  s:=public.party_action(e,'perform-end',jsonb_build_object('id',rid,'round',2,'cursor',(s->'room'->>'cursor')::int));assert s->'room'->'result'->>'points'='0','host can skip an absent actor after grace';
  s:=public.party_action(e,'next',jsonb_build_object('id',rid,'round',2));assert s->'room'->>'phase'='finished','equal-turn game completes';
 end loop;
 reset role;
 assert not has_function_privilege('authenticated','private.party_deal(private.party_rooms)','EXECUTE'),'dealer helper inaccessible';
 assert not has_function_privilege('authenticated','private.party_finish_turn(private.party_rooms)','EXECUTE'),'score helper inaccessible';
 assert (select count(*) from private.party_cards where active)=2066,'server catalogue matches device';
end $$;
select 'PARTY_LIBRARY_DATABASE_REGRESSIONS_OK' result;
