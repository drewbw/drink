export type Source = { offer_id: string; lease_token: string; url: string; allowed_host: string; expected_names: string[]; size_ml: number; pack_count: number; currency: string };
export type Extracted = { name: string; price: number; currency: string; size_ml: number; pack_count: number; available: boolean; public_single_purchase: boolean; online_price: boolean; price_quote: string; reference_cents?: number };
const normalize = (value: string) => value.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]/g, '');
function titleUnits(name: string) {
  const volume = name.match(/(\d+(?:\.\d+)?)\s*(ml|litres?|ltrs?|l)\b/i);
  const pack = name.match(/(\d+)\s*(?:pack|pk)\b/i) ?? name.match(/(\d+)\s*x\s*\d/i);
  return { size: volume ? Math.round(Number(volume[1]) * (volume[2].toLowerCase() === 'ml' ? 1 : 1000)) : null, pack: Number(pack?.[1] ?? 1) };
}
/** Retailer adapter scopes prices to the main item, excluding recommended products. */
export function extractBigBarrel(markdown: string, source: Source): Extracted {
  const heading = markdown.match(/^# ([^\n]+)$/m);
  if (!heading) throw new Error('product_heading_missing');
  const name = heading[1].trim();
  if (!source.expected_names.some((expected) => normalize(expected) === normalize(name))) throw new Error('product_identity_mismatch');
  const main = markdown.slice(heading.index).split(/\n(?:\*\*Customers|## |\- \[Product description\])/)[0];
  const beforeQuantity = main.split(/\nQty:/i)[0];
  const lines = beforeQuantity.split('\n').map((line) => line.trim());
  const nonMember = lines.filter((line) => /^Non-Members:\s*\$[\d,.]+$/i.test(line));
  const special = lines.filter((line) => /^Special:\s*\$[\d,.]+$/i.test(line));
  const normal = lines.filter((line) => /^\$[\d,.]+$/.test(line));
  const quotes = nonMember.length ? nonMember : special.length ? special : normal;
  if (quotes.length !== 1 || (/Mates Club:/i.test(beforeQuantity) && !nonMember.length)) throw new Error('public_price_ambiguous');
  const price = Number(quotes[0].split('$')[1].replace(/,/g, ''));
  const units = titleUnits(name);
  if (units.size !== source.size_ml || units.pack !== source.pack_count) throw new Error('variant_mismatch');
  if (/choose.*store|select.*store|log.?in.*price/i.test(beforeQuantity)) throw new Error('store_context_required');
  return { name, price, currency: 'NZD', size_ml: source.size_ml, pack_count: source.pack_count,
    available: /\bAdd to cart\b/.test(main) && !/out of stock|sold out|currently unavailable/i.test(main), public_single_purchase: true, online_price: true, price_quote: quotes[0] };
}
export function liquorlandReference(html: string, name: string, cents: number): number | undefined {
  const assignment = /\bwindow\.product\s*=\s*\{/.exec(html);
  if (!assignment) return;
  const start = assignment.index + assignment[0].lastIndexOf('{');
  let depth = 0, quoted = false, escaped = false;
  for (let i = start; i < Math.min(html.length, start + 500000); i++) {
    const ch = html[i];
    if (quoted) { if (escaped) escaped = false; else if (ch === '\\') escaped = true; else if (ch === '"') quoted = false; }
    else if (ch === '"') quoted = true;
    else if (ch === '{') depth++;
    else if (ch === '}' && --depth === 0) {
      try {
        const product = JSON.parse(html.slice(start, i + 1));
        const variants = product.stylecolour?.variants;
        if (normalize(product.description ?? '') !== normalize(name) || !Array.isArray(variants) || variants.length !== 1) return;
        const v = variants[0], reference = Math.round(Number(v.originalunitprice) * 100);
        if (v.showpromoprice === true && Math.round(Number(v.unitprice) * 100) === cents && Number.isFinite(reference) && reference > cents && reference <= 999999) return reference;
      } catch { return; }
      return;
    }
  }
}
export function extractWineCentral(html: string, markdown: string, source: Source): Extracted {
  const scripts = [...html.matchAll(/<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)];
  const records = scripts.flatMap((script) => { try { const value = JSON.parse(script[1]); return Array.isArray(value) ? value : value['@graph'] ?? [value]; } catch { return []; } });
  const product = records.find((p) => ['Product', 'ProductGroup'].includes(p['@type']) && typeof p.name === 'string' && source.expected_names.some((name) => normalize(name) === normalize(p.name)));
  if (!product) throw new Error('structured_product_missing');
  const variants = product['@type'] === 'ProductGroup' ? product.hasVariant : [product];
  if (!Array.isArray(variants) || variants.length !== 1) throw new Error('variant_ambiguous');
  const raw = variants[0].offers;
  const offers = Array.isArray(raw) ? raw : [raw];
  if (offers.length !== 1 || !offers[0] || offers[0]['@type'] !== 'Offer') throw new Error('structured_offer_ambiguous');
  const offer = offers[0], url = new URL(offer.url ?? source.url, source.url), original = new URL(source.url);
  if (url.hostname !== original.hostname || url.pathname !== original.pathname) throw new Error('offer_url_mismatch');
  const price = Number(offer.price);
  const quote = `$${price.toFixed(2)}`;
  const start = markdown.search(/^# /m);
  const cut = source.allowed_host === 'www.liquorland.co.nz' ? /You may also like|Related products|Similar products/i : /\n## |You may also like|Related products/i;
  const section = source.allowed_host === 'www.liquorland.co.nz'
    ? markdown.split(/Related Recipes|You may also like|Related products|Similar products/i)[0]
    : start < 0 ? '' : markdown.slice(start).split(cut)[0];
  if (!section.includes(quote)) throw new Error('price_evidence_missing');
  if (/members?\s*(?:only|price)|club\s*price|subscribe.*save/i.test(section)) throw new Error('conditional_price');
  if (!/^https?:\/\/schema.org\/(InStock|OutOfStock|SoldOut)$/.test(offer.availability)) throw new Error('availability_unknown');
  const units = titleUnits(product.name);
  if (units.size !== source.size_ml || units.pack !== source.pack_count) throw new Error('variant_mismatch');
  return { name: product.name, price, currency: offer.priceCurrency, size_ml: source.size_ml, pack_count: source.pack_count,
    available: offer.availability.endsWith('/InStock'), public_single_purchase: true, online_price: true, price_quote: quote,
    reference_cents: source.allowed_host === 'www.liquorland.co.nz' ? liquorlandReference(html, product.name, Math.round(price * 100)) : undefined };
}
export function validateSource(source: Source) {
  const url = new URL(source.url);
  if (url.protocol !== 'https:' || url.hostname !== source.allowed_host || url.username || url.password || url.port) throw new Error('source_not_allowed');
  // Hard allowlist keeps administrative URL mistakes away from internal networks.
  if (!['bigbarrel.co.nz', 'www.liquorland.co.nz', 'www.winecentral.co.nz', 'thirstyliquorpapakura.co.nz'].includes(url.hostname)) throw new Error('retailer_not_supported');
}
export function validateExtraction(value: unknown, markdown: string, source: Source): Extracted & { cents: number } {
  if (!value || typeof value !== 'object') throw new Error('extraction_missing');
  const e = value as Extracted;
  if (typeof e.name !== 'string' || !source.expected_names.some((name) => normalize(name) === normalize(e.name))) throw new Error('product_identity_mismatch');
  if (e.currency !== source.currency || e.size_ml !== source.size_ml || e.pack_count !== source.pack_count) throw new Error('variant_mismatch');
  if (e.public_single_purchase !== true || e.online_price !== true) throw new Error('conditional_price');
  if (typeof e.available !== 'boolean') throw new Error('availability_unknown');
  if (typeof e.price !== 'number' || !Number.isFinite(e.price) || e.price < 1 || e.price > 9999.99 || Math.abs(e.price * 100 - Math.round(e.price * 100)) > .00001) throw new Error('price_invalid');
  if (typeof e.price_quote !== 'string' || e.price_quote.length < 3 || e.price_quote.length > 300 || !markdown.includes(e.price_quote)) throw new Error('price_evidence_missing');
  const evidencePrices = [...e.price_quote.matchAll(/(?:NZ\s*\$|NZD\s*|\$)\s*([\d,]+(?:\.\d{1,2})?)/gi)].map((match) => Math.round(Number(match[1].replace(/,/g, '')) * 100));
  if (!evidencePrices.includes(Math.round(e.price * 100))) throw new Error('price_evidence_mismatch');
  if (/mates\s*club|members?\s*(?:only|price)|multibuy|buy\s*\d|normally|was\s*\$/i.test(e.price_quote)) throw new Error('conditional_evidence');
  if (!normalize(markdown).includes(normalize(e.name))) throw new Error('name_evidence_missing');
  return { ...e, cents: Math.round(e.price * 100) };
}
