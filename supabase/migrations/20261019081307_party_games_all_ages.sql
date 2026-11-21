-- Remove the retired question pack and clear its saved question/answer data.
update private.party_rooms set phase='finished',pack='light',prompt='',category='',word='',imposter='',ballots='{}',ready='[]',result=null,version=version+1,updated_at=clock_timestamp() where pack<>'light';
insert into public.party_game_signals(event_id,version) select event_id,version from private.party_rooms on conflict(event_id) do update set version=excluded.version;
delete from private.party_cards where pack<>'light';
alter table private.party_rooms drop constraint party_rooms_pack_check;
alter table private.party_rooms add constraint party_rooms_pack_check check(pack='light');
create or replace function private.party_action(target_event_id uuid,operation text,payload jsonb default '{}') returns jsonb language plpgsql security definer set search_path='' as $$
declare r private.party_rooms; me uuid:=auth.uid(); player jsonb; target text; vote text; card private.party_cards; counts jsonb:='{}'; winners jsonb:='[]'; highest integer:=0; n integer; yes_count integer:=0; no_count integer:=0; skip_count integer:=0; caught boolean; next_players jsonb:='[]'; points integer; host_action boolean;
begin
 if me is null or not private.is_event_member(target_event_id) then raise exception 'Join this event to play';end if;
 -- Serializes creation and all actions, including two simultaneous first creates.
 perform 1 from public.events where id=target_event_id and status in ('live','upcoming') for update;
 if not found then raise exception 'This event has ended';end if;
 select * into r from private.party_rooms where event_id=target_event_id for update;
 if operation='create' then
   if coalesce(payload->>'pack','light')<>'light' then raise exception 'This question pack is no longer available';end if;
   if r.id is not null and r.phase<>'finished' and r.updated_at>now()-interval '12 hours' then return private.party_snapshot(target_event_id);end if;
   if coalesce(payload->>'kind','') not in ('likely','imposter','never') or coalesce(payload->>'rounds','') not in ('5','10','15') then raise exception 'Choose a game and round count';end if;
   select jsonb_build_object('id',me,'name',left(ep.name,24),'avatar',p.avatar_url,'score',0) into player from public.event_people ep left join public.profiles p on p.id=ep.user_id where ep.event_id=target_event_id and ep.user_id=me order by ep.created_at limit 1;
   delete from private.party_rooms where event_id=target_event_id;
   insert into private.party_rooms(event_id,host,kind,pack,rounds,players,deck) values(target_event_id,me,payload->>'kind','light',(payload->>'rounds')::int,jsonb_build_array(player),array(select c.id from private.party_cards c where c.kind=payload->>'kind' and c.pack='light' order by random())) returning * into r;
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

