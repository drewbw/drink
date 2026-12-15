-- Heist (table game): robbers privately pick one of four targets, cops pick one to stake out.
-- Additive: running rooms, existing decks and older app versions are untouched.
alter table private.party_rooms drop constraint party_rooms_kind_check;
alter table private.party_rooms add constraint party_rooms_kind_check check(kind in ('likely','imposter','never','rather','takes','quickfire','charades','taboo','mindmeld','heist'));

-- body is the district; choices are its four targets, worth 1 to 4 loot in order.
insert into private.party_cards(id,kind,pack,body,category,choices,forbidden,active) values
(140001,'heist','light','The high street','High street','["Corner dairy","Pawn shop","Jewellers","City bank"]'::jsonb,'[]'::jsonb,true),
(140002,'heist','light','The shopping mall','High street','["Food court till","Phone kiosk","Watch boutique","Cash office"]'::jsonb,'[]'::jsonb,true),
(140003,'heist','light','Market square','High street','["Flower stall","Bakery safe","Antique dealer","Gold exchange"]'::jsonb,'[]'::jsonb,true),
(140004,'heist','light','The arcade','High street','["Claw machine","Ticket counter","Prize cabinet","Manager’s safe"]'::jsonb,'[]'::jsonb,true),
(140005,'heist','light','The casino','After dark','["Cloakroom","Slot floor","High-roller table","Counting room"]'::jsonb,'[]'::jsonb,true),
(140006,'heist','light','The nightclub','After dark','["Coat check","Bar till","VIP booth","Owner’s office"]'::jsonb,'[]'::jsonb,true),
(140007,'heist','light','The racecourse','After dark','["Hot chip stand","Tote window","Members’ lounge","Trophy room"]'::jsonb,'[]'::jsonb,true),
(140008,'heist','light','The grand hotel','After dark','["Minibar","Lost property","Penthouse safe","Hotel vault"]'::jsonb,'[]'::jsonb,true),
(140009,'heist','light','The museum','Culture','["Gift shop","Dinosaur tooth","Crown replica","The real crown"]'::jsonb,'[]'::jsonb,true),
(140010,'heist','light','The art gallery','Culture','["Postcard rack","Signed print","Bronze statue","The masterpiece"]'::jsonb,'[]'::jsonb,true),
(140011,'heist','light','The opera house','Culture','["Programme stand","Costume jewels","Stradivarius","Box office safe"]'::jsonb,'[]'::jsonb,true),
(140012,'heist','light','The auction house','Culture','["Catering van","Vintage wine","Rare stamps","Lot number one"]'::jsonb,'[]'::jsonb,true),
(140013,'heist','light','The airport','On the move','["Duty-free perfume","Lost luggage","Currency desk","Diplomatic bag"]'::jsonb,'[]'::jsonb,true),
(140014,'heist','light','The harbour','On the move','["Bait shop","Fish market till","Superyacht","Customs lock-up"]'::jsonb,'[]'::jsonb,true),
(140015,'heist','light','The night train','On the move','["Snack trolley","Luggage rack","First-class cabin","Mail car"]'::jsonb,'[]'::jsonb,true),
(140016,'heist','light','The cruise ship','On the move','["Buffet tips jar","Bingo prize","Captain’s safe","Purser’s vault"]'::jsonb,'[]'::jsonb,true),
(140017,'heist','light','The vineyard','Out of town','["Cheese board","Cellar door till","Reserve barrel","Vintage cellar"]'::jsonb,'[]'::jsonb,true),
(140018,'heist','light','The ski resort','Out of town','["Rental hut","Hot chocolate stand","Chalet safe","Lift pass office"]'::jsonb,'[]'::jsonb,true),
(140019,'heist','light','The country fair','Out of town','["Raffle tin","Prize pumpkin","Show-jumping cup","Gate takings"]'::jsonb,'[]'::jsonb,true),
(140020,'heist','light','The golf club','Out of town','["Ball bucket","Pro shop","Trophy cabinet","Members’ bar safe"]'::jsonb,'[]'::jsonb,true),
(140021,'heist','light','The mint','Big time','["Staff vending machine","Coin press","Printing floor","Bullion room"]'::jsonb,'[]'::jsonb,true),
(140022,'heist','light','The film studio','Big time','["Snack table","Prop room","Golden statuette","Unreleased reel"]'::jsonb,'[]'::jsonb,true),
(140023,'heist','light','The stadium','Big time','["Pie stand","Merch tent","Signed jersey","Championship cup"]'::jsonb,'[]'::jsonb,true),
(140024,'heist','light','The space agency','Big time','["Freeze-dried ice cream","Mission patch","Moon rock","Rocket blueprints"]'::jsonb,'[]'::jsonb,true)
on conflict(id) do update set kind=excluded.kind,pack=excluded.pack,body=excluded.body,category=excluded.category,choices=excluded.choices,forbidden=excluded.forbidden,active=true;

