-- All secrets and individual answers live in a non-exposed schema.
create table private.party_cards(id integer primary key, kind text not null, pack text not null, body text not null, category text not null default '');
create table private.party_rooms(
 event_id uuid primary key references public.events(id) on delete cascade,
 id uuid not null default gen_random_uuid(),host uuid not null,kind text not null check(kind in ('likely','imposter','never')),
 pack text not null check(pack in ('light','spicy')),phase text not null default 'lobby',round integer not null default 0,rounds integer not null check(rounds in (5,10,15)),
 players jsonb not null default '[]',deck integer[] not null,prompt text not null default '',category text not null default '',
 word text not null default '',imposter text not null default '',ballots jsonb not null default '{}',ready jsonb not null default '[]',result jsonb,
 deadline timestamptz,version integer not null default 1,updated_at timestamptz not null default now(),host_seen timestamptz not null default now()
);
alter table private.party_cards enable row level security;
alter table private.party_rooms enable row level security;
revoke all on private.party_cards,private.party_rooms from public,anon,authenticated;
create table public.party_game_signals(event_id uuid primary key references public.events(id) on delete cascade,version integer not null default 1);
alter table public.party_game_signals enable row level security;
revoke all on public.party_game_signals from public,anon,authenticated;
grant select on public.party_game_signals to authenticated;
create policy "Event members read game activity" on public.party_game_signals for select to authenticated using((select private.is_event_member(event_id)));
alter publication supabase_realtime add table public.party_game_signals;

create function private.party_room_view(r private.party_rooms) returns jsonb language plpgsql stable set search_path='' as $$
declare me text:=auth.uid()::text; submitted jsonb; answer text; role text;
begin
 select coalesce(jsonb_agg(key),'[]') into submitted from jsonb_object_keys(r.ballots) key;
 answer:=r.ballots->>me;
 if r.kind='imposter' and r.phase in ('roles','clues','vote') and exists(select 1 from jsonb_array_elements(r.players) p where p->>'id'=me) then role:=case when r.imposter=me then 'imposter' else 'crew' end;end if;
 return jsonb_build_object('id',r.id,'kind',r.kind,'pack',r.pack,'host',r.host,'phase',r.phase,'round',r.round,'rounds',r.rounds,'players',r.players,'prompt',r.prompt,'category',r.category,'submitted',case when r.phase='roles' then r.ready else submitted end,'mine',answer,'role',role,'word',case when role='crew' then r.word else null end,'result',r.result,'deadline',r.deadline,'version',r.version,'can_takeover',r.host_seen<clock_timestamp()-interval '90 seconds');
end $$;
revoke all on function private.party_room_view(private.party_rooms) from public,anon,authenticated;

