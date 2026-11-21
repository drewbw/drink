// Keeps the device and server catalogues identical. No network or credentials.
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const path = require('node:path');
const destination = process.argv[2];
if (!destination || !/party_games(?:_all_ages)?\.sql$/.test(destination)) throw Error('Pass a CLI-created party_games migration path.');
const refresh = process.argv.includes('--refresh');
const exportsObject = {};
vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/lib/partyContent.ts','utf8'), {compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText, { exports: exportsObject });
const rows = [];
for (const [kind, start, items] of [['likely',1,exportsObject.likelyLight],['never',61,exportsObject.neverLight],['imposter',121,exportsObject.secretWords]]) {
  if(items.length !== (kind==='imposter'?60:40)) throw Error('Keep stable catalogue ranges, or write an explicit deck migration.');
  items.forEach((item,index)=>rows.push([start+index,kind,'light',Array.isArray(item)?item[1]:item,Array.isArray(item)?item[0]:'']));
}
const quote = value => typeof value==='number' ? value : "'"+value.replaceAll("'","''")+"'";
const template = fs.readFileSync(path.join(__dirname,'party-schema.sql'),'utf8');
const action = template.match(/create function private\.party_action\([\s\S]+?\nend \$\$;/)?.[0].replace('create function','create or replace function');
if(!action) throw Error('Missing action function');
const prefix = refresh ? `-- Remove the retired question pack and clear its saved question/answer data.
update private.party_rooms set phase='finished',pack='light',prompt='',category='',word='',imposter='',ballots='{}',ready='[]',result=null,version=version+1,updated_at=clock_timestamp() where pack<>'light';
insert into public.party_game_signals(event_id,version) select event_id,version from private.party_rooms on conflict(event_id) do update set version=excluded.version;
delete from private.party_cards where pack<>'light';
alter table private.party_rooms drop constraint party_rooms_pack_check;
alter table private.party_rooms add constraint party_rooms_pack_check check(pack='light');
${action}
` : template;
const seed='\ninsert into private.party_cards(id,kind,pack,body,category) values\n'+rows.map(row=>'('+row.map(quote).join(',')+')').join(',\n')+(refresh?'\non conflict(id) do update set kind=excluded.kind,pack=excluded.pack,body=excluded.body,category=excluded.category;\n':';\n');
fs.writeFileSync(destination,prefix+seed);
console.log('PARTY_MIGRATION_BUILT',rows.length,'original cards');
