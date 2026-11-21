import ast,json,re,datetime
from pathlib import Path
scope={}
for file,names in [('scripts/build-price-catalogue.py',{'units'}),('scripts/build-bottle-market.py',{'key'})]:
 tree=ast.parse(Path(file).read_text(encoding='utf-8'));nodes=[n for n in tree.body if isinstance(n,(ast.Import,ast.ImportFrom)) or isinstance(n,ast.FunctionDef) and n.name in names];exec(compile(ast.Module(body=nodes,type_ignores=[]),file,'exec'),scope)
key,units=scope['key'],scope['units'];existing=json.loads(Path('supabase/seed/bottle-market-nz.json').read_text(encoding='utf-8'))+json.loads(Path('supabase/seed/catalogue-expansion-nz.json').read_text(encoding='utf-8'))
seen={key(dict(p,url=p.get('url') or p['offers'][0]['url'])) for p in existing};urls={o['url'] for p in existing for o in p.get('offers',[p])};out=[]
spirit_tags={'spirits','whiskey','whisky','bourbon','vodka','rum','gin','tequila','brandy','liquors','liqueur','liqueurs','cognac'}
for page in range(1,5):
 f=Path(f'.codex-audit/price-catalogue/spirits-fresh-{page}.json');observed=datetime.datetime.fromtimestamp(f.stat().st_mtime,datetime.timezone.utc).isoformat()
 for p in json.loads(f.read_text())['products']:
  tags={t.lower() for t in p['tags']};size=units(p['title']);variants=p['variants'];images=p['images'];url='https://thirstyliquorpapakura.co.nz/products/'+p['handle']
  if not tags.intersection(spirit_tags) or tags.intersection({'rtd','mixers','wine','beer','beer-cider'}) or not size or size[1]!=1 or len(variants)!=1 or not images or url in urls:continue
  if re.search(r'\b(?:bundle|two for|non.alcohol|alcohol.free)\b',p['title'],re.I):continue
  v=variants[0];price=round(float(v['price'])*100)
  if not 500<=price<=999999:continue
  item=dict(slug='tlp-'+str(p['id']),name=p['title'],category='Spirits',size_ml=size[0],pack_count=1,retailer='Thirsty Liquor · Papakura',scope='Thirsty Liquor Papakura · online listing',url=url,image_url=images[0]['src'],price_cents=price,available=bool(v['available']),observed_at=observed)
  k=key(item)
  if k in seen:continue
  seen.add(k);urls.add(url);out.append(item)
for page in range(1,4):
 f=Path(f'.codex-audit/price-catalogue/spirits-wc-{page}.json');observed=datetime.datetime.fromtimestamp(f.stat().st_mtime,datetime.timezone.utc).isoformat()
 for p in json.loads(f.read_text())['products']:
  title=p['title'];size=units(title);vs=p['variants'];images=p['images'];url='https://www.winecentral.co.nz/products/'+p['handle']
  if not size or size[1]!=1 or not 200<=size[0]<=4500 or len(vs)!=1 or not images or url in urls:continue
  if re.search(r'\b(?:bundle|gift ?set|mixers?|non.alcohol|alcohol.free|0(?:\.0)?\s*%)\b',title,re.I):continue
  v=vs[0];price=round(float(v['price'])*100)
  if not 500<=price<=999999:continue
  item=dict(slug='wc-'+str(p['id']),name=title,category='Spirits',size_ml=size[0],pack_count=1,retailer='Wine Central',scope='Wine Central · online listing',url=url,image_url=images[0]['src'],price_cents=price,available=bool(v['available']),observed_at=observed)
  k=key(item)
  if k in seen:continue
  seen.add(k);urls.add(url);out.append(item)
Path('supabase/seed/spirits-expansion-20261108.json').write_text(json.dumps(out,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
old=Path('supabase/migrations/20261107044457_expand_drink_catalogue.sql').read_text(encoding='utf-8');loop=old[old.index(' for item in select'):].replace("values(offer,'thirstyliquorpapakura.co.nz',", "values(offer,substring(item->>'url' from '^https://([^/]+)'),");sql='-- Verified exact single-bottle spirit listings; followed products use the existing bounded collector.\ndo $catalogue$\ndeclare entries jsonb := $data$'+json.dumps(out,ensure_ascii=False,separators=(',',':'))+'$data$::jsonb; item jsonb; product uuid; offer uuid;\nbegin\n'+loop
Path('supabase/migrations/20261108043000_expand_verified_spirits.sql').write_text(sql,encoding='utf-8');print('New verified spirits:',len(out));print([p['name'] for p in out[:8]])