create function private.party_snapshot(target_event_id uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare r private.party_rooms; title text; active boolean; members jsonb;
begin
 if auth.uid() is null or not private.is_event_member(target_event_id) then raise exception 'Join this event to play';end if;
 select e.title,e.status in ('live','upcoming') into title,active from public.events e where e.id=target_event_id;
 select coalesce(jsonb_agg(x),'[]') into members from (select ep.user_id::text id,left(ep.name,24) name,p.avatar_url avatar,0 score from public.event_people ep left join public.profiles p on p.id=ep.user_id where ep.event_id=target_event_id and ep.user_id is not null order by ep.created_at,ep.id limit 16) x;
 select * into r from private.party_rooms where event_id=target_event_id and updated_at>now()-interval '12 hours';
 if r.host=auth.uid() then update private.party_rooms set host_seen=clock_timestamp() where event_id=target_event_id and id=r.id;end if;
 return jsonb_build_object('user_id',auth.uid(),'title',title,'event_open',active,'server_now',clock_timestamp(),'members',members,'room',case when r.id is not null and active then private.party_room_view(r) else null end);
end $$;
create function public.party_snapshot(target_event_id uuid) returns jsonb language sql security invoker set search_path='' as $$select private.party_snapshot(target_event_id)$$;
revoke all on function private.party_snapshot(uuid),public.party_snapshot(uuid) from public,anon;
grant execute on function private.party_snapshot(uuid),public.party_snapshot(uuid) to authenticated;

create function private.party_action(target_event_id uuid,operation text,payload jsonb default '{}') returns jsonb language plpgsql security definer set search_path='' as $$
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
     if not host_action then raise exception 'Only the game host can end this game';end if;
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
create function public.party_action(target_event_id uuid,operation text,payload jsonb default '{}') returns jsonb language sql security invoker set search_path='' as $$select private.party_action(target_event_id,operation,payload)$$;
revoke all on function private.party_action(uuid,text,jsonb),public.party_action(uuid,text,jsonb) from public,anon;
grant execute on function private.party_action(uuid,text,jsonb),public.party_action(uuid,text,jsonb) to authenticated;

insert into private.party_cards(id,kind,pack,body,category) values
(1,'likely','light','disappear halfway through the night and return with food',''),
(2,'likely','light','become best friends with someone in the bathroom',''),
(3,'likely','light','say “one more” and mean five more songs',''),
(4,'likely','light','accidentally organise the entire night',''),
(5,'likely','light','know every lyric and absolutely none of the dance moves',''),
(6,'likely','light','make friends with the bartender before ordering',''),
(7,'likely','light','turn a quick catch-up into an all-day adventure',''),
(8,'likely','light','lose their phone while holding their phone',''),
(9,'likely','light','start a group chat that nobody can escape',''),
(10,'likely','light','bring a spreadsheet to a holiday',''),
(11,'likely','light','convince everyone that karaoke is a good idea',''),
(12,'likely','light','leave with a new nickname',''),
(13,'likely','light','be ready first and somehow arrive last',''),
(14,'likely','light','order the same thing every single time',''),
(15,'likely','light','adopt a stray animal on the way home',''),
(16,'likely','light','start a passionate argument about something completely pointless',''),
(17,'likely','light','get recognised in a city they have never visited',''),
(18,'likely','light','take fifty photos and post none of them',''),
(19,'likely','light','have emergency snacks in their bag',''),
(20,'likely','light','become the unofficial DJ and refuse requests',''),
(21,'likely','light','spend more time choosing food than eating it',''),
(22,'likely','light','make a dramatic entrance ten minutes early',''),
(23,'likely','light','give a stranger a motivational speech',''),
(24,'likely','light','win a competition nobody knew was happening',''),
(25,'likely','light','move overseas after one good holiday',''),
(26,'likely','light','tell a story with seventeen unnecessary side quests',''),
(27,'likely','light','accidentally dress exactly like someone else here',''),
(28,'likely','light','say they know a shortcut that adds twenty minutes',''),
(29,'likely','light','send a voice note that needs chapters',''),
(30,'likely','light','end up running the pub quiz team',''),
(31,'likely','light','find a way to bring their dog',''),
(32,'likely','light','arrive with a portable charger and save everyone',''),
(33,'likely','light','laugh before they finish their own joke',''),
(34,'likely','light','book a spontaneous trip before breakfast',''),
(35,'likely','light','remember everyone’s birthday but forget their own keys',''),
(36,'likely','light','befriend the security guard',''),
(37,'likely','light','turn a minor inconvenience into a legendary story',''),
(38,'likely','light','be secretly brilliant at an extremely random skill',''),
(39,'likely','light','make everyone stop to watch the sunset',''),
(40,'likely','light','leave the party and still be talking at the door half an hour later',''),
(41,'likely','spicy','flirt without realising they are flirting',''),
(42,'likely','spicy','have a crush that everyone already knows about',''),
(43,'likely','spicy','send a risky message and immediately put their phone face down',''),
(44,'likely','spicy','have a dating story that deserves a documentary',''),
(45,'likely','spicy','fall for someone because of their music taste',''),
(46,'likely','spicy','turn a first date into a weekend',''),
(47,'likely','spicy','recognise an ex from the back of their head',''),
(48,'likely','spicy','accidentally like a photo from three years ago',''),
(49,'likely','spicy','claim they are over someone while checking their stories',''),
(50,'likely','spicy','be someone else’s mysterious holiday romance',''),
(51,'likely','spicy','have the most chaotic dating-app opening line',''),
(52,'likely','spicy','leave someone on read while drafting the perfect reply',''),
(53,'likely','spicy','get caught practising a conversation in the mirror',''),
(54,'likely','spicy','have a harmless crush on a friend’s parent',''),
(55,'likely','spicy','keep a date’s hoodie longer than the relationship',''),
(56,'likely','spicy','say “I’m keeping it casual” and write a love song',''),
(57,'likely','spicy','have a secret admirer in this room',''),
(58,'likely','spicy','be caught smiling at a message they will not show anyone',''),
(59,'likely','spicy','accidentally send a screenshot to the person in it',''),
(60,'likely','spicy','have their friends write a dating-app reply for them',''),
(61,'never','light','pretended to understand the rules of a game',''),
(62,'never','light','waved back at someone who was not waving at me',''),
(63,'never','light','rehearsed an order and still panicked at the counter',''),
(64,'never','light','searched for my phone while using it',''),
(65,'never','light','sent a message to the wrong group chat',''),
(66,'never','light','invented an excuse to leave a party early',''),
(67,'never','light','missed my stop because I was daydreaming',''),
(68,'never','light','looked up the ending of a film before watching it',''),
(69,'never','light','pretended a surprise was actually a surprise',''),
(70,'never','light','laughed at a joke I did not hear',''),
(71,'never','light','made an entire meal out of free samples',''),
(72,'never','light','taken credit for somebody else’s good idea',''),
(73,'never','light','walked into a room and forgotten why',''),
(74,'never','light','kept a completely useless object for sentimental reasons',''),
(75,'never','light','accidentally replied-all',''),
(76,'never','light','ordered something purely because it looked good on another table',''),
(77,'never','light','had an imaginary argument in the shower',''),
(78,'never','light','worn something inside out in public',''),
(79,'never','light','Googled a word immediately after using it',''),
(80,'never','light','forgotten someone’s name seconds after meeting them',''),
(81,'never','light','stayed somewhere longer just to pat a dog',''),
(82,'never','light','sung the wrong lyrics with total confidence',''),
(83,'never','light','pretended to be busy to avoid making plans',''),
(84,'never','light','taken a photo of food and then forgotten to eat it',''),
(85,'never','light','bought a hobby’s equipment and never started the hobby',''),
(86,'never','light','fallen asleep during a film I chose',''),
(87,'never','light','given a fake name for a coffee order',''),
(88,'never','light','re-read a message looking for a hidden meaning',''),
(89,'never','light','gotten competitive during a supposedly friendly game',''),
(90,'never','light','gone out for one thing and come home with everything else',''),
(91,'never','light','had a full conversation with an animal',''),
(92,'never','light','booked the wrong date for something important',''),
(93,'never','light','turned up to the wrong venue',''),
(94,'never','light','pretended to know a song until the chorus',''),
(95,'never','light','cancelled plans and then felt instantly relieved',''),
(96,'never','light','used a screenshot as a reminder and never looked at it again',''),
(97,'never','light','been the last person to leave',''),
(98,'never','light','tried to push a door clearly labelled pull',''),
(99,'never','light','bought tickets before checking whether my friends could come',''),
(100,'never','light','said “I’m on my way” before leaving the house',''),
(101,'never','spicy','had a crush on someone in a friend group',''),
(102,'never','spicy','downloaded a dating app out of pure curiosity',''),
(103,'never','spicy','deleted a message because it felt too honest',''),
(104,'never','spicy','kissed someone and kept it a secret',''),
(105,'never','spicy','had a holiday romance',''),
(106,'never','spicy','practised a flirty message with a friend first',''),
(107,'never','spicy','gone on a date mainly because the restaurant looked good',''),
(108,'never','spicy','looked up a date before meeting them',''),
(109,'never','spicy','accidentally liked an old photo while investigating a crush',''),
(110,'never','spicy','pretended not to notice someone I fancied',''),
(111,'never','spicy','had a first date last longer than six hours',''),
(112,'never','spicy','saved a contact under a very unhelpful nickname',''),
(113,'never','spicy','changed an outfit because I knew someone would be there',''),
(114,'never','spicy','had a crush on someone’s voice',''),
(115,'never','spicy','sent a message and immediately wished for an undo button',''),
(116,'never','spicy','dated someone my friends picked for me',''),
(117,'never','spicy','kept a tiny souvenir from a date',''),
(118,'never','spicy','had a romantic moment interrupted by something ridiculous',''),
(119,'never','spicy','written a message in Notes before sending it',''),
(120,'never','spicy','read a horoscope because of a crush',''),
(121,'imposter','light','Karaoke','After hours'),
(122,'imposter','light','Bouncer','After hours'),
(123,'imposter','light','Disco ball','After hours'),
(124,'imposter','light','Photobooth','After hours'),
(125,'imposter','light','Pool table','After hours'),
(126,'imposter','light','Dance floor','After hours'),
(127,'imposter','light','Jukebox','After hours'),
(128,'imposter','light','Pub quiz','After hours'),
(129,'imposter','light','Mocktail','After hours'),
(130,'imposter','light','Last orders','After hours'),
(131,'imposter','light','Coat check','After hours'),
(132,'imposter','light','Guest list','After hours'),
(133,'imposter','light','Pineapple','Food & drink'),
(134,'imposter','light','Espresso','Food & drink'),
(135,'imposter','light','Popcorn','Food & drink'),
(136,'imposter','light','Dumpling','Food & drink'),
(137,'imposter','light','Hot sauce','Food & drink'),
(138,'imposter','light','Sushi','Food & drink'),
(139,'imposter','light','Croissant','Food & drink'),
(140,'imposter','light','Lemonade','Food & drink'),
(141,'imposter','light','Nachos','Food & drink'),
(142,'imposter','light','Pancake','Food & drink'),
(143,'imposter','light','Pickle','Food & drink'),
(144,'imposter','light','Avocado','Food & drink'),
(145,'imposter','light','Airport','Places'),
(146,'imposter','light','Aquarium','Places'),
(147,'imposter','light','Casino','Places'),
(148,'imposter','light','Campsite','Places'),
(149,'imposter','light','Library','Places'),
(150,'imposter','light','Sauna','Places'),
(151,'imposter','light','Theme park','Places'),
(152,'imposter','light','Supermarket','Places'),
(153,'imposter','light','Cinema','Places'),
(154,'imposter','light','Rooftop','Places'),
(155,'imposter','light','Bowling alley','Places'),
(156,'imposter','light','Skatepark','Places'),
(157,'imposter','light','Group chat','Everyday chaos'),
(158,'imposter','light','Alarm clock','Everyday chaos'),
(159,'imposter','light','Selfie','Everyday chaos'),
(160,'imposter','light','Umbrella','Everyday chaos'),
(161,'imposter','light','Headphones','Everyday chaos'),
(162,'imposter','light','Wi-Fi','Everyday chaos'),
(163,'imposter','light','Laundry','Everyday chaos'),
(164,'imposter','light','Sunglasses','Everyday chaos'),
(165,'imposter','light','Password','Everyday chaos'),
(166,'imposter','light','Voice note','Everyday chaos'),
(167,'imposter','light','Suitcase','Everyday chaos'),
(168,'imposter','light','Screenshot','Everyday chaos'),
(169,'imposter','light','Road trip','Good times'),
(170,'imposter','light','Festival','Good times'),
(171,'imposter','light','Picnic','Good times'),
(172,'imposter','light','Wedding','Good times'),
(173,'imposter','light','Camping','Good times'),
(174,'imposter','light','Surfing','Good times'),
(175,'imposter','light','Fireworks','Good times'),
(176,'imposter','light','Board game','Good times'),
(177,'imposter','light','Barbecue','Good times'),
(178,'imposter','light','Roller coaster','Good times'),
(179,'imposter','light','Snowboarding','Good times'),
(180,'imposter','light','Treasure hunt','Good times');
