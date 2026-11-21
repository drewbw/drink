"""Group only verified exact-size/pack/variant matches; never use fuzzy AI price joins."""
import datetime
import json
import re
import runpy
import unicodedata
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
AUDIT = ROOT / '.codex-audit' / 'price-catalogue'
helpers = runpy.run_path(str(ROOT / 'scripts' / 'build-price-catalogue.py'))
units, category, priority = helpers['units'], helpers['category'], helpers['priority']


def key(p):
    title = unicodedata.normalize('NFKD', p['name']).encode('ascii','ignore').decode().lower()
    package = 'can' if re.search(r'\bcan',title) else 'bottle' if re.search(r'bottl|\bbtls?\b',title+' '+p['url']) else 'bottle' if p['category'] in ['Spirits','Wine'] else 'unknown'
    title = re.sub(r'\d+(?:\.\d+)?\s*(?:ml|litres?|ltrs?|l)\b',' ',title)
    title = re.sub(r'\d+\s*(?:pack|pk)\b|\d+\s*x\s*(?=\d)',' ',title)
    title = re.sub(r'\b(?:bottles?|btls?|cans?)\b',' ',title)
    compact = re.sub(r'[^a-z0-9]','',title)
    aliases = {
      'smirnoffredvodka':'smirnoff-original-vodka','smirnoffvodka':'smirnoff-original-vodka','smirnoffred':'smirnoff-original-vodka',
      'absolutoriginalvodka':'absolut-original-vodka','absolutvodkaoriginal':'absolut-original-vodka','absolutvodka':'absolut-original-vodka','absolut':'absolut-original-vodka',
      'gordonslondondrygin':'gordons-london-dry-gin','gordonsgin':'gordons-london-dry-gin','gordonsdrygin':'gordons-london-dry-gin',
      'speightsgold':'speights-gold','speightsgoldmedalale':'speights-gold',
      'oysterbaysauvignonblanc':'oyster-bay-sauvignon-blanc','oysterbaymarlboroughsauvignonblanc':'oyster-bay-sauvignon-blanc','oysterbaysauvblanc':'oyster-bay-sauvignon-blanc',
      'corubagoldrum':'coruba-gold','corubagold':'coruba-gold','corubadarkrum':'coruba-dark','coruba':'coruba-dark',
      'captainmorganspicedrum':'captain-morgan-spiced','captainmorganspiced':'captain-morgan-spiced',
      'bacardiwhiterum':'bacardi-white','bacardiwhite':'bacardi-white',
      'chivasregal12yoblendedscotchwhisky':'chivas-12','chivasregal12yr':'chivas-12',
    }
    name = aliases.get(compact) or '-'.join(sorted(re.findall(r'[a-z0-9]+',title)))
    return f"{p['category']}:{name}:{p['size_ml']}:{p['pack_count']}:{package}"


def captured(file):
    return datetime.datetime.fromtimestamp(file.stat().st_mtime,datetime.timezone.utc).isoformat()