insert into private.party_cards(id,kind,pack,body,category) values
(1,'likely','light','give excellent advice and follow none of it',''),
(2,'likely','light','defend a terrible idea so well that everyone joins in',''),
(3,'likely','light','say “I know a place” and take everyone somewhere closed',''),
(4,'likely','light','be mistaken for someone important and play along',''),
(5,'likely','light','keep a secret for years, then let it slip during this game',''),
(6,'likely','light','win an argument despite being completely wrong',''),
(7,'likely','light','get voted out as the imposter while telling the truth',''),
(8,'likely','light','turn a casual invitation into a fully organised weekend',''),
(9,'likely','light','pretend to recognise someone until they become actual friends',''),
(10,'likely','light','get the group into trouble, then talk everyone out of it',''),
(11,'likely','light','start a business with someone they met tonight',''),
(12,'likely','light','agree to a trip before checking the destination',''),
(13,'likely','light','accidentally become the main character at someone else’s party',''),
(14,'likely','light','leave without saying goodbye, then text asking where everyone is',''),
(15,'likely','light','make everyone believe a completely invented story',''),
(16,'likely','light','remember an embarrassing thing you said five years ago, word for word',''),
(17,'likely','light','offer to split the bill, then become the group’s accountant',''),
(18,'likely','light','have two friend groups who know two very different versions of them',''),
(19,'likely','light','turn a small favour into an elaborate side mission',''),
(20,'likely','light','be the reason a group chat gets renamed',''),
(21,'likely','light','get genuinely upset about the result of this vote',''),
(22,'likely','light','claim they are low-maintenance, then need three outfit changes',''),
(23,'likely','light','befriend the person who was supposed to be telling them off',''),
(24,'likely','light','suggest an outrageous idea and let someone else take the blame',''),
(25,'likely','light','know a completely different version of a story everyone here remembers',''),
(26,'likely','light','end up in a stranger’s holiday photos',''),
(27,'likely','light','insist they hate drama while knowing every detail',''),
(28,'likely','light','make a toast that accidentally becomes a confession',''),
(29,'likely','light','have a photo that would instantly change the group’s opinion of them',''),
(30,'likely','light','cancel sensible plans for a story they can tell later',''),
(31,'likely','light','practise an acceptance speech for something they haven’t won',''),
(32,'likely','light','say “don’t let me do that again” and immediately do it again',''),
(33,'likely','light','be put in charge just because they look like they know what they’re doing',''),
(34,'likely','light','convince the group a bad idea was a tradition',''),
(35,'likely','light','accidentally invite two people who should never be in the same room',''),
(36,'likely','light','become the spokesperson for a complaint nobody asked them to make',''),
(37,'likely','light','find out tonight that everyone already knew their secret',''),
(38,'likely','light','convince a stranger that the group is celebrating something',''),
(39,'likely','light','give everyone a different excuse for leaving the same event',''),
(40,'likely','light','make a rule for the group, then be the first person to break it',''),
(61,'never','light','pretended not to recognise someone I absolutely knew',''),
(62,'never','light','been introduced to someone who already had a story about me',''),
(63,'never','light','left a group chat and immediately asked someone what happened next',''),
(64,'never','light','received a message that was clearly meant for someone else',''),
(65,'never','light','agreed to plans because I thought they would never actually happen',''),
(66,'never','light','gone to an event mainly because one particular person would be there',''),
(67,'never','light','told a story, then realised the person it was about was listening',''),
(68,'never','light','had someone repeat my own excuse back to me',''),
(69,'never','light','been caught doing something right after saying I would never do it',''),
(70,'never','light','let someone believe I was much better at something than I am',''),
(71,'never','light','become friends with someone I originally disliked',''),
(72,'never','light','sent a screenshot without noticing what else was visible',''),
(73,'never','light','made plans with two groups and hoped one would cancel',''),
(74,'never','light','been mistaken for staff and actually helped',''),
(75,'never','light','gone along with a wrong name because it was too late to correct it',''),
(76,'never','light','found out there was a group chat I was not in',''),
(77,'never','light','practised sounding casual before making a very deliberate phone call',''),
(78,'never','light','accidentally revealed that a surprise was happening',''),
(79,'never','light','heard someone describe me while they thought I could not hear',''),
(80,'never','light','used “my friend wants to know” when the friend was me',''),
(81,'never','light','been convinced by the words “it will be a good story”',''),
(82,'never','light','received an apology for something I did not know had happened',''),
(83,'never','light','been given a nickname by people who did not know my actual name',''),
(84,'never','light','said goodbye to someone, then walked in the same direction',''),
(85,'never','light','kept quiet when someone gave me credit I did not deserve',''),
(86,'never','light','had to explain why I was in the background of someone else’s photo',''),
(87,'never','light','gone to the wrong party and stayed',''),
(88,'never','light','made an excuse to leave, then been seen somewhere else',''),
(89,'never','light','searched my own name in a group chat',''),
(90,'never','light','said “I knew that” and then had to pretend I did',''),
(91,'never','light','discovered two friends had different versions of the same story',''),
(92,'never','light','worn the exact thing someone had warned me not to wear',''),
(93,'never','light','accidentally become the organiser by asking one question',''),
(94,'never','light','realised halfway through an argument that I was wrong and kept going',''),
(95,'never','light','reconnected with someone because of an accidental message',''),
(96,'never','light','been told “you had to be there” about an event I was at',''),
(97,'never','light','kept an unnecessary secret just because it was entertaining',''),
(98,'never','light','ended up somewhere I could not have predicted at the start of the night',''),
(99,'never','light','learned something about a friend during a game that surprised me',''),
(100,'never','light','had two people meet and immediately compare stories about me',''),
(121,'imposter','light','Guest list','A night out'),
(122,'imposter','light','Karaoke','A night out'),
(123,'imposter','light','Bouncer','A night out'),
(124,'imposter','light','Afterparty','A night out'),
(125,'imposter','light','Pub quiz','A night out'),
(126,'imposter','light','Open mic','A night out'),
(127,'imposter','light','Last orders','A night out'),
(128,'imposter','light','Coat check','A night out'),
(129,'imposter','light','Dance floor','A night out'),
(130,'imposter','light','Reserved table','A night out'),
(131,'imposter','light','Photo booth','A night out'),
(132,'imposter','light','Bar tab','A night out'),
(133,'imposter','light','Plus-one','People & plans'),
(134,'imposter','light','Housewarming','People & plans'),
(135,'imposter','light','Wedding speech','People & plans'),
(136,'imposter','light','Surprise party','People & plans'),
(137,'imposter','light','Reunion','People & plans'),
(138,'imposter','light','Inside joke','People & plans'),
(139,'imposter','light','Small talk','People & plans'),
(140,'imposter','light','Group chat','People & plans'),
(141,'imposter','light','Secret handshake','People & plans'),
(142,'imposter','light','Alibi','People & plans'),
(143,'imposter','light','Team photo','People & plans'),
(144,'imposter','light','Secret Santa','People & plans'),
(145,'imposter','light','Airport lounge','Places'),
(146,'imposter','light','Escape room','Places'),
(147,'imposter','light','Hotel lobby','Places'),
(148,'imposter','light','Campsite','Places'),
(149,'imposter','light','Swimming pool','Places'),
(150,'imposter','light','Museum','Places'),
(151,'imposter','light','Cinema','Places'),
(152,'imposter','light','Rooftop','Places'),
(153,'imposter','light','Bowling alley','Places'),
(154,'imposter','light','Backstage','Places'),
(155,'imposter','light','Drive-through','Places'),
(156,'imposter','light','Changing room','Places'),
(157,'imposter','light','Birthday cake','Food & drink'),
(158,'imposter','light','Midnight snack','Food & drink'),
(159,'imposter','light','Brunch','Food & drink'),
(160,'imposter','light','Hot sauce','Food & drink'),
(161,'imposter','light','Room service','Food & drink'),
(162,'imposter','light','Fortune cookie','Food & drink'),
(163,'imposter','light','Tasting menu','Food & drink'),
(164,'imposter','light','Mocktail','Food & drink'),
(165,'imposter','light','Takeaway pizza','Food & drink'),
(166,'imposter','light','Sharing platter','Food & drink'),
(167,'imposter','light','Buffet','Food & drink'),
(168,'imposter','light','Packed lunch','Food & drink'),
(169,'imposter','light','Road trip','Out of office'),
(170,'imposter','light','Music festival','Out of office'),
(171,'imposter','light','Camping','Out of office'),
(172,'imposter','light','Ski trip','Out of office'),
(173,'imposter','light','Beach picnic','Out of office'),
(174,'imposter','light','House swap','Out of office'),
(175,'imposter','light','Cruise ship','Out of office'),
(176,'imposter','light','Pool party','Out of office'),
(177,'imposter','light','Walking tour','Out of office'),
(178,'imposter','light','Theme park','Out of office'),
(179,'imposter','light','School reunion','Out of office'),
(180,'imposter','light','Talent show','Out of office')
on conflict(id) do update set kind=excluded.kind,pack=excluded.pack,body=excluded.body,category=excluded.category;
