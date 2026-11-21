"use client";

import { useCallback, useEffect, useRef, useState } from 'react';
import { AppInvite, AppLink, Icon } from './AppLink';
import { WebBar } from './WebBar';
import { loadPhotos, loadTopBar, uploadPhoto, type BarPerson, type WebPhoto } from './web-event-data';

const errorText = (error: unknown) => error && typeof error === 'object' && 'message' in error ? String(error.message) : 'Check your connection and try again.';
export function WebEvent({ eventId, userId, title, status }: { eventId: string; userId: string; title: string; status: string }) {
  const [tab, setTab] = useState<'orders' | 'top' | 'gallery'>('orders');
  const [liveStatus, setLiveStatus] = useState(status);
  return <div className="web-event">
    <div className="native-event-head"><span>EVENT</span><h1>{title}</h1><p><span className={`event-dot ${liveStatus === 'completed' || liveStatus === 'cancelled' ? 'ended' : ''}`} />{liveStatus === 'completed' || liveStatus === 'cancelled' ? 'Event ended' : 'You’re on the list. Make yourself at home.'}</p></div>
    <nav className="event-tabs" aria-label="Event sections">{([{ value: 'orders', label: 'Orders', icon: 'orders' }, { value: 'top', label: 'Top bar', icon: 'top' }, { value: 'gallery', label: 'Gallery', icon: 'gallery' }] as const).map(item => <button key={item.value} type="button" aria-current={tab === item.value ? 'page' : undefined} onClick={() => setTab(item.value)}><Icon name={item.icon} size={17} />{item.label}</button>)}</nav>
    <div hidden={tab !== 'orders'}><WebBar eventId={eventId} userId={userId} onStatus={setLiveStatus} /></div>
    {tab === 'top' ? <TopBar eventId={eventId} /> : null}
    {tab === 'gallery' ? <Gallery eventId={eventId} userId={userId} canUpload={liveStatus !== 'completed' && liveStatus !== 'cancelled'} /> : null}
    <aside className="install-dock"><img className="app-icon" src="/drink2-logo.png" alt="" aria-hidden="true" /><div><strong>drink2</strong><span>The whole night, in your pocket.</span></div><AppLink /></aside>
  </div>;
}
function Avatar({ person }: { person: BarPerson }) {
  return <div className="bar-avatar">{person.avatar ? <img src={person.avatar} alt="" loading="lazy" /> : person.name.trim().split(/\s+/).slice(0, 2).map(word => word[0]).join('')}</div>;
}
function TopBar({ eventId }: { eventId: string }) {
  const [people, setPeople] = useState<BarPerson[]>([]), [loading, setLoading] = useState(true), [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true, reading = false;
    const refresh = async () => { if (reading || document.visibilityState === 'hidden') return; reading = true; try { const next = await loadTopBar(eventId); if (active) { setPeople(next); setError(''); } } catch (error) { if (active) setError(errorText(error)); } finally { reading = false; if (active) setLoading(false); } };
    void refresh(); const timer = setInterval(() => void refresh(), 20000); window.addEventListener('focus', refresh);
    return () => { active = false; clearInterval(timer); window.removeEventListener('focus', refresh); };
  }, [eventId, retry]);
  const podium = [1, 0, 2].filter(index => people[index]);
  return <section className="event-tab-content" aria-label="Top bar"><div className="native-section-head"><h2>Top bartenders</h2><Icon name="top" /></div>
    {error ? <p className="form-error" role="alert">{error} <button className="text-action" onClick={() => setRetry(value => value + 1)}>Try again</button></p> : null}
    {loading ? <p className="native-empty" role="status">Loading the bar…</p> : !people.length ? <div className="native-empty"><Icon name="top" size={28} /><p>No pours yet</p></div> : <>
      <div className="native-podium">{podium.map(index => <div key={people[index].id} className={`podium-person podium-${index}`}>
        {index === 0 && people[index].serves > 0 ? <span className="podium-crown"><Icon name="top" size={13} /></span> : null}<Avatar person={people[index]} /><strong>{people[index].name}</strong><b>{people[index].serves}</b><small>served</small><div className="podium-plinth">{people[index].place}</div>
      </div>)}</div>
      {people.slice(3).map(person => <div className="native-rank" key={person.id}><small>{person.place}</small><Avatar person={person} /><strong>{person.name}</strong><b>{person.serves}<small>served</small></b></div>)}
    </>}
    <AppInvite text="Keep your people, your pours, and every night together." />
  </section>;
}
function Gallery({ eventId, userId, canUpload }: { eventId: string; userId: string; canUpload: boolean }) {
  const [photos, setPhotos] = useState<WebPhoto[]>([]), [loading, setLoading] = useState(true), [busy, setBusy] = useState(false), [error, setError] = useState(''), [more, setMore] = useState(false), [preview, setPreview] = useState<WebPhoto | null>(null), [notice, setNotice] = useState('');
  const alive = useRef(true), working = useRef(false), input = useRef<HTMLInputElement>(null), viewer = useRef<HTMLDialogElement>(null);
  const load = useCallback(async (cursor?: WebPhoto) => {
    if (working.current) return;
    working.current = true; setBusy(true);
    try { const next = await loadPhotos(eventId, cursor); if (alive.current) { setPhotos(current => cursor ? [...current, ...next.filter(p => !current.some(old => old.id === p.id))] : next); setMore(next.length === 36); setError(''); } }
    catch (error) { if (alive.current) setError(errorText(error)); }
    finally { working.current = false; if (alive.current) { setBusy(false); setLoading(false); } }
  }, [eventId]);
  useEffect(() => { alive.current = true; void load(); return () => { alive.current = false; }; }, [load]);
  useEffect(() => { if (preview) { if (!viewer.current?.open) viewer.current?.showModal(); } else viewer.current?.close(); }, [preview]);
  const upload = async (file?: File) => {
    if (!file || working.current || !canUpload) return;
    working.current = true; setBusy(true); setError(''); setNotice('');
    let saved = false;
    try { await uploadPhoto(eventId, userId, file); saved = true; if (alive.current) setNotice('Photo added to the gallery.'); }
    catch (error) { if (alive.current) setError(errorText(error)); }
    finally { working.current = false; if (alive.current) { setBusy(false); if (saved) void load(); } if (input.current) input.current.value = ''; }
  };
  return <section className="event-tab-content" aria-label="Event gallery">
    <div className="native-section-head"><h2>Tonight</h2>{canUpload ? <button className="native-icon-button" aria-label="Add a photo" disabled={busy} onClick={() => input.current?.click()}><Icon name="camera" size={19} /></button> : null}</div>
    <input ref={input} hidden type="file" accept="image/*" onChange={event => void upload(event.target.files?.[0])} />
    {error ? <p className="form-error" role="alert">{error} <button className="text-action" onClick={() => void load()}>Refresh photos</button></p> : null}
    {notice ? <p role="status" className="bar-notice">{notice}</p> : null}
    {busy && !loading ? <p className="native-meta" role="status">Working…</p> : null}
    {loading ? <p className="native-empty" role="status">Loading tonight’s moments…</p> : !photos.length ? <div className="native-empty"><Icon name="gallery" size={28} /><p>No moments yet</p>{canUpload ? <button className="text-action" disabled={busy} onClick={() => input.current?.click()}>Add the first photo</button> : null}</div> : <div className="native-photo-grid">{photos.map((photo, index) => <button key={photo.id} aria-label={`Open event photo ${index + 1}`} onClick={() => setPreview(photo)}>{photo.signed_url ? <img src={photo.signed_url} alt={`Event photo ${index + 1}`} loading="lazy" /> : <span>Photo unavailable</span>}</button>)}</div>}
    {more ? <button className="native-more" disabled={busy} onClick={() => void load(photos[photos.length - 1])}>Show more photos</button> : null}
    <AppInvite text="Capture the night and keep every moment with your people." />
    <dialog className="photo-viewer" ref={viewer} onCancel={() => setPreview(null)}><header><span>Tonight</span><button className="native-close" aria-label="Close photo" onClick={() => setPreview(null)}><Icon name="close" /></button></header>{preview ? <img src={preview.signed_url} alt="Full event photo" /> : null}<footer>{preview ? <a href={preview.signed_url} target="_blank" rel="noopener noreferrer">Open original ↗</a> : null}<AppLink /></footer></dialog>
  </section>;
}