def build():
    base = json.loads((ROOT/'supabase/seed/price-catalogue-nz.json').read_text(encoding='utf-8'))
    watched = set(json.loads((AUDIT/'watched-slugs.json').read_text(encoding='utf-8')))
    pool = {p['url']:dict(p,base=True) for p in base}
    for file,group in [('liquorland_latest','Spirits'),('liquorland_beer_latest','Beer'),('liquorland_wine_latest','Wine'),('liquorland_rtd','RTDs')]:
        path=AUDIT/(file+'.txt');text=path.read_text(encoding='utf-8');start=text.index('...{',text.index('window.category ='))+3
        document,_=json.JSONDecoder().raw_decode(text[start:])
        for p in document['items']:
            size=units(p['description']); variants=p['stylecolour']['variants'];image=p['stylecolour'].get('primaryimage',{}).get('src')
            if not size or len(variants)!=1 or not image or re.search(r'\b0(?:\.0)?\s*%|alcohol.free|non.alcohol',p['description'],re.I):continue
            v=variants[0];price=round(float(v['unitprice'])*100)
            if not 100<=price<=999999:continue
            url='https://www.liquorland.co.nz'+p['stylecolour']['url']
            reference=round(float(v.get('originalunitprice') or 0)*100)
            old=pool.get(url,{})
            pool[url]=dict(slug=old.get('slug','ll-'+p['style']),name=p['description'],category=group,size_ml=size[0],pack_count=size[1],retailer='Liquorland',scope='Advertised price · confirm store',url=url,image_url=image,price_cents=price,reference_cents=reference if v.get('showpromoprice') and reference>price else None,available=bool(p['availability']['available']),observed_at=captured(path),expected_names=[p['description']],base=old.get('base',False))
    path=AUDIT/'liquorland_product.txt'
    text=path.read_text(encoding='utf-8');start=text.index('{',text.index('window.product ='));p,_=json.JSONDecoder().raw_decode(text[start:]);size=units(p['description']);v=p['stylecolour']['variants'][0]
    url='https://www.liquorland.co.nz'+p['stylecolour']['url']
    pool[url]=dict(slug='ll-'+p['style'],name=p['description'],category='Spirits',size_ml=size[0],pack_count=size[1],retailer='Liquorland',scope='Advertised price · confirm store',url=url,image_url=p['stylecolour']['primaryimage']['src'],price_cents=round(float(v['unitprice'])*100),reference_cents=None,available=bool(p['availability']['available']),observed_at=captured(path),expected_names=[p['description']],base=False)
    for filename in ['thirsty_papakura_250','thirsty_papakura_page2','thirsty_papakura_page3']:
        path=AUDIT/(filename+'.txt')
        for p in json.loads(path.read_text(encoding='utf-8'))['products']:
            size=units(p['title'])
            if not size or len(p['variants'])!=1 or not p['images'] or re.search(r'\btwo for\b|\bbundle\b|\b0(?:\.0)?\s*%|alcohol.free|non.alcohol',p['title'],re.I):continue
            v=p['variants'][0];price=round(float(v['price'])*100)
            if not 100<=price<=999999:continue
            url='https://thirstyliquorpapakura.co.nz/products/'+p['handle'];old=pool.get(url,{})
            pool[url]=dict(slug=old.get('slug','tlp-'+str(p['id'])),name=p['title'],category=category(p['title'],size[1]),size_ml=size[0],pack_count=size[1],retailer='Thirsty Liquor · Papakura',scope='Thirsty Liquor Papakura · online listing',url=url,image_url=p['images'][0]['src'],price_cents=price,available=bool(v['available']),observed_at=captured(path),expected_names=[p['title']],base=old.get('base',False))
    groups={}
    for p in pool.values():groups.setdefault(key(p),[]).append(p)
    chosen=[g for g in groups.values() if any(p.get('base') for p in g)]
    fillers=sorted([g for g in groups.values() if not any(p.get('base') for p in g)],key=lambda g:(-len({p['retailer'] for p in g}),min(priority(p['name']) for p in g)))
    chosen.extend(fillers[:100-len(chosen)])
    records=[]
    for group in chosen:
        group.sort(key=lambda p:(p['slug'] not in watched,not p.get('base'),p.get('rank',999),p['slug']))
        root=group[0]; aliases=[p['slug'] for p in group if p.get('base') and p['slug']!=root['slug']]
        record=dict(root,aliases=aliases,offers=group)
        # Explicitly reviewed popular-brand sale sources, not an invented sales ranking.
        for offer in group:
            offer['featured']=offer['retailer']=='Liquorland' and offer['name'] in ["Smirnoff Vodka 1L","Gordon's London Dry Gin 1L","Heineken 24 Pack Bottles 330ml"]
        records.append(record)
    records.sort(key=lambda p:(priority(p['name']),p.get('rank',999),p['name']))
    for index,p in enumerate(records):p['rank']=index+1
    assert len(records)==100 and all(p.get('image_url') for p in records)
    (ROOT/'supabase/seed/bottle-market-nz.json').write_text(json.dumps(records,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
    print(json.dumps({'bottles':len(records),'offers':sum(len(p['offers']) for p in records),'multi_retailer':sum(len({o['retailer'] for o in p['offers']})>1 for p in records),'aliases':[a for p in records for a in p['aliases']],'featured':sum(o['featured'] for p in records for o in p['offers'])}))


if __name__=='__main__':build()
