import { getSessionUser, supabase } from './supabase';
import { withTimeout } from './network';
import { formatVolume } from './units';

export type PricePoint = { at: string; cents: number; available?: boolean; breakBefore?: boolean };
export type MarketOffer = {
  id: string; retailer: string; scope: string; url: string; cents: number | null;
  previous_cents: number | null; checked_at: string | null; available: boolean;
  history: PricePoint[]; deal_version?: number; reference_cents?: number | null; reference_checked_at?: string | null;
};
export type MarketProduct = {
  id: string; name: string; category: string; size_ml: number; pack_count: number;
  country: string; currency: string; offers: MarketOffer[]; image_url?: string | null;
  catalogue_retailer?: string; catalogue_scope?: string; catalogue_price_cents?: number | null; alias_ids?: string[]; sale_offer_id?: string;
};
export type PriceAlertMode = 'ringtone' | 'notification';
export type PriceWatch = { product_id: string; target_cents: number | null; alerts: boolean; alert_mode?: PriceAlertMode };
export type PriceCountry = 'NZ' | 'AU';
export type MarketSnapshot = { products: MarketProduct[]; watches: PriceWatch[]; enabled: boolean; platinum?: boolean; suggested?: MarketProduct[]; country?: PriceCountry; country_chosen?: boolean };

/** The stores each market reads, for the country picker. */
export const PRICE_COUNTRIES: Record<PriceCountry, { name: string; currency: string; stores: string }> = {
  NZ: { name: 'New Zealand', currency: 'NZD', stores: 'Liquorland, Big Barrel, Thirsty Liquor and Wine Central' },
  AU: { name: 'Australia', currency: 'AUD', stores: 'Dan Murphy’s and Liquorland' },
};
/** Prices format in the market's own currency; a member only ever sees one country's shelves at a time. */
let activeCurrency = 'NZD';
export type HomePriceMarket = { drops: MarketProduct[]; sales: MarketProduct[] };
export type PriceHistoryPeriod = 'all' | '1d' | '1w' | '1m' | '3m' | '1y';
export type PriceObservation = PricePoint & { offer_id: string; retailer: string; available: boolean };
export type HistoryCursor = { at: string; offer_id: string };
export type BottlePriceHistory = {
  product: MarketProduct; period: PriceHistoryPeriod; as_of: string;
  summary: { count: number; first_at: string | null; last_at: string | null; low_cents: number | null; high_cents: number | null };
  series: { offer_id: string; retailer: string; points: PricePoint[] }[];
  observations: PriceObservation[]; next: HistoryCursor | null;
};

export async function getBottlePriceHistory(productId: string, options: { period?: PriceHistoryPeriod; offerId?: string | null; cursor?: HistoryCursor | null; asOf?: string | null } = {}): Promise<BottlePriceHistory> {
  if (!supabase) throw new Error('Connect to drink2 to load price history.');
  const { data, error } = await withTimeout(supabase.rpc('get_bottle_price_history', {
    bottle: productId, period: options.period ?? 'all', retailer_offer: options.offerId ?? null,
    before_at: options.cursor?.at ?? null, before_offer: options.cursor?.offer_id ?? null, as_of: options.asOf ?? null,
  }), 15000);
  if (error || !data?.product || !Array.isArray(data.observations) || !Array.isArray(data.series)) throw new Error('Could not load price history. Please try again.');
  return data as BottlePriceHistory;
}

export async function getHomePriceMarket(): Promise<HomePriceMarket> {
  if (!supabase) return { drops: [], sales: [] };
  const { data, error } = await withTimeout(supabase.rpc('get_home_price_market'),10000);
  if (error || !data || !Array.isArray(data.drops) || !Array.isArray(data.sales)) throw new Error('Market updates unavailable.');
  return data as HomePriceMarket;
}

