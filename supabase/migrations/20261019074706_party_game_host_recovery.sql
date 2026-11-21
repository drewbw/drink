-- Let event hosts recover a game when its entire player group has left.
create or replace function private.party_snapshot(target_event_id uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare r private.party_rooms; title text; active boolean; members jsonb;
begin
 if auth.uid() is null or not private.is_event_member(target_event_id) then raise exception 'Join this event to play';end if;
 select e.title,e.status in ('live','upcoming') into title,active from public.events e where e.id=target_event_id;
 select coalesce(jsonb_agg(x),'[]') into members from (select ep.user_id::text id,left(ep.name,24) name,p.avatar_url avatar,0 score from public.event_people ep left join public.profiles p on p.id=ep.user_id where ep.event_id=target_event_id and ep.user_id is not null order by ep.created_at,ep.id limit 16) x;
 select * into r from private.party_rooms where event_id=target_event_id and updated_at>now()-interval '12 hours';
 if r.host=auth.uid() then update private.party_rooms set host_seen=clock_timestamp() where event_id=target_event_id and id=r.id;end if;
 return jsonb_build_object('user_id',auth.uid(),'title',title,'event_open',active,'server_now',clock_timestamp(),'can_manage',exists(select 1 from public.events e where e.id=target_event_id and e.owner_id=auth.uid()) or exists(select 1 from public.event_people ep where ep.event_id=target_event_id and ep.user_id=auth.uid() and ep.role='host'),'members',members,'room',case when r.id is not null and active then private.party_room_view(r) else null end);
end $$;
create or replace function private.party_action(target_event_id uuid,operation text,payload jsonb default '{}') returns jsonb language plpgsql security definer set search_path='' as $$
declare r private.party_rooms; me uuid:=auth.uid(); player jsonb; target text; vote text; card private.party_cards; counts jsonb:='{}'; winners jsonb:='[]'; highest integer:=0; n integer; yes_count integer:=0; no_count integer:=0; skip_count integer:=0; caught boolean; next_players jsonb:='[]'; points integer; host_action boolean;
begin
 if me is null or not private.is_event_member(target_event_id) then raise exception 'Join this event to play';end if;
 -- Serializes creation and all actions, including two simultaneous first creates.
 perform 1 from public.events where id=target_event_id and status in ('live','upcoming') for update;
 if not found then raise exception 'This event has ended';end if;
 select * into r from private.party_rooms where event_id=target_event_id for update;
 if operation='create' then
   if r.id is not null and r.phase<>'finished' and r.updated_at>now()-interval '12 hours' then return private.party_snapshot(target_event_id);end if;
   if coalesce(payload->>'kind','') not in ('likely','imposter','never') or coalesce(payload->>'pack','') not in ('light','spicy') or coalesce(payload->>'rounds','') not in ('5','10','15') then raise exception 'Choose a game, pack and round count';end if;
   select jsonb_build_object('id',me,'name',left(ep.name,24),'avatar',p.avatar_url,'score',0) into player from public.event_people ep left join public.profiles p on p.id=ep.user_id where ep.event_id=target_event_id and ep.user_id=me order by ep.created_at limit 1;
   delete from private.party_rooms where event_id=target_event_id;
   insert into private.party_rooms(event_id,host,kind,pack,rounds,players,deck) values(target_event_id,me,payload->>'kind',payload->>'pack',(payload->>'rounds')::int,jsonb_build_array(player),array(select c.id from private.party_cards c where c.kind=payload->>'kind' and (c.pack='light' or payload->>'pack'='spicy') order by random())) returning * into r;
 else
   if r.id is null or r.id::text is distinct from payload->>'id' then raise exception 'The game changed. Refresh and try again';end if;
   host_action:=r.host=me;
   if operation='join' then
     if r.phase<>'lobby' then raise exception 'This game has started. Join the next one';end if;
     if not exists(select 1 from jsonb_array_elements(r.players) p where p->>'id'=me::text) then
       if jsonb_array_length(r.players)>=16 then raise exception 'This game is full (16 players)';end if;
       select jsonb_build_object('id',me,'name',left(ep.name,24),'avatar',p.avatar_url,'score',0) into player from public.event_people ep left join public.profiles p on p.id=ep.user_id where ep.event_id=target_event_id and ep.user_id=me order by ep.created_at limit 1;
       r.players:=r.players||jsonb_build_array(player);
     end if;
   elsif operation='leave' or operation='remove' then
     if r.phase<>'lobby' then raise exception 'The player list is locked for this game';end if;
     target:=case when operation='leave' then me::text else payload->>'player' end;
     if operation='remove' and not host_action then raise exception 'Only the game host can remove players';end if;
     select coalesce(jsonb_agg(p),'[]') into r.players from jsonb_array_elements(r.players) p where p->>'id'<>target;
     if jsonb_array_length(r.players)=0 then r.phase:='finished';elsif target=r.host::text then r.host:=(r.players->0->>'id')::uuid;r.host_seen:=clock_timestamp();end if;
   elsif operation='takeover' then
     if r.host_seen>clock_timestamp()-interval '90 seconds' then raise exception 'The game host is still connected';end if;
     if not exists(select 1 from jsonb_array_elements(r.players) p where p->>'id'=me::text) then raise exception 'Only a player can take over';end if;
     r.host:=me;r.host_seen:=clock_timestamp();
   elsif operation='end' then
     if not host_action and not exists(select 1 from public.events e where e.id=target_event_id and e.owner_id=me) and not exists(select 1 from public.event_people ep where ep.event_id=target_event_id and ep.user_id=me and ep.role='host') then raise exception 'Only the game host or event hosts can end this game';end if;
     r.phase:='finished';r.word:='';r.imposter:='';r.ballots:='{}';r.ready:='[]';r.result:=null;
   else
     if not exists(select 1 from jsonb_array_elements(r.players) p where p->>'id'=me::text) then raise exception 'Join the game first';end if;
     if (payload->>'round')::integer is distinct from r.round then raise exception 'That round has finished. Refresh to continue';end if;
     if operation='start' or operation='next' then
       if not host_action then raise exception 'Only the game host can start rounds';end if;
       if (operation='start' and r.phase<>'lobby') or (operation='next' and r.phase<>'reveal') then raise exception 'This round is already underway';end if;
       -- People who left the event cannot be carried into a new round.
       select coalesce(jsonb_agg(p),'[]') into r.players from jsonb_array_elements(r.players) p where exists(select 1 from public.event_people ep where ep.event_id=target_event_id and ep.user_id::text=p->>'id');
       if jsonb_array_length(r.players)<3 then raise exception 'At least 3 event members must be playing';end if;
       if r.round>=r.rounds then r.phase:='finished';r.word:='';r.imposter:='';r.ballots:='{}';r.ready:='[]';
       else
         r.round:=r.round+1;select * into card from private.party_cards where id=r.deck[r.round];
         r.phase:=case when r.kind='imposter' then 'roles' else 'vote' end;
         r.prompt:=case when r.kind='imposter' then '' else card.body end;r.category:=card.category;r.word:=case when r.kind='imposter' then card.body else '' end;
         r.imposter:=case when r.kind='imposter' then r.players->(floor(random()*jsonb_array_length(r.players))::int)->>'id' else '' end;
         r.ballots:='{}';r.ready:='[]';r.result:=null;r.deadline:=clock_timestamp()+interval '60 seconds';
       end if;
     elsif operation='ready' then
       if r.phase<>'roles' then return private.party_snapshot(target_event_id);end if;
       if not r.ready ? me::text then r.ready:=r.ready||jsonb_build_array(me);end if;
       if jsonb_array_length(r.ready)=jsonb_array_length(r.players) then r.phase:='clues';r.deadline:=clock_timestamp()+interval '120 seconds';end if;
     elsif operation='vote-open' then
       if not host_action or r.phase not in ('roles','clues') then raise exception 'Only the host can open voting after roles';end if;
       if r.phase='roles' and clock_timestamp()<r.deadline then raise exception 'Give everyone a moment to read their role';end if;
       r.phase:='vote';r.deadline:=clock_timestamp()+interval '60 seconds';
     elsif operation='answer' then
       if r.phase<>'vote' then return private.party_snapshot(target_event_id);end if;
       if r.ballots ? me::text then return private.party_snapshot(target_event_id);end if;
       vote:=payload->>'answer';
       if vote is null then raise exception 'Choose an answer';end if;
       if r.kind='never' then if vote not in ('yes','no','skip') then raise exception 'Choose a valid answer';end if;
       elsif vote<>'skip' and not exists(select 1 from jsonb_array_elements(r.players) p where p->>'id'=vote and (r.kind<>'imposter' or vote<>me::text)) then raise exception 'Choose a valid player';end if;
       r.ballots:=r.ballots||jsonb_build_object(me::text,vote);
     elsif operation='reveal' then
       if not host_action or r.phase<>'vote' then raise exception 'Only the host can reveal this round';end if;
       if clock_timestamp()<r.deadline then raise exception 'Wait for the voting timer before revealing missing answers';end if;
     else raise exception 'Unknown game action';end if;
     if r.phase='vote' and (operation='reveal' or (select count(*) from jsonb_object_keys(r.ballots))=jsonb_array_length(r.players)) then
       for player in select value from jsonb_array_elements(r.players) loop
         vote:=r.ballots->>(player->>'id');
         if vote is null or vote='skip' then skip_count:=skip_count+1;
         elsif r.kind='never' then if vote='yes' then yes_count:=yes_count+1;else no_count:=no_count+1;end if;
         else counts:=counts||jsonb_build_object(vote,coalesce((counts->>vote)::int,0)+1);end if;
       end loop;
       select coalesce(max(value::int),0) into highest from jsonb_each_text(counts);
       select coalesce(jsonb_agg(p->>'id'),'[]') into winners from jsonb_array_elements(r.players) p where highest>0 and (counts->>(p->>'id'))::int=highest;
       caught:=coalesce((counts->>r.imposter)::int,0)>jsonb_array_length(r.players)/2.0;
       r.result:=jsonb_build_object('counts',counts,'winners',winners,'skipped',skip_count);
       if r.kind='never' then r.result:=r.result||jsonb_build_object('yes',yes_count,'no',no_count);
       elsif r.kind='imposter' then r.result:=r.result||jsonb_build_object('imposter',r.imposter,'word',r.word,'caught',caught);end if;
       for player in select value from jsonb_array_elements(r.players) loop
         points:=0;
         if r.kind='likely' and winners ? (r.ballots->>(player->>'id')) then points:=1;
         elsif r.kind='imposter' then points:=case when player->>'id'=r.imposter then case when caught then 0 else 2 end else case when caught then 1 else 0 end end;end if;
         next_players:=next_players||jsonb_build_array(player||jsonb_build_object('score',(player->>'score')::int+points));
       end loop;
       r.players:=next_players;r.phase:='reveal';r.ballots:='{}';r.ready:='[]';
     end if;
   end if;
   r.version:=r.version+1;r.updated_at:=clock_timestamp();if r.host=me then r.host_seen:=clock_timestamp();end if;
   update private.party_rooms set host=r.host,phase=r.phase,round=r.round,players=r.players,prompt=r.prompt,category=r.category,word=r.word,imposter=r.imposter,ballots=r.ballots,ready=r.ready,result=r.result,deadline=r.deadline,version=r.version,updated_at=r.updated_at,host_seen=r.host_seen where event_id=target_event_id;
 end if;
 insert into public.party_game_signals(event_id,version) values(target_event_id,r.version) on conflict(event_id) do update set version=excluded.version;
 return private.party_snapshot(target_event_id);
end $$;
