// A content-only refresh. Existing room decks keep their original card IDs and text.
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), ts = require('typescript');
const cache = new Map();
function load(file) {
  file = path.resolve(file);
  if (cache.has(file)) return cache.get(file);
  const exports = {};
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, { exports, require: id => load(path.resolve(path.dirname(file), id + '.ts')) });
  cache.set(file, exports); return exports;
}
const catalogue = load('src/lib/partyCatalogue.ts').PARTY_CATALOGUE;
const destination = process.argv[2];
if (!destination || !fs.existsSync(destination) || !destination.endsWith('_party_social_refresh.sql')) throw Error('Pass the CLI-created party_social_refresh migration path.');
const kinds = ['likely', 'never', 'rather', 'quickfire'];
const quote = value => "'" + String(value).replaceAll("'", "''") + "'";
const rows = [];
for (const [group, kind] of kinds.entries()) catalogue[kind].forEach((card, index) => {
  rows.push(`(${100000 + group * 10000 + index},${quote(kind)},'light',${quote(card.text)},${quote(card.category)},${quote(JSON.stringify(card.choices ?? []))}::jsonb,${quote(JSON.stringify(card.forbidden ?? []))}::jsonb,true)`);
});
const values = rows.join(',\n');
const sql = `-- New games use the edited social deck. In-flight decks are not rewritten.\n
alter table private.party_cards add column if not exists active boolean not null default true;
update private.party_cards set active=false where kind in ('likely','never','rather','quickfire');
insert into private.party_cards(id,kind,pack,body,category,choices,forbidden,active) values
${values}
on conflict(id) do update set kind=excluded.kind,pack=excluded.pack,body=excluded.body,category=excluded.category,choices=excluded.choices,forbidden=excluded.forbidden,active=true;

do $refresh$
declare definition text:=pg_get_functiondef('private.party_action(uuid,text,jsonb)'::regprocedure);
needle text:='c.kind=payload->>''kind'' and c.pack=''light''';
begin
  if position(needle in definition)=0 then raise exception 'Party deck selection changed; review the refresh migration'; end if;
  if position(needle || ' and c.active' in definition)=0 then
    execute replace(definition,needle,needle || ' and c.active');
  end if;
end $refresh$;
`;
fs.writeFileSync(destination, sql);
const verification = `with expected(id,kind,pack,body,category,choices,forbidden,active) as (values\n${values}\n)
select count(*) as expected_cards,
count(*) filter(where c.id is null or (c.kind,c.pack,c.body,c.category,c.choices,c.forbidden,c.active) is distinct from (e.kind,e.pack,e.body,e.category,e.choices,e.forbidden,e.active)) as mismatches
from expected e left join private.party_cards c using(id);`;
fs.writeFileSync('.codex-audit/party-social-verification.sql', verification);
console.log(JSON.stringify({ cards: rows.length, activeGames: Object.fromEntries(kinds.map(kind => [kind, catalogue[kind].length])), totalActive: Object.values(catalogue).reduce((n, cards) => n + cards.length, 0) }));
