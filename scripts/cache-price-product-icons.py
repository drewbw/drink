"""Package retailer product thumbnails so every catalogue bottle also works offline."""
import concurrent.futures
import json
from pathlib import Path
import urllib.request
from urllib.parse import urlsplit, urlunsplit, parse_qsl, urlencode

ROOT=Path(__file__).resolve().parents[1]
products=json.loads((ROOT/'supabase/seed/bottle-market-nz.json').read_text(encoding='utf-8'))
target=ROOT/'assets/price-products';target.mkdir(exist_ok=True)

def fetch(p):
    source=p['image_url'];url=urlsplit(source);params=dict(parse_qsl(url.query))
    if url.hostname=='www.liquorland.co.nz':params.update(width='160',height='160',canvas='1:1',fit='bounds')
    elif url.hostname=='cdn.shopify.com':params.update(width='160')
    request=urllib.request.Request(urlunsplit(url._replace(query=urlencode(params))),headers={'User-Agent':'DRINK2 product catalogue'})
    with urllib.request.urlopen(request,timeout=25) as response:
        content=response.read(2*1024*1024+1);kind=response.headers.get_content_type()
    if len(content)>2*1024*1024 or not kind.startswith('image/'):raise ValueError('Not a bounded image '+p['slug'])
    extension={'image/jpeg':'jpg','image/png':'png','image/webp':'webp','image/avif':'avif'}.get(kind)
    if extension is None:raise ValueError('Unsupported product image '+kind)
    name=p['slug']+'.'+extension;(target/name).write_bytes(content)
    return source,name,len(content)

with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:results=list(pool.map(fetch,products))
lines=["// Verified NZ catalogue thumbnails. Regenerate with scripts/cache-price-product-icons.py.","export const priceProductIcons: Record<string, number> = {"]
for source,name,_ in results:lines.append('  '+json.dumps(source)+': require('+json.dumps('../../assets/price-products/'+name)+'),')
lines.append('};\n');(ROOT/'src/lib/priceProductIcons.ts').write_text('\n'.join(lines),encoding='utf-8')
print(json.dumps({'packaged_icons':len(results),'bytes':sum(r[2] for r in results)}))
