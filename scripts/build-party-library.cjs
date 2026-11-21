// Single catalogue feeds the offline engine and the CLI-created server migration.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),ts=require('typescript');
const cache=new Map();
function load(file){file=path.resolve(file);if(cache.has(file))return cache.get(file);const exports={};vm.runInNewContext(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports,require:id=>load(path.resolve(path.dirname(file),id+'.ts'))});cache.set(file,exports);return exports;}
const catalogue=load('src/lib/partyCatalogue.ts').PARTY_CATALOGUE;
const destination=process.argv[2];
if(!destination||!fs.existsSync(destination)||!destination.endsWith('_party_games_library.sql'))throw Error('Pass the CLI-created party_games_library migration path.');
let action=fs.readFileSync('scripts/party-schema.sql','utf8').match(/create function private\.party_action\([\s\S]+?\nend \$\$;/)[0].replace('create function','create or replace function');
function replace(before,after){if(!action.includes(before))throw Error('Missing action anchor: '+before.slice(0,80));action=action.replace(before,after);}
replace('host_action boolean;','host_action boolean; performance boolean; minimum integer; matches jsonb; match_count integer;');
replace("not in ('likely','imposter','never') or coalesce(payload->>'rounds','') not in ('5','10','15')",`not in ('likely','imposter','never','rather','takes','quickfire','charades','taboo','mindmeld') or
    (case when payload->>'kind' in ('quickfire','charades','taboo') then coalesce(payload->>'rounds','') not in ('1','2','3') else coalesce(payload->>'rounds','') not in ('5','10','15') end)`);
replace('kind,pack,rounds,players,deck) values','kind,pack,rounds,turns,players,deck) values');
replace("(payload->>'rounds')::int,jsonb_build_array(player),array(select c.id from private.party_cards c where c.kind=payload->>'kind' and c.pack='light' order by random()))",`(payload->>'rounds')::int,case when payload->>'kind' in ('quickfire','charades','taboo') then (payload->>'rounds')::int end,jsonb_build_array(player),array(select id from (select c.id,row_number() over(partition by c.category order by random()) depth,random() jitter from private.party_cards c where c.kind=payload->>'kind' and c.pack='light') d order by depth,jitter))`);
replace('host_action:=r.host=me;',"host_action:=r.host=me;performance:=r.kind in ('quickfire','charades','taboo');minimum:=case when r.kind in ('likely','imposter','never') then 3 else 2 end;");
replace("r.phase:='finished';r.word:='';r.imposter:='';r.ballots:='{}';r.ready:='[]';r.result:=null;","r.phase:='finished';r.word:='';r.imposter:='';r.prompt:='';r.card_data:='{}';r.ballots:='{}';r.ready:='[]';r.result:=null;");
replace("select coalesce(jsonb_agg(p),'[]') into r.players from jsonb_array_elements(r.players) p where exists(select 1 from public.event_people ep where ep.event_id=target_event_id and ep.user_id::text=p->>'id');",`if not performance or operation='start' then
       select coalesce(jsonb_agg(p order by ordinal),'[]') into r.players from jsonb_array_elements(r.players) with ordinality x(p,ordinal) where exists(select 1 from public.event_people ep where ep.event_id=target_event_id and ep.user_id::text=p->>'id');end if;`);
replace("if jsonb_array_length(r.players)<3 then raise exception 'At least 3 event members must be playing';end if;",`if jsonb_array_length(r.players)<minimum then raise exception 'At least % event members must be playing',minimum;end if;
       if performance and operation='start' then r.rounds:=r.turns*jsonb_array_length(r.players);end if;`);
replace("r.round:=r.round+1;select * into card from private.party_cards where id=r.deck[r.round];\n         r.phase:=case when r.kind='imposter' then 'roles' else 'vote' end;\n         r.prompt:=case when r.kind='imposter' then '' else card.body end;r.category:=card.category;r.word:=case when r.kind='imposter' then card.body else '' end;",`r.round:=r.round+1;r:=private.party_deal(r);
         r.phase:=case when performance then 'perform-ready' when r.kind='imposter' then 'roles' else 'vote' end;
         r.performer:=case when performance then r.players->((r.round-1)%jsonb_array_length(r.players))->>'id' else '' end;r.turn_points:=0;r.passed:=0;`);
replace("elsif operation='ready' then",`elsif operation in ('perform-start','perform-hit','perform-skip','perform-end') then
       if not performance then raise exception 'Choose a valid game action';end if;
       if (payload->>'cursor')::int is distinct from r.cursor then return private.party_snapshot(target_event_id);end if;
       if r.phase not in ('perform-ready','perform') then return private.party_snapshot(target_event_id);end if;
       if operation='perform-end' then
         if r.phase='perform-ready' and (not host_action or clock_timestamp()<r.deadline) then raise exception 'Give the player a moment to start';end if;
         if r.phase='perform' and me::text<>r.performer and clock_timestamp()<r.deadline+(case when r.kind='quickfire' then interval '30 seconds' else interval '0 seconds' end) then raise exception 'This turn is still in progress';end if;
         r:=private.party_finish_turn(r);
       else
         if me::text<>r.performer then raise exception 'Only the current player can control this turn';end if;
         if operation='perform-start' then
           if r.phase<>'perform-ready' then return private.party_snapshot(target_event_id);end if;
           r.phase:='perform';r.deadline:=clock_timestamp()+case when r.kind='quickfire' then interval '8 seconds' else interval '60 seconds' end;
         elsif r.phase<>'perform' then raise exception 'Start the turn first';
         elsif r.kind<>'quickfire' and clock_timestamp()>=r.deadline then r:=private.party_finish_turn(r);
         else
           if r.kind='quickfire' and clock_timestamp()<r.deadline-interval '5 seconds' then raise exception 'Read the category first';end if;
           if operation='perform-hit' then r.turn_points:=r.turn_points+1;else r.passed:=r.passed+1;end if;
           if r.kind='quickfire' then r:=private.party_finish_turn(r);else r:=private.party_deal(r);end if;
         end if;
       end if;
     elsif operation='ready' then`);
replace("if r.kind='never' then if vote not in ('yes','no','skip') then raise exception 'Choose a valid answer';end if;",`vote:=btrim(regexp_replace(vote,'[[:space:]]+',' ','g'));
       if r.kind='mindmeld' then if char_length(vote) not between 1 and 40 or vote ~ '[[:cntrl:]]' then raise exception 'Use an answer of 1 to 40 characters';end if;
       elsif r.kind in ('rather','takes') then if vote not in ('a','b','skip') then raise exception 'Choose a valid answer';end if;
       elsif r.kind='never' then if vote not in ('yes','no','skip') then raise exception 'Choose a valid answer';end if;`);
replace("else counts:=counts||jsonb_build_object(vote,coalesce((counts->>vote)::int,0)+1);end if;","elsif r.kind<>'mindmeld' then counts:=counts||jsonb_build_object(vote,coalesce((counts->>vote)::int,0)+1);end if;");
replace("if r.kind='never' then r.result:=r.result||jsonb_build_object('yes',yes_count,'no',no_count);",`if r.kind='mindmeld' then
         select coalesce(jsonb_agg(jsonb_build_object('answer',g.answer,'players',g.ids) order by g.n desc,g.answer),'[]') into matches from
          (select min(value) answer,jsonb_agg(key order by key) ids,count(*) n from jsonb_each_text(r.ballots) where value<>'skip' group by lower(normalize(btrim(regexp_replace(value,'[[:space:]]+',' ','g')),NFKC))) g;
         r.result:=r.result||jsonb_build_object('matches',matches);
       elsif r.kind='never' then r.result:=r.result||jsonb_build_object('yes',yes_count,'no',no_count);`);
replace("elsif r.kind='imposter' then points:=case",`elsif r.kind='mindmeld' then
           select coalesce(max(jsonb_array_length(g->'players')-1),0) into points from jsonb_array_elements(matches) g where (g->'players') ? (player->>'id');
         elsif r.kind='imposter' then points:=case`);
replace('host_seen=r.host_seen where event_id=target_event_id;','host_seen=r.host_seen,cursor=r.cursor,card_data=r.card_data,performer=r.performer,turn_points=r.turn_points,passed=r.passed,rounds=r.rounds,turns=r.turns where event_id=target_event_id;');
const quote=value=>"'"+String(value).replaceAll("'","''")+"'";
const rows=[];
for(const [kind,cards] of Object.entries(catalogue))cards.forEach((card,index)=>{
 const old=kind==='likely'&&index<40?1+index:kind==='never'&&index<40?61+index:kind==='imposter'&&index<60?121+index:null;
 const id=old??1000+Object.keys(catalogue).indexOf(kind)*10000+index;
 rows.push(`(${id},${quote(kind)},'light',${quote(card.text)},${quote(card.category)},${quote(JSON.stringify(card.choices??[]))}::jsonb,${quote(JSON.stringify(card.forbidden??[]))}::jsonb)`);
});
const seed='insert into private.party_cards(id,kind,pack,body,category,choices,forbidden) values\n'+rows.join(',\n')+'\non conflict(id) do update set body=excluded.body,category=excluded.category,choices=excluded.choices,forbidden=excluded.forbidden;\n';
fs.writeFileSync(destination,fs.readFileSync('scripts/party-library-schema.sql','utf8')+'\n'+action+'\n'+seed);
console.log('PARTY_LIBRARY_BUILT',rows.length,JSON.stringify(Object.fromEntries(Object.entries(catalogue).map(([kind,cards])=>[kind,cards.length]))));
