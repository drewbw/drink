"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { supabase } from './supabase';
import { buildBarMenu, ICE, isReorderable, mixerLimitFor, nameBuiltDrink, tintFor, TOP_POUR_KEYS, type BarItem, type DrinkStrength } from './bar-menu';
import { orderArguments, ticketStatus, type WebDrink, type WebTicket } from './web-orders';
import { BottleArtwork, CocktailArtwork } from './DrinkArtwork';
import { AppInvite, AppLink, Icon } from './AppLink';

const message = (error: unknown) => error && typeof error === 'object' && 'message' in error ? String(error.message) : 'Check your connection and try again.';
type EventState = { status: string; guests_can_order_anything: boolean; event_type: string };

export function WebBar({ eventId, userId, onStatus }: { eventId: string; userId: string; onStatus?: (status: string) => void }) {
  const [stock, setStock] = useState<BarItem[]>([]);
  const [event, setEvent] = useState<EventState | null>(null);
  const [tickets, setTickets] = useState<WebTicket[]>([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [loaded, setLoaded] = useState(false);
  const [connected, setConnected] = useState(false);
  const [allowed, setAllowed] = useState(true);
  const [mode, setMode] = useState<'build' | 'cocktails'>('build');
  const [baseKey, setBaseKey] = useState('');
  /** Up to two mixers, oldest pick first; a third swaps the oldest. */
  const [mixerKeys, setMixerKeys] = useState<string[]>([]);
  const [glass, setGlass] = useState<'rocks' | 'highball'>('rocks');
  const [selectedKey, setSelectedKey] = useState('');
  const [strength, setStrength] = useState<DrinkStrength>('standard');
  const [ice, setIce] = useState(true);
  const [fulfilment, setFulfilment] = useState<'pickup' | 'delivery'>('delivery');
  const [notes, setNotes] = useState('');
  const [search, setSearch] = useState('');
  const [sending, setSending] = useState(false);
  const [cancelling, setCancelling] = useState('');
  const [composer, setComposer] = useState(false);
  const composeDialog = useRef<HTMLDialogElement>(null);
  const alive = useRef(false);
  const refreshing = useRef(false);
  const submitting = useRef(false);
  const attempt = useRef<{ signature: string; key: string } | null>(null);
  const storageKey = `drink2:web-order:${userId}:${eventId}`;

  const refresh = useCallback(async () => {
    if (refreshing.current || document.visibilityState === 'hidden') return;
    refreshing.current = true;
    try {
      const signal = AbortSignal.timeout(15_000);
      const [access, details, bar, active, recent] = await Promise.all([
        supabase.rpc('get_my_event_access', { target_event_id: eventId }).abortSignal(signal),
        supabase.from('events').select('status,guests_can_order_anything,event_type').eq('id', eventId).abortSignal(signal).single(),
        supabase.from('event_bar_items').select('id,event_id,kind,item_key,name,detail,available,guest_disabled,custom,position,quantity').eq('event_id', eventId).order('position').limit(1000).abortSignal(signal),
        supabase.rpc('get_event_drink_requests', { target_event_id: eventId }).eq('requester_id', userId).eq('request_status', 'assigned').order('created_at', { ascending: false }).limit(100).abortSignal(signal),
        supabase.rpc('get_event_drink_requests', { target_event_id: eventId }).eq('requester_id', userId).neq('request_status', 'assigned').order('created_at', { ascending: false }).limit(20).abortSignal(signal),
      ]);
      if (!alive.current) return;
      if (access.error) throw access.error;
      const canOrder = Boolean(access.data?.role && !access.data?.removed);
      setAllowed(canOrder);
      if (!canOrder) { setTickets([]); setConnected(false); return; }
      for (const result of [details, bar, active, recent]) if (result.error) throw result.error;
      if (!details.data) throw new Error('This event is no longer available.');
      setEvent(details.data); onStatus?.(details.data.status); setStock(bar.data as BarItem[]);
      setTickets([...(active.data ?? []), ...(recent.data ?? [])]);
      setLoaded(true); setConnected(true);
    } catch (error) {
      if (alive.current) { setError(message(error)); setConnected(false); }
    } finally { refreshing.current = false; }
  }, [eventId, userId, onStatus]);
  useEffect(() => {
    alive.current = true;
    void refresh();
    const timer = setInterval(() => void refresh(), 8_000);
    const onVisible = () => void refresh();
    window.addEventListener('focus', onVisible);
    document.addEventListener('visibilitychange', onVisible);
    return () => { alive.current = false; clearInterval(timer); window.removeEventListener('focus', onVisible); document.removeEventListener('visibilitychange', onVisible); };
  }, [refresh]);
  useEffect(() => {
    if (composer) { if (!composeDialog.current?.open) composeDialog.current?.showModal(); }
    else composeDialog.current?.close();
  }, [composer]);

  const menu = useMemo(() => buildBarMenu(stock, event?.guests_can_order_anything), [stock, event?.guests_can_order_anything]);
  const mixers = useMemo(() => [...menu.mixers, ...menu.waters.filter(item => item.item_key !== ICE)], [menu]);
  const base = menu.pours.find(item => item.item_key === baseKey);
  // Most spirits take one mixer; a few, and alcohol free, take two.
  const mixerLimit = mixerLimitFor(base?.item_key);
  const [mixer, mixer2] = mixerKeys.map(key => mixers.find(item => item.item_key === key)).filter((item): item is BarItem => Boolean(item)).slice(-mixerLimit);
  const chosen = [mixer, mixer2].filter(Boolean).map(item => item!.item_key);
  const toggleMixer = (key: string) => setMixerKeys(chosen.includes(key) ? chosen.filter(item => item !== key) : [...chosen, key].slice(-mixerLimit));
  const beer = base?.item_key === 'beer';
  const cocktail = menu.cocktails.find(item => item.key === selectedKey);
  const drink: WebDrink | null = mode === 'cocktails' ? cocktail ? { ...cocktail, strength: cocktail.strength === 'none' ? 'none' : strength } : null
    : base || mixer ? { name: beer ? base!.name : base && !mixer && ice ? `${base.name}, on the rocks` : nameBuiltDrink(base?.name ?? null, mixer?.name ?? null, undefined, mixer2?.name ?? null), alcohol: base?.name ?? null, mixer: beer ? null : mixer?.name ?? null, mixer2: beer ? null : mixer2?.name ?? null, strength: base ? (beer ? 'standard' : strength) : 'none' } : null;
  const available = Boolean(drink && isReorderable({ ...drink, drink_name: drink.name, mixer_2: drink.mixer2 ?? null }, menu));
  const open = event?.status === 'live' || event?.status === 'upcoming';
  const send = async (form: FormEvent) => {
    form.preventDefault();
    if (!drink || !available || !open || !allowed || !connected || submitting.current) return;
    submitting.current = true; setSending(true); setError(''); setNotice('');
    const orderGlass = mode === 'build' ? glass : undefined;
    const signature = JSON.stringify([drink, ice, fulfilment, notes.trim(), orderGlass]);
    if (!attempt.current) {
      try { const raw = sessionStorage.getItem(storageKey); const saved = raw ? JSON.parse(raw) : null; if (typeof saved?.key === 'string' && typeof saved?.signature === 'string') attempt.current = saved; } catch { /* Memory fallback. */ }
    }
    if (attempt.current?.signature !== signature) attempt.current = { signature, key: crypto.randomUUID() };
    try { sessionStorage.setItem(storageKey, JSON.stringify(attempt.current)); } catch { /* Memory fallback. */ }
    try {
      const { data, error } = await supabase.rpc('create_drink_request', orderArguments(eventId, drink, { ice, fulfilment, notes, glass: orderGlass }, attempt.current.key)).abortSignal(AbortSignal.timeout(20_000));
      if (error) throw error;
      const result = Array.isArray(data) ? data[0] : data;
      if (!result?.request_id) throw new Error('The bar did not confirm your order. Try again.');
      attempt.current = null;
      try { sessionStorage.removeItem(storageKey); } catch { /* Optional storage. */ }
      if (alive.current) { setNotice(`${drink.name} sent to the bar.`); setNotes(''); setComposer(false); void refresh(); }
    } catch (error) { if (alive.current) { setError(message(error)); void refresh(); } }
    finally { submitting.current = false; if (alive.current) setSending(false); }
  };
  const cancel = async (ticket: WebTicket) => {
    if (submitting.current || !window.confirm(`Cancel ${ticket.drink_name}?`)) return;
    submitting.current = true; setCancelling(ticket.request_id); setError('');
    try {
      const { error } = await supabase.rpc('cancel_drink_request', { target_request_id: ticket.request_id }).abortSignal(AbortSignal.timeout(15_000));
      if (error) throw error;
      if (alive.current) { setNotice('Order cancelled.'); void refresh(); }
    } catch (error) { if (alive.current) setError(message(error)); }
    finally { submitting.current = false; if (alive.current) setCancelling(''); }
  };
  if (!allowed) return <section className="web-bar"><p role="status">You no longer have access to this event.</p></section>;
  return <section className="web-bar" aria-label="Event bar">
    <div className="native-section-head"><h2>Your orders</h2><span className={`bar-connection ${connected ? 'online' : ''}`}>{connected ? 'Live' : 'Reconnecting…'}</span></div>
    {error ? <p className="form-error" role="alert">{error} <button type="button" className="text-action" onClick={() => void refresh()}>Refresh</button></p> : null}
    {notice ? <p className="bar-notice" role="status">{notice}</p> : null}
    {!loaded ? <p className="native-empty" role="status">Opening the bar…</p> : <>
      {open ? <button className="native-request" onClick={() => setComposer(true)}>Request a drink <Icon name="plus" /></button> : <p className="bar-notice">This event has ended. Ordering is closed.</p>}
      <section className="bar-orders" aria-label="Your orders">{!tickets.length ? <div className="native-empty"><Icon name="check" size={30} /><p>All clear</p><span>Your drinks will appear here.</span></div> : <ul>{tickets.map(ticket => <li className={`native-order-card order-${ticket.request_status}`} key={ticket.request_id}><div className="order-card-art"><CocktailArtwork name={ticket.drink_name} tint="#D9B572" height={80} /></div><div className="order-card-copy"><span className={`ticket-${ticket.request_status}`}>{ticketStatus(ticket)}</span><strong>{ticket.drink_name}</strong><small>{ticket.fulfilment_mode === 'pickup' ? 'Pick up at the bar' : 'Bring it to me'} · {ticket.assigned_bartender_name}</small></div>{ticket.request_status === 'assigned' && open ? <button className="order-cancel" aria-label={`Cancel ${ticket.drink_name}`} type="button" disabled={sending || Boolean(cancelling) || !connected} onClick={() => void cancel(ticket)}>{cancelling === ticket.request_id ? '…' : <Icon name="close" size={17} />}</button> : null}</li>)}</ul>}</section>
      <AppInvite text="Your profile, your friends, and every night after this one." />
      <dialog className="drink-composer" ref={composeDialog} onCancel={event => { if (sending) event.preventDefault(); else setComposer(false); }}>
        <header className="composer-header"><button type="button" className="native-close" aria-label="Close drink builder" disabled={sending} onClick={() => setComposer(false)}><Icon name="close" /></button><span>ORDER A DRINK</span><AppLink /></header>
        <div className="composer-intro"><h2>Request a drink</h2><p>Made your way. Sent straight to the bar.</p></div>
        {error ? <p className="form-error composer-error" role="alert">{error}</p> : null}
        {!open ? <p className="bar-notice">This event has ended. Ordering is closed.</p> : <form onSubmit={send}>
          <fieldset disabled={sending || Boolean(cancelling)} className="bar-fields">
            <div className="bar-tabs" aria-label="Drink menu"><button type="button" aria-pressed={mode === 'build'} onClick={() => setMode('build')}>Your mix</button><button type="button" aria-pressed={mode === 'cocktails'} onClick={() => setMode('cocktails')}>Cocktails</button></div>
            {mode === 'build' ? <>
              <div className="native-drink-preview"><div><span>YOUR MIX</span><h3>{drink?.name ?? 'Start with a favourite'}</h3><p>{beer ? 'Served on its own' : `${ice ? 'Over ice' : 'No ice'} · ${glass === 'highball' ? 'Tall glass' : 'Short glass'}`}</p></div><CocktailArtwork name={drink?.name} shape={beer ? 'beer' : glass} height={126} tint={tintFor(mixer?.item_key ?? base?.item_key ?? 'bourbon')} ice={ice && !beer} /></div>
              <div className="ingredient-heading"><h3>Choose your base</h3><span>Swipe to explore</span></div>
              <div className="ingredient-shelf">{[...menu.pours].sort((a, b) => { const rank = (key: string) => { const n = (TOP_POUR_KEYS as readonly string[]).indexOf(key); return n < 0 ? 100 : n; }; return rank(a.item_key) - rank(b.item_key); }).map(item => <button type="button" className="ingredient-tile" aria-label={`Choose ${item.name}`} aria-pressed={baseKey === item.item_key} key={item.item_key} onClick={() => setBaseKey(item.item_key)}><BottleArtwork itemKey={item.item_key} tint={tintFor(item.item_key)} height={91} /><span>{item.name}</span></button>)}<button className="ingredient-tile" type="button" aria-pressed={baseKey === 'soft' || (!baseKey && Boolean(mixer))} onClick={() => setBaseKey('soft')}><BottleArtwork itemKey="soft" tint="#D8D8CF" height={91} /><span>Alcohol free</span></button></div>
              {!beer ? <><div className="ingredient-heading"><h3>Add a mixer</h3><span>{mixer ? [mixer.name, mixer2?.name].filter(Boolean).join(' & ') : base ? (mixerLimit === 1 ? 'Pick one, or none' : 'Up to 2, or none') : 'Pick up to 2'}</span></div><div className="ingredient-shelf mixer-shelf">{base ? <button type="button" className="ingredient-tile" aria-pressed={!mixer} onClick={() => setMixerKeys([])}><CocktailArtwork name={`${base.name}, neat`} tint={tintFor(base.item_key)} height={65} ice={ice} shape="rocks" /><span>No mixer</span></button> : null}{mixers.map(item => <button type="button" className="ingredient-tile" aria-label={`Mix with ${item.name}`} aria-pressed={chosen.includes(item.item_key)} key={item.item_key} onClick={() => toggleMixer(item.item_key)}><BottleArtwork itemKey={item.item_key} tint={tintFor(item.item_key)} height={65} /><span>{item.name}</span></button>)}</div></> : null}
            </> : <>
              <label className="bar-search">Find a cocktail<input type="search" placeholder="Search the menu" value={search} onChange={e => setSearch(e.target.value)} /></label>
              <div className="bar-cocktails">{menu.cocktails.filter(item => `${item.name} ${item.detail ?? ''}`.toLowerCase().includes(search.trim().toLowerCase())).map(item => <button type="button" key={item.key} aria-pressed={selectedKey === item.key} onClick={() => { setSelectedKey(item.key); setStrength(item.strength); }}><CocktailArtwork name={item.name} tint={item.tint} height={86} /><strong>{item.name}</strong><span>{item.detail || (item.alcohol ? item.alcohol : 'House recipe')}</span></button>)}</div>
              {!menu.cocktails.length ? <p className="native-empty">No cocktails available yet.</p> : null}
            </>}
            {!menu.pours.length && !mixers.length ? <p className="native-empty">The host hasn’t added drinks yet. The menu updates automatically.</p> : null}
            <details className="bar-options"><summary>Order options <span>{fulfilment === 'pickup' ? 'Pickup' : 'Delivery'}{ice && !beer ? ' · Ice' : ''}{mode === 'build' && !beer ? glass === 'highball' ? ' · Tall glass' : ' · Short glass' : ''}</span></summary><p className="native-meta">How would you like it?</p><div className="native-options"><button type="button" aria-pressed={fulfilment === 'pickup'} onClick={() => setFulfilment('pickup')}>I’ll pick it up</button><button type="button" aria-pressed={fulfilment === 'delivery'} onClick={() => setFulfilment('delivery')}>Bring it to me</button></div>{mode === 'build' && !beer ? <><p className="native-meta">Glass</p><div className="native-options"><button type="button" aria-pressed={glass === 'rocks'} onClick={() => setGlass('rocks')}>Short</button><button type="button" aria-pressed={glass === 'highball'} onClick={() => setGlass('highball')}>Tall</button></div></> : null}{!beer ? <label className="bar-check">With ice<input type="checkbox" checked={ice} onChange={e => setIce(e.target.checked)} /></label> : null}{drink?.alcohol && !beer ? <><p className="native-meta">Pour strength</p><div className="native-options">{(['light', 'standard', 'strong'] as const).map(value => <button key={value} type="button" aria-pressed={strength === value} onClick={() => setStrength(value)}>{value[0].toUpperCase() + value.slice(1)}</button>)}</div></> : null}<label className="note-label">Special request<input value={notes} maxLength={160} placeholder="Anything else? Add a note…" onChange={e => setNotes(e.target.value)} /></label></details>
            <div className="bar-send"><div><span>Your drink</span><strong>{drink?.name ?? 'Choose your drink'}</strong></div><button className="primary" type="submit" disabled={!available || !connected || sending}>{sending ? 'Sending…' : 'Send order'} <Icon name="arrow" size={18} /></button></div>
          </fieldset>
        </form>}
      </dialog>
    </>}
  </section>;
}