export async function getPriceMarket(country?: PriceCountry): Promise<MarketSnapshot> {
  if (!supabase) throw new Error('Connect to drink2 to load prices.');
  const { data, error } = await withTimeout(supabase.rpc('get_price_market_v2', { market_country: country ?? null }), 15000);
  if (error) throw new Error(error.code === 'PGRST202' ? 'Price tracking is being connected. Please try again shortly.' : 'Could not refresh prices. Pull down to try again.');
  if (!data || !Array.isArray(data.products) || !Array.isArray(data.watches)) throw new Error('Your market session could not be restored. Please sign in again.');
  const snapshot = data as MarketSnapshot;
  activeCurrency = PRICE_COUNTRIES[snapshot.country ?? 'NZ'].currency;
  return snapshot;
}

/** The member's saved market country, or null if they haven't chosen one yet. */
export async function getPriceCountry(): Promise<PriceCountry | null> {
  if (!supabase) return null;
  const { data } = await getSessionUser();
  if (!data.user) return null;
  const { data: row } = await withTimeout(supabase.from('notification_preferences').select('price_country').eq('user_id', data.user.id).maybeSingle());
  const value = (row as { price_country?: string | null } | null)?.price_country;
  return value === 'NZ' || value === 'AU' ? value : null;
}

/** Saves the member's market country (asked the first time they open the market; changeable in Settings). */
export async function setPriceCountry(country: PriceCountry) {
  if (!supabase) throw new Error('Connect to drink2 first.');
  const { error } = await withTimeout(supabase.rpc('set_price_country', { country }));
  if (error) throw new Error('Could not save your country. Please try again.');
  activeCurrency = PRICE_COUNTRIES[country].currency;
}

export async function getPriceCatalogue(country?: PriceCountry): Promise<MarketProduct[]> {
  if (!supabase) throw new Error('Connect to drink2 to search drinks.');
  const { data, error } = await withTimeout(supabase.rpc('get_price_catalogue', { market_country: country ?? null }), 15000);
  if (error || !Array.isArray(data)) throw new Error('Could not load drinks. Please try again.');
  return data as MarketProduct[];
}

export async function savePriceWatch(productId: string, watch: { target_cents: number | null; alerts: boolean; alert_mode?: PriceAlertMode } | null) {
  if (!supabase) throw new Error('Please sign in again.');
  const { data } = await getSessionUser();
  if (!data.user) throw new Error('Please sign in again.');
  const query = watch
    ? supabase.rpc('set_price_monitor', { watched_product: productId, price_target: watch.target_cents, alert_style: watch.alert_mode ?? 'notification' })
    : supabase.from('price_watches').delete().eq('user_id', data.user.id).eq('product_id', productId);
  const { error } = await withTimeout(query);
  if (error) throw new Error((error as { hint?: string }).hint === 'platinum_required' ? 'Price monitors are a drink2 Platinum feature.' : 'Could not save your watchlist. Please try again.');
}

// One formatter per currency: building an Intl formatter is slow, and this runs for every price on screen.
const moneyFormats = new Map<string, Intl.NumberFormat>();
export function money(cents: number | null, currency = activeCurrency) {
  if (cents == null) return '—';
  let format = moneyFormats.get(currency);
  // Each market in its own locale, so both read "$49.00" rather than "A$49.00".
  if (!format) { format = new Intl.NumberFormat(currency === 'AUD' ? 'en-AU' : 'en-NZ', { style: 'currency', currency, minimumFractionDigits: 2 }); moneyFormats.set(currency, format); }
  return format.format(cents / 100);
}
export function priceProductImageUrl(uri: string, size: number) {
  try {
    const url = new URL(uri);
    if (url.protocol !== 'https:') return null;
    if (url.hostname === 'www.liquorland.co.nz') {
      url.searchParams.set('width', String(size)); url.searchParams.set('height', String(size));
      url.searchParams.set('canvas', '1:1'); url.searchParams.set('fit', 'bounds');
    } else if (url.hostname === 'cdn.shopify.com') url.searchParams.set('width', String(size));
    return url.toString();
  } catch { return null; }
}
/** Prices are checked once a day, so a quote stays current for a day plus a little slack. */
export const QUOTE_MAX_AGE = 26 * 3600000;
export function freshOffer(offer: MarketOffer, now = Date.now(), maxAge = QUOTE_MAX_AGE) {
  const age = now - Date.parse(offer.checked_at ?? '');
  return offer.cents != null && Number.isFinite(offer.cents) && offer.cents > 0 && offer.available && age >= -60000 && age < maxAge;
}
export function bottleSize(product: MarketProduct) {
  const size = formatVolume(product.size_ml);
  return product.pack_count > 1 ? `${product.pack_count} × ${size}` : size;
}
const HISTORY_WINDOW = Number.POSITIVE_INFINITY;
export const GREAT_DEAL_PERCENT = 20;

