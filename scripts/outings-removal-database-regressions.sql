-- Run in a transaction and roll back. Uses existing IDs only inside the transaction.
do $test$
declare retired public.events%rowtype; created public.events%rowtype; count_before bigint; denied boolean;
begin
 select * into retired from public.events where event_type='outings' limit 1;
 if retired.id is null then raise exception 'Expected retained historical Outings fixture'; end if;
 select count(*) into count_before from public.events;
 perform set_config('request.jwt.claim.sub',retired.owner_id::text,true);
 denied:=false;
 begin
  perform public.create_event_atomic('Retirement QA','outings',now(),'private','host','[]','Pacific/Auckland');
 exception when check_violation then denied:=true; end;
 if not denied then raise exception 'Outings creation is still possible'; end if;
 denied:=false;
 begin perform private.resolve_event_invite(null,retired.join_code);
 exception when raise_exception then if sqlerrm='Event not found' then denied:=true; else raise; end if; end;
 if not denied then raise exception 'Old Outings codes still resolve'; end if;
 denied:=false;
 begin perform private.join_event_with_role(null,retired.join_code,'guest');
 exception when raise_exception then if sqlerrm='Event not found' then denied:=true; else raise; end if; end;
 if not denied then raise exception 'Old Outings codes still join'; end if;
 if (private.get_my_event_access(retired.id)->>'removed')::boolean is not true then raise exception 'Retired membership still resumes'; end if;
 if exists(select 1 from private.get_event_access_prompts() where event_id=retired.id) then raise exception 'Retired prompts still appear'; end if;
 if has_function_privilege('authenticated','public.outing_snapshot(uuid)','EXECUTE') or
    has_function_privilege('authenticated','public.update_outing(uuid,text,jsonb,text)','EXECUTE') or
    has_function_privilege('authenticated','public.outing_chat_state(uuid,uuid[])','EXECUTE') or
    has_table_privilege('authenticated','public.outing_messages','SELECT') or
    has_table_privilege('authenticated','public.outing_locations','SELECT') then raise exception 'Retired API remains exposed'; end if;
 if exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and tablename like 'outing%') then raise exception 'Retired realtime tables remain'; end if;
 -- Normal event creation and invitation resolution continue to work.
 created:=public.create_event_atomic('Retirement QA','party',now(),'private','host','[]','Pacific/Auckland');
 if (private.resolve_event_invite(null,created.join_code)->>'event_id')::uuid<>created.id then raise exception 'Normal event join broke'; end if;
 if (select count(*) from public.events)<>count_before+1 then raise exception 'Unexpected event mutation'; end if;
end $test$;
set local role authenticated;
do $test$ begin
 if exists(select 1 from public.events where event_type='outings') then raise exception 'Retired events visible to app'; end if;
 if exists(select 1 from public.activity_notifications where kind like 'outing-%') then raise exception 'Retired activity visible to app'; end if;
end $test$;
reset role;
select 'OUTINGS_REMOVAL_DATABASE_REGRESSIONS_OK' result;
