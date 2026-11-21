-- Retire Outings without destroying historical event or message records.
-- NOT VALID preserves existing rows, while every future insert/update is checked.
alter table public.events add constraint events_no_new_outings
  check (event_type <> 'outings') not valid;
create policy "Retired event types stay hidden" on public.events as restrictive
  for select to anon, authenticated using (event_type <> 'outings');
create policy "Retired activity stays hidden" on public.activity_notifications as restrictive
  for select to authenticated using (kind not like 'outing-%');

revoke all on public.outing_details,public.outing_rsvps,public.outing_items,
 public.outing_messages,public.outing_locations,public.outing_chat_reads,
 public.outing_message_reactions from public,anon,authenticated;
revoke all on function public.outing_snapshot(uuid),private.outing_snapshot(uuid),
 public.update_outing(uuid,text,jsonb,text),private.update_outing(uuid,text,jsonb,text),
 public.outing_chat_state(uuid,uuid[]),private.outing_chat_state(uuid,uuid[])
 from public,anon,authenticated;

alter publication supabase_realtime drop table public.outing_details,public.outing_rsvps,
 public.outing_items,public.outing_messages,public.outing_locations,
 public.outing_chat_reads,public.outing_message_reactions;

-- Preserve current implementations and privileges, with explicit retirement guards.
do $migration$
declare signature text; definition text; before_text text; after_text text;
begin
 foreach signature in array array[
  'private.resolve_event_invite(text,text)',
  'private.join_event_with_role(text,text,text)',
  'private.join_event_by_code(text)',
  'private.join_event_by_token(text)'
 ] loop
  definition := pg_get_functiondef(signature::regprocedure);
  if signature in ('private.resolve_event_invite(text,text)','private.join_event_with_role(text,text,text)') then
   before_text := 'if room.id is null or room.status=''cancelled'' then';
   after_text := 'if room.id is null or room.status=''cancelled'' or room.event_type=''outings'' then';
  else
   before_text := 'if matched_event.id is null then';
   after_text := 'if matched_event.id is null or matched_event.event_type=''outings'' then';
  end if;
  if strpos(definition,before_text)=0 then raise exception 'Retirement guard not found: %',signature; end if;
  execute replace(definition,before_text,after_text);
 end loop;

 definition := pg_get_functiondef('private.enqueue_drink2_push(uuid,text,text,text,jsonb,text)'::regprocedure);
 before_text := 'if person is null or kind not in';
 after_text := 'if kind like ''outing-%'' or exists(select 1 from public.events e where e.id::text=data->>''eventId'' and e.event_type=''outings'') then return; end if;' || E'\n  if person is null or kind not in';
 if strpos(definition,before_text)=0 then raise exception 'Push guard not found'; end if;
 execute replace(definition,before_text,after_text);

 definition := pg_get_functiondef('private.get_my_event_access(uuid)'::regprocedure);
 before_text := 'select role into membership';
 after_text := 'if exists(select 1 from public.events where id=target_event_id and event_type=''outings'') then return jsonb_build_object(''role'',null,''restriction'',null,''join_status'',null,''removed'',true); end if;' || E'\n  select role into membership';
 if strpos(definition,before_text)=0 then raise exception 'Access guard not found'; end if;
 execute replace(definition,before_text,after_text);

 definition := pg_get_functiondef('private.get_event_access_prompts()'::regprocedure);
 before_text := 'where n.user_id=auth.uid() and n.acknowledged_at is null';
 after_text := before_text || ' and exists(select 1 from public.events e where e.id=n.event_id and e.event_type<>''outings'')';
 if strpos(definition,before_text)=0 then raise exception 'Notice guard not found'; end if;
 definition := replace(definition,before_text,after_text);
 before_text := 'where r.status=''pending'' and e.status';
 after_text := 'where e.event_type<>''outings'' and r.status=''pending'' and e.status';
 if strpos(definition,before_text)=0 then raise exception 'Prompt guard not found'; end if;
 execute replace(definition,before_text,after_text);
end $migration$;

-- Stop queued delivery; retain jobs and activity records for audit/history.
update private.drink2_push_jobs j set status='skipped',last_error='Feature retired',updated_at=now()
where status in ('pending','retry') and
 (kind like 'outing-%' or exists(select 1 from public.events e where e.id::text=j.payload->'data'->>'eventId' and e.event_type='outings'));
update public.activity_notifications a set read_at=coalesce(read_at,now())
where kind like 'outing-%' or exists(select 1 from public.events e where e.id::text=a.data->>'eventId' and e.event_type='outings');