-- Patch the deployed action in place so every earlier fix is kept. Mirrors src/lib/partyHeist.ts.
do $heist$
declare definition text:=pg_get_functiondef('private.party_action(uuid,text,jsonb)'::regprocedure);
edits text[][]:=array[
 [$a$match_count integer;$a$,$b$match_count integer; cops jsonb; picks jsonb; guarded jsonb; gains jsonb;$b$],
 [$a$not in ('likely','never','imposter','rather','quickfire','taboo') then raise exception 'Choose one of the six current games'$a$,$b$not in ('likely','never','imposter','heist','rather','quickfire','taboo') then raise exception 'Choose one of the current games'$b$],
 [$a$not in ('likely','imposter','never','rather','takes','quickfire','charades','taboo','mindmeld') or$a$,$b$not in ('likely','imposter','never','rather','takes','quickfire','charades','taboo','mindmeld','heist') or$b$],
 [$a$when r.kind in ('likely','imposter','never') then 3$a$,$b$when r.kind in ('likely','imposter','never','heist') then 3$b$],
 [$a$elsif r.kind='never' then if vote not in ('yes','no','skip') then raise exception 'Choose a valid answer';end if;$a$,$b$elsif r.kind='never' then if vote not in ('yes','no','skip') then raise exception 'Choose a valid answer';end if;
       elsif r.kind='heist' then if vote not in ('0','1','2','3','skip') then raise exception 'Choose a valid target';end if;$b$],
 [$a$elsif r.kind='never' then r.result:=r.result||jsonb_build_object('yes',yes_count,'no',no_count);$a$,$b$elsif r.kind='heist' then
         -- One cop per three players; the badge moves one seat along each round.
         n:=jsonb_array_length(r.players);
         select coalesce(jsonb_agg(p->>'id' order by ordinal),'[]') into cops from jsonb_array_elements(r.players) with ordinality x(p,ordinal) where (((ordinal-1)-(r.round-1))%n+n)%n<greatest(1,n/3);
         select coalesce(jsonb_object_agg(p->>'id',r.ballots->>(p->>'id')),'{}') into picks from jsonb_array_elements(r.players) p where coalesce(r.ballots->>(p->>'id'),'skip')<>'skip';
         select coalesce(jsonb_agg(distinct value),'[]') into guarded from jsonb_each_text(picks) where cops ? key;
         select coalesce(jsonb_object_agg(g.value,g.c),'{}') into counts from (select value,count(*) c from jsonb_each_text(picks) where not cops ? key group by value) g;
         -- Cops bank the target's loot per robber busted; robbers bank unguarded loot, +1 when a crew hits together.
         select coalesce(jsonb_object_agg(key,case when cops ? key then (value::int+1)*coalesce((counts->>value)::int,0) when guarded ? value then 0 else value::int+1+case when (counts->>value)::int>=2 then 1 else 0 end end),'{}') into gains from jsonb_each_text(picks);
         select coalesce(jsonb_agg(key),'[]') into winners from jsonb_each_text(gains) where value::int>0;
         r.result:=jsonb_build_object('counts',counts,'winners',winners,'skipped',skip_count,'cops',cops,'picks',picks,'guarded',guarded,'gains',gains);
       elsif r.kind='never' then r.result:=r.result||jsonb_build_object('yes',yes_count,'no',no_count);$b$],
 [$a$elsif r.kind='imposter' then points:=case$a$,$b$elsif r.kind='heist' then points:=coalesce((gains->>(player->>'id'))::int,0);
         elsif r.kind='imposter' then points:=case$b$]
];
edit text[];
begin
  if position('r.kind=''heist''' in definition)>0 then return; end if;
  foreach edit slice 1 in array edits loop
    if (length(definition)-length(replace(definition,edit[1],'')))/length(edit[1])<>1 then raise exception 'Party action changed; review the heist migration near: %',edit[1]; end if;
    definition:=replace(definition,edit[1],edit[2]);
  end loop;
  execute definition;
end $heist$;