/** Search can show a last verified price without passing it off as a live quote. */
export function catalogueOffer(product: MarketProduct, now = Date.now()) {
  const fresh = bestOffer(product, now);
  if (fresh) return { offer: fresh, current: true };
  const offer = product.offers.filter((o) => o.cents != null && Number.isFinite(o.cents) && o.cents > 0 && Number.isFinite(Date.parse(o.checked_at ?? '')) && Date.parse(o.checked_at!) <= now + 60000)
    .sort((a, b) => Number(b.available) - Number(a.available) || a.cents! - b.cents!)[0];
  return { offer, current: false };
}
function recordedQuotes(offer: MarketOffer) {
  return [...offer.history, ...(offer.cents != null && offer.checked_at ? [{ at: offer.checked_at, cents: offer.cents, available: offer.available }] : [])];
}
/** Chart display can sample extrema, but never clips away the beginning of the recorded history. */
function chartHistory(points: PricePoint[], now: number): PricePoint[] {
  const recorded = points;
  if (recorded.length <= 360) return recorded;
  const selected = new Set([0, recorded.length - 1]);
  const stride = Math.ceil((recorded.length - 2) / 178);
  for (let start = 1; start < recorded.length - 1; start += stride) {
    let low = start, high = start;
    for (let i = start; i < Math.min(start + stride, recorded.length - 1); i++) {
      if (recorded[i].cents < recorded[low].cents) low = i;
      if (recorded[i].cents > recorded[high].cents) high = i;
      if (recorded[i].breakBefore) { selected.add(i); selected.add(i - 1); }
    }
    selected.add(low); selected.add(high);
  }
  return [...selected].sort((a, b) => a - b).map((i) => recorded[i]);
}
export function offerPriceSeries(offer: MarketOffer, now = Date.now()): PricePoint[] {
  const observations = recordedQuotes(offer).filter((p) => Number.isFinite(p.cents) && p.cents > 0 && Number.isFinite(Date.parse(p.at)) && Date.parse(p.at) <= now + 60000)
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  const points: PricePoint[] = [];
  let gap = false;
  for (const point of observations) {
    if (point.available === false) { gap = true; continue; }
    const next = { ...point, breakBefore: gap };
    if (points.at(-1)?.at === point.at) points[points.length - 1] = next; else points.push(next);
    gap = false;
  }
  return chartHistory(points, now);
}
export function marketPriceSeries(product: MarketProduct, now = Date.now()): PricePoint[] {
  const events = product.offers.flatMap((offer) => recordedQuotes(offer).map((p) => ({ ...p, offer: offer.id })))
    .filter((p) => Number.isFinite(p.cents) && p.cents>0 && Number.isFinite(Date.parse(p.at)) && Date.parse(p.at)<=now+60000)
    .sort((a,b) => Date.parse(a.at)-Date.parse(b.at));
  const quotes = new Map<string, PricePoint>();
  const points: PricePoint[]=[];
  let gap = false;
  for (const event of events) {
    if (event.available === false) quotes.delete(event.offer); else quotes.set(event.offer,event);
    const prices = [...quotes.values()].filter((p) => Date.parse(event.at)-Date.parse(p.at)<QUOTE_MAX_AGE).map((p) => p.cents);
    if (!prices.length) { gap = true; continue; }
    const point: PricePoint={at:event.at,cents:Math.min(...prices),breakBefore:gap};
    if (points.at(-1)?.at===point.at) points[points.length-1]=point; else points.push(point);
    gap = false;
  }
  return chartHistory(points, now);
}
export function priceMovement(product: MarketProduct, now=Date.now(), period = HISTORY_WINDOW) {
  const points=marketPriceSeries(product,now), current=bestOffer(product,now);
  const periodPoints = points.filter((p) => Date.parse(p.at) >= now - period);
  if (!current || periodPoints.length<2) return {points,cents:0,percent:0,direction:'flat' as const};
  const first=periodPoints[0].cents, cents=current.cents!-first;
  return {points,cents,percent:Math.abs(cents)/first*100,direction:cents<0?'down' as const:cents>0?'up' as const:'flat' as const};
}
export function homeSaleOffer(product: MarketProduct, now=Date.now()) {
  return product.offers.find((o) => (!product.sale_offer_id || o.id===product.sale_offer_id) && freshOffer(o,now,QUOTE_MAX_AGE+3600000) && o.reference_cents!=null && o.reference_cents>o.cents! && Date.parse(o.reference_checked_at??'')>now-QUOTE_MAX_AGE-3600000);
}
export function isGreatDeal(product: MarketProduct, offer: MarketOffer, now = Date.now()) {
  if (!freshOffer(offer, now, QUOTE_MAX_AGE + 3600000)) return false;
  const reference = homeSaleOffer({ ...product, sale_offer_id: offer.id }, now)?.reference_cents;
  const first = offerPriceSeries(offer, now)[0]?.cents;
  return [reference, first].some((baseline) => baseline != null && baseline > 0 && (baseline - offer.cents!) * 100 >= baseline * GREAT_DEAL_PERCENT);
}
export function retailerWebsite(offer: MarketOffer) {
  try {
    const url = new URL(offer.url);
    if (url.protocol === 'https:' && !url.username && !url.password && !url.port && ['bigbarrel.co.nz', 'www.liquorland.co.nz', 'www.winecentral.co.nz', 'thirstyliquorpapakura.co.nz'].includes(url.hostname)) return url.toString();
  } catch { /* Invalid listings never become external navigation targets. */ }
  return null;
}
export function bestOffer(product: MarketProduct, now = Date.now()) {
  return product.offers.filter((offer) => freshOffer(offer, now)).sort((a, b) => a.cents! - b.cents!)[0];
}
export function priceDrop(offer?: MarketOffer) {
  return offer?.cents != null && offer.previous_cents != null && offer.previous_cents > offer.cents
    ? { cents: offer.previous_cents - offer.cents, percent: (offer.previous_cents - offer.cents) / offer.previous_cents * 100 } : null;
}
export function checkedLabel(at: string | null, now = Date.now()) {
  if (!at) return 'Awaiting first check';
  const minutes = Math.max(0, Math.floor((now - Date.parse(at)) / 60000));
  const hours = Math.floor(minutes / 60), days = Math.floor(hours / 24);
  return minutes < 1 ? 'Checked just now' : minutes < 60 ? `Checked ${minutes}m ago` : hours < 24 ? `Checked ${hours}h ago` : `Checked ${days}d ago`;
}
export function targetFromInput(value: string): number | null {
  if (!value.trim()) return null;
  if (!/^\d{1,4}(\.\d{1,2})?$/.test(value.trim())) throw new Error('Enter a price such as 39.99.');
  const cents = Math.round(Number(value) * 100);
  if (cents < 100 || cents > 999999) throw new Error('Choose a target between $1 and $9,999.99.');
  return cents;
}

/** Refreshing the same quote stays dismissed; a genuine later promotion gets a new key. */
export function homeDealKey(product: MarketProduct, sale: boolean, now: number) {
  const offer = sale ? homeSaleOffer(product, now) : bestOffer(product, now);
  if (!offer) return null;
  const original = `${sale ? 'sale' : 'drop'}:${product.id}:${offer.id}:${offer.cents}:${sale ? offer.reference_cents : ''}`;
  return (offer.deal_version ?? 1) > 1 ? `${original}:v${offer.deal_version}` : original;
}
