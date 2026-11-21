import json,re,runpy,datetime
from pathlib import Path
root=Path('.');audit=root/'.codex-audit/price-catalogue';h=runpy.run_path(str(root/'scripts/build-bottle-market.py')); units,category,key=h['units'],h['category'],h['key'];base=json.loads((root/'supabase/seed/bottle-market-nz.json').read_text(encoding='utf-8'));seen={key(p) for p in base};urls={o['url'] for p in base for o in p['offers']};out=[]
allowed={'spirits','wine','beer-cider','beer','rtd','whiskey','bourbon','vodka','rum','gin','tequila','brandy','cider','bubbles','liquors'}
for name in ['thirsty_papakura_250','thirsty_papakura_page2','thirsty_papakura_page3']:
 f=audit/(name+'.txt');observed=datetime.datetime.fromtimestamp(f.stat().st_mtime,datetime.timezone.utc).isoformat()
 for p in json.loads(f.read_text(encoding='utf-8'))['products']:
  title=p['title'];tags={x.lower() for x in p['tags']};size=units(title);variants=p['variants'];images=p['images'];url='https://thirstyliquorpapakura.co.nz/products/'+p['handle']
  if not tags.intersection(allowed) or 'mixers' in tags or not size or len(variants)!=1 or not images or url in urls or re.search(r'\b(?:bundle|two for|0(?:\.0)?\s*%|non.alcohol|alcohol.free)\b',title,re.I):continue
  v=variants[0]
  try:price=round(float(v['price'])*100)
  except (ValueError,TypeError):continue
  if not 100<=price<=999999:continue
  cat='Wine' if 'wine' in tags or 'bubbles' in tags else 'Beer' if tags.intersection({'beer-cider','beer','cider'}) else 'RTDs' if 'rtd' in tags else 'Spirits'
  item=dict(slug='tlp-'+str(p['id']),name=title,category=cat,size_ml=size[0],pack_count=size[1],retailer='Thirsty Liquor · Papakura',scope='Thirsty Liquor Papakura · online listing',url=url,image_url=images[0]['src'],price_cents=price,available=bool(v['available']),observed_at=observed)
  k=key(item)
  if k in seen:continue
  seen.add(k);urls.add(url);out.append(item)
  if len(out)>=250:break
 if len(out)>=250:break
(root/'supabase/seed/catalogue-expansion-nz.json').write_text(json.dumps(out,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print('Verified retailer tagged candidates:',len(out))
