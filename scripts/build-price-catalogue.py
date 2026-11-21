"""Build a reviewed 100-item catalogue from saved public retailer responses.

Inputs live in .codex-audit/price-catalogue, never include secrets, and are fetched
from the documented public source URLs. This produces data, not a sales ranking.
"""
import datetime
import hashlib
import json
import re
from collections import Counter
from pathlib import Path
from urllib.parse import urlparse

ROOT = Path(__file__).resolve().parents[1]
AUDIT = ROOT / '.codex-audit' / 'price-catalogue'
OUT = ROOT / 'supabase' / 'seed' / 'price-catalogue-nz.json'


def units(title):
    volume = re.search(r'(\d+(?:\.\d+)?)\s*(ml|litres?|ltrs?|l)\b', title, re.I)
    if not volume:
        return None
    size = round(float(volume[1]) * (1 if volume[2].lower() == 'ml' else 1000))
    pack = re.search(r'(\d+)\s*(?:pack|pk)\b', title, re.I) or re.search(r'(\d+)\s*x\s*\d', title, re.I)
    count = int(pack[1]) if pack else 1
    return (size, count) if 1 <= size <= 10000 and 1 <= count <= 100 else None


def category(title, count):
    t = title.lower()
    if re.search(r'bourbon.*cola|woodstock.*(?:%|cola)|vodka.*soda|smirnoff.*(?:soda|ice)|long white|pals |premix|kgb |cody|jack.*(?:cola|coca)|canadian club.*dry', t):
        return 'RTDs'
    if re.search(r'corona|heineken|lager|carlsberg|kingfisher|budweiser|steinlager|speight|export |tui |guinness|asahi|beer|panhead|monteith|sawmill', t):
        return 'Beer'
    if re.search(r'wine|shiraz|sauv|blanc|pinot|riesling|chardon|merlot|rose|rosé|prosecco|champagne|lindauer', t):
        return 'Wine'
    return 'RTDs' if count > 1 else 'Spirits'


def priority(title):
    brands = ['smirnoff', 'absolut', 'gordon', 'jack daniel', 'jim beam', 'coruba', 'heineken', 'corona', 'steinlager', 'speight', 'export', 'pals', 'long white', 'woodstock', 'bacardi', 'johnnie walker', 'tanqueray', 'canadian club', 'oyster bay', 'ned', 'moet', 'chivas', 'woodford', 'el jimador']
    t = title.lower()
    return next((i for i, brand in enumerate(brands) if brand in t), 100)


def build():
    now = datetime.datetime.now(datetime.timezone.utc).isoformat()
    existing = json.loads((AUDIT / 'existing.json').read_text(encoding='utf-8'))
    entries = []
    for p in existing:
        p.update(expected_names=[], existing=True)
        entries.append(p)
    selected_ll = []
    for filename, group, wanted in [('liquorland', 'Spirits', 20), ('liquorland_beer', 'Beer', 12), ('liquorland_wine', 'Wine', 10), ('liquorland_rtd', 'RTDs', 8)]:
        text = (AUDIT / (filename + '.txt')).read_text(encoding='utf-8')
        start = text.index('...{', text.index('window.category =')) + 3
        products, _ = json.JSONDecoder().raw_decode(text[start:])
        choices = []
        for p in products['items']:
            title = p['description'].strip()
            unit = units(title)
            if not unit or re.search(r'\b0(?:\.0)?\s*%|alcohol.free|non.alcohol', title, re.I):
                continue
            if title == 'Absolut Vodka Original 700ml':
                continue  # Same variant already represented by the existing canonical product.
            variant = p['stylecolour']['variants']
            if len(variant) != 1 or not p['stylecolour'].get('primaryimage'):
                continue
            value = round(float(variant[0]['unitprice']) * 100)
            if not 100 <= value <= 999999:
                continue
            choices.append(dict(slug='ll-' + str(p['style']), name=title, category=group, size_ml=unit[0], pack_count=unit[1], retailer='Liquorland', scope='Advertised price · confirm store', url='https://www.liquorland.co.nz' + p['stylecolour']['url'], image_url=p['stylecolour']['primaryimage']['src'], price_cents=value, available=bool(p['availability']['available']), observed_at=now, expected_names=[title], existing=False))
        choices.sort(key=lambda p: priority(p['name']))
        if len(choices) < wanted:
            raise RuntimeError(f'{filename}: only {len(choices)} eligible products')
        selected_ll.extend(choices[:wanted])
    entries.extend(selected_ll)

    products = json.loads((AUDIT / 'thirsty_papakura_250.txt').read_text(encoding='utf-8'))['products']
    choices = []
    for p in products:
        title = p['title'].strip()
        unit = units(title)
        if not unit or len(p['variants']) != 1 or not p['images'] or re.search(r'\btwo for\b|\bbundle\b|\b0(?:\.0)?%|alcohol.free|non.alcohol', title, re.I):
            continue
        if re.sub(r'[^a-z0-9]', '', title.lower()) == 'smirnoffred700ml':
            continue
        variant = p['variants'][0]
        value = round(float(variant['price']) * 100)
        if not 100 <= value <= 999999:
            continue
        choices.append(dict(slug='tlp-' + str(p['id']), name=title, category=category(title,unit[1]), size_ml=unit[0], pack_count=unit[1], retailer='Thirsty Liquor · Papakura', scope='Thirsty Liquor Papakura · online listing', url='https://thirstyliquorpapakura.co.nz/products/' + p['handle'], image_url=p['images'][0]['src'], price_cents=value, available=bool(variant['available']), observed_at=now, expected_names=[title], existing=False))
    choices.sort(key=lambda p: (priority(p['name']), p['name']))
    required = 100 - len(entries)
    if len(choices) < required:
        raise RuntimeError(f'Only {len(choices)} eligible Thirsty Liquor products')
    entries.extend(choices[:required])
    entries.sort(key=lambda p: (priority(p['name']), p['name']))
    assert len(entries) == 100
    assert len({p['slug'] for p in entries}) == 100
    for i, p in enumerate(entries):
        p['rank'] = i + 1
        assert urlparse(p['image_url']).scheme == 'https'
        assert urlparse(p['url']).hostname in ['bigbarrel.co.nz','www.liquorland.co.nz','thirstyliquorpapakura.co.nz']
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(entries, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    hashes = {f.name: hashlib.sha256(f.read_bytes()).hexdigest() for f in AUDIT.glob('*.txt')}
    (AUDIT / 'provenance.json').write_text(json.dumps({'built_at':now, 'source_hashes':hashes,'selection':'Curated brand-priority catalogue; not a sales ranking'},indent=2),encoding='utf-8')
    print(json.dumps({'count':len(entries),'retailers':dict(Counter(p['retailer'] for p in entries)), 'categories':dict(Counter(p['category'] for p in entries))}))


if __name__ == '__main__':
    build()
