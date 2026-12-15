"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "./supabase";
import { Brand } from "./Brand";
import { WebEvent } from "./WebEvent";
import { AppLink, Icon } from "./AppLink";
import "./web-guest.css";

type Access = { role: string | null; restriction: "kicked" | "banned" | null; join_status: string | null; removed: boolean };
type Preview = { event_id: string; title: string; invited_role: "guest" | "host" | "bartender"; event_status: string; access: Access };
type AuthMode = "signup" | "signin";
type GuestLink = { token: string; guestId: string; expires: number };
const PROMPT_INTERVAL = 12 * 60 * 60 * 1000;
const errorText = (error: unknown) => typeof error === "object" && error && "message" in error ? String(error.message) : "Check your connection and try again.";

export function InviteJoin({ token, appUrl }: { token: string; appUrl: string }) {
  const [session, setSession] = useState<Session | null>(null);
  const [restored, setRestored] = useState(false);
  const [name, setName] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [joined, setJoined] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [authMode, setAuthMode] = useState<AuthMode | null>(null);
  const [guestChosen, setGuestChosen] = useState(false);
  const [handoffUrl, setHandoffUrl] = useState(appUrl);
  const [handoffReady, setHandoffReady] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [handle, setHandle] = useState("");
  const [authMessage, setAuthMessage] = useState("");
  const inFlight = useRef(false);
  const authInFlight = useRef(false);
  const mounted = useRef(true);
  const authEpoch = useRef(0);
  const sessionUser = useRef<string | null>(null);
  const guestLink = useRef<GuestLink | null>(null);
  const promptDue = useRef(0);
  const autoJoined = useRef("");
  const dialog = useRef<HTMLDialogElement>(null);
  const removalDialog = useRef<HTMLDialogElement>(null);
  const [removalNotice, setRemovalNotice] = useState("");

  useEffect(() => {
    try { setGuestChosen(sessionStorage.getItem(`drink2:web-guest:${token}`) === "1"); } catch { /* Continue without optional storage. */ }
  }, [token]);
  const chooseWebGuest = () => {
    try { sessionStorage.setItem(`drink2:web-guest:${token}`, "1"); } catch { /* Memory fallback. */ }
    setGuestChosen(true);
  };

  useEffect(() => {
    mounted.current = true;
    const epoch = authEpoch.current;
    const acceptSession = (next: Session | null) => {
      const id = next?.user.id ?? null;
      if (sessionUser.current !== id) {
        autoJoined.current = "";
        setJoined(false); setPreview(null); setRemovalNotice("");
      }
      sessionUser.current = id;
      setSession(next); setRestored(true);
    };
    void supabase.auth.getSession().then(({ data, error }) => {
      if (!mounted.current || epoch !== authEpoch.current) return;
      if (error) setError(error.message);
      acceptSession(data.session);
    }).catch((error) => { if (mounted.current) { setError(errorText(error)); setRestored(true); } });
    const { data } = supabase.auth.onAuthStateChange((_event, next) => {
      if (mounted.current) { authEpoch.current += 1; acceptSession(next); }
    });
    return () => { mounted.current = false; data.subscription.unsubscribe(); };
  }, []);
  useEffect(() => {
    const displayName = session?.user.user_metadata?.display_name;
    if (typeof displayName === "string") setName((current) => current || displayName);
  }, [session?.user.id]);

  const finishGuestLink = async (next: Session) => {
    if (next.user.is_anonymous) return;
    let link = guestLink.current;
    if (!link) {
      try { const raw = sessionStorage.getItem("drink2:guest-link"); link = raw ? JSON.parse(raw) : null; } catch { /* Browser storage is optional. */ }
    }
    if (!link || typeof link.token !== "string" || typeof link.guestId !== "string" || !Number.isFinite(link.expires)) {
      try { sessionStorage.removeItem("drink2:guest-link"); } catch { /* Optional storage. */ }
      return;
    }
    if (link.expires > Date.now() && link.guestId !== next.user.id) {
      const { error } = await supabase.rpc("finish_guest_account_link", { token: link.token });
      if (error) throw error;
    }
    guestLink.current = null;
    try { sessionStorage.removeItem("drink2:guest-link"); } catch { /* Optional storage. */ }
  };
  const joinWithSession = useCallback(async (current: Session) => {
    if (inFlight.current) return;
    autoJoined.current = `${token}:${current.user.id}:${Boolean(current.user.is_anonymous)}`;
    inFlight.current = true; setBusy(true); setError("");
    try {
      await finishGuestLink(current);
      const { data: target, error: previewError } = await supabase.rpc("resolve_event_invite", { invite_token: token });
      if (previewError) throw previewError;
      const next = target as Preview;
      if (!next?.event_id) throw new Error("This invitation is no longer available.");
      if (!mounted.current || sessionUser.current !== current.user.id) return;
      setPreview(next);
      if (next.access.removed) { setJoined(false); return; }
      if (current.user.is_anonymous && next.invited_role !== "guest") { setAuthMode("signin"); return; }
      const { error: joinError } = await supabase.rpc("join_event_with_role", { invite_token: token, selected_role: next.invited_role });
      if (joinError) throw joinError;
      if (mounted.current && sessionUser.current === current.user.id) setJoined(true);
    } catch (error) { if (mounted.current && sessionUser.current === current.user.id) setError(errorText(error)); }
    finally { inFlight.current = false; if (mounted.current) setBusy(false); }
  }, [token]);

  useEffect(() => {
    if (!restored || !session || busy || (session.user.is_anonymous && !guestChosen)) return;
    const key = `${token}:${session.user.id}:${Boolean(session.user.is_anonymous)}`;
    if (autoJoined.current === key) return;
    autoJoined.current = key;
    void joinWithSession(session);
  }, [busy, guestChosen, joinWithSession, restored, session, token]);

  useEffect(() => {
    let active = true;
    setHandoffReady(false); setHandoffUrl(appUrl);
    if (!session?.user.is_anonymous) {
      if (session) { const target = new URL(appUrl); target.searchParams.set("account", "1"); setHandoffUrl(target.toString()); }
      setHandoffReady(true); return;
    }
    // Only this guest's one-time claim travels to the app. App authentication stays local.
    const prepare = async () => {
      const { data, error } = await supabase.rpc("begin_guest_account_link");
      if (error) throw error;
      if (typeof data !== "string" || !/^[a-f0-9]{64}$/.test(data)) throw new Error("Guest profile link is unavailable.");
      const link = { token: data, guestId: session.user.id, expires: Date.now() + 15 * 60 * 1000 };
      guestLink.current = link;
      try { sessionStorage.setItem("drink2:guest-link", JSON.stringify(link)); } catch { /* Memory fallback. */ }
      const target = new URL(appUrl); target.searchParams.set("guest_link", data);
      if (active) { setHandoffUrl(target.toString()); setHandoffReady(true); }
    };
    void prepare().catch((error) => { if (active) setError(errorText(error)); });
    const refresh = setInterval(() => { void prepare().catch(() => undefined); }, 10 * 60 * 1000);
    return () => { active = false; clearInterval(refresh); };
  }, [appUrl, session?.user.id, session?.user.is_anonymous]);

  useEffect(() => {
    if (authMode) { if (!dialog.current?.open) dialog.current?.showModal(); }
    else if (dialog.current?.open) dialog.current.close();
  }, [authMode]);
  useEffect(() => {
    if (removalNotice) { if (!removalDialog.current?.open) removalDialog.current?.showModal(); }
    else if (removalDialog.current?.open) removalDialog.current.close();
  }, [removalNotice]);
  const dismissAccount = () => {
    if (authInFlight.current) return;
    if (session?.user.is_anonymous) {
      promptDue.current = Date.now() + PROMPT_INTERVAL;
      try { localStorage.setItem(`drink2:account-prompt:${session.user.id}`, String(promptDue.current)); } catch { /* Optional reminder storage. */ }
    }
    setAuthMode(null); setAuthMessage("");
  };
  useEffect(() => {
    if (session && !session.user.is_anonymous) { setAuthMode(null); setAuthMessage(""); }
  }, [session?.user.is_anonymous]);

  const enterGuest = async (event: FormEvent) => {
    event.preventDefault();
    if (!restored || inFlight.current || authInFlight.current || name.trim().length < 2) return;
    inFlight.current = true; setBusy(true); setError("");
    try {
      // Check again at submission: another tab may have signed in during the name form.
      const { data: existing, error } = await supabase.auth.getSession();
      if (error) throw error;
      if (existing.session) { setSession(existing.session); inFlight.current = false; await joinWithSession(existing.session); return; }
      const created = await supabase.auth.signInAnonymously({ options: { data: { display_name: name.trim().slice(0, 50) } } });
      if (created.error) throw created.error;
      if (!created.data.session) throw new Error("Guest session could not be created.");
      setSession(created.data.session);
      inFlight.current = false;
      await joinWithSession(created.data.session);
    } catch (error) { setError(errorText(error)); }
    finally { inFlight.current = false; setBusy(false); }
  };
  const authenticate = async (event: FormEvent) => {
    event.preventDefault();
    if (authInFlight.current || !authMode) return;
    if (!password || !email.trim() || (authMode === "signup" && (password.length < 8 || !/^[a-z0-9_]{3,20}$/.test(handle) || name.trim().length < 2))) { setAuthMessage("Use a name, a 3–20 character handle, an email, and a password of at least 8 characters."); return; }
    authInFlight.current = true; setBusy(true); setAuthMessage("");
    try {
      const { data: current } = await supabase.auth.getSession();
      if (current.session?.user.is_anonymous && authMode === "signin") {
        const { data, error } = await supabase.rpc("begin_guest_account_link");
        if (error) throw error;
        const link = { token: data as string, guestId: current.session.user.id, expires: Date.now() + 15 * 60 * 1000 };
        guestLink.current = link;
        try { sessionStorage.setItem("drink2:guest-link", JSON.stringify(link)); } catch { /* Keep the handoff in memory when storage is unavailable. */ }
      }
      if (authMode === "signin") {
        const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
        if (error) throw error;
      } else if (current.session?.user.is_anonymous) {
        const { error } = await supabase.auth.updateUser({ email: email.trim(), password, data: { display_name: name.trim(), handle } }, { emailRedirectTo: window.location.href.split("#")[0] });
        if (error) throw error;
        const updated = await supabase.from("profiles").update({ display_name: name.trim(), handle }).eq("id", current.session.user.id);
        if (updated.error) throw updated.error;
        setAuthMessage("Check your email to confirm your account. Your guest profile and orders are kept.");
      } else {
        const { error } = await supabase.auth.signUp({ email: email.trim(), password, options: { data: { display_name: name.trim(), handle }, emailRedirectTo: window.location.href.split("#")[0] } });
        if (error) throw error;
        setAuthMessage("Check your email to confirm your account, then reopen this invitation.");
      }
    } catch (error) { setAuthMessage(errorText(error)); }
    finally { authInFlight.current = false; if (mounted.current) setBusy(false); }
  };
  const requestReentry = async () => {
    if (!preview || busy) return;
    setBusy(true); setError("");
    try {
      const { error } = await supabase.rpc("request_event_reentry", { target_event_id: preview.event_id });
      if (error) throw error;
      setPreview((current) => current ? { ...current, access: { ...current.access, join_status: "pending" } } : current);
    } catch (error) { setError(errorText(error)); }
    finally { setBusy(false); }
  };
  useEffect(() => {
    if (!session || !preview?.event_id || (!joined && !preview.access.removed)) return;
    let active = true; let checking = false;
    const refreshAccess = async () => {
      if (checking || document.visibilityState !== "visible" || authInFlight.current) return;
      checking = true;
      try {
        const { data, error } = await supabase.rpc("get_my_event_access", { target_event_id: preview.event_id });
        if (error || !active) return;
        const access = data as Access;
        if (access.removed && joined) {
          setAuthMode(null);
          setRemovalNotice(access.restriction === "banned" ? "You are banned from this event." : "The host kicked you.");
          setJoined(false);
        } else if (access.role && !access.removed) setJoined(true);
        else if (!access.role && !access.removed) setJoined(false);
        setPreview((current) => current ? { ...current, access } : current);
      } catch { /* Keep the event usable during a transient connection failure. */ }
      finally { checking = false; }
    };
    const timer = setInterval(() => void refreshAccess(), preview.access.removed ? 10_000 : 30_000);
    window.addEventListener("focus", refreshAccess);
    return () => { active = false; clearInterval(timer); window.removeEventListener("focus", refreshAccess); };
  }, [joined, preview?.event_id, preview?.access.removed, session?.user.id]);

  return <main className="invite-shell web-guest-shell">
    <header className="site-header"><Brand /><div className="web-header-actions"><a className="quiet-link" href={handoffUrl} onClick={(event) => { if (!handoffReady) event.preventDefault(); }}>Open app</a><AppLink /></div></header>
    {!joined ? <section className="invite-panel invite-account-panel">
      <div className="invite-copy">
        <p className="eyebrow">{preview?.title ?? "YOU’RE INVITED"}</p>
        {!restored ? <><h1>Opening your<br />invitation.</h1><span aria-label="Loading invitation" className="spinner" /></> : preview?.access.removed ? <>
          <h1>{preview.access.restriction === "banned" ? "You’re banned from this event." : preview.access.join_status === "pending" ? "Your request is with the bar team." : "The host kicked you."}</h1>
          {preview.access.restriction !== "banned" && preview.access.join_status !== "pending" ? <button className="primary" disabled={busy} onClick={() => void requestReentry()} type="button">{busy ? "Requesting…" : "Request to join"}</button> : null}
        </> : joined ? <>
          <h1>You’re in.</h1>
          <p className="short-copy">Order below and follow your drinks here. No app needed.</p>
          {session?.user.is_anonymous ? <button className="account-link" onClick={() => setAuthMode("signup")} type="button">Create account or sign in</button> : null}
        </> : (!session || session.user.is_anonymous) && !guestChosen ? <>
          <h1>Your people.<br />Your night.</h1>
          <p className="short-copy">Join and order drinks right here. All you need is your name.</p>
          <button className="primary" type="button" onClick={chooseWebGuest}>Join on the web <Icon name="arrow" size={24} /></button>
          <div className="invite-choices"><button className="account-link" type="button" onClick={() => setAuthMode("signin")}>Sign in with my account</button></div>
        </> : session ? <>
          <h1>{busy ? "Joining the event." : "Your invitation."}</h1>
          <button className="primary" disabled={busy} onClick={() => void joinWithSession(session)} type="button">{busy ? "Joining…" : "Join event"}</button>
        </> : <>
          <h1>What should<br />we call you?</h1>
          <form className="join-form" onSubmit={enterGuest}>
            <label htmlFor="guest-name">Your name</label>
            <div className="name-row"><input id="guest-name" autoCapitalize="words" autoComplete="name" maxLength={50} value={name} onChange={(event) => setName(event.target.value)} placeholder="Alex" /><button aria-label="Join event as a guest" disabled={busy || name.trim().length < 2} type="submit">{busy ? <span className="spinner" /> : <Icon name="arrow" size={24} />}</button></div>
          </form>
          <button className="account-link" onClick={() => setAuthMode("signin")} type="button">Already have an account? Sign in</button>
          <p className="privacy-note">By joining, you agree to the <a href="/terms">terms</a> and <a href="/privacy">privacy policy</a>.</p>
        </>}
        {error ? <p className="form-error" role="alert">{error}</p> : null}
      </div>
      <div className="invite-account-art" aria-hidden="true"><span>drink2</span><p>Good people.<br />Great night.</p></div>
    </section> : null}
    {joined && preview && session ? <WebEvent key={`${preview.event_id}:${session.user.id}`} eventId={preview.event_id} userId={session.user.id} title={preview.title} status={preview.event_status} /> : <div className="join-app-prompt"><span>All your nights. All your people.</span><AppLink /></div>}
    <dialog className="account-dialog" ref={dialog} onCancel={(event) => { event.preventDefault(); dismissAccount(); }}>
      <button aria-label="Close account dialog" className="account-close" disabled={busy} onClick={dismissAccount} type="button">×</button>
      <span className="account-wordmark">drink2</span>
      <h2>{authMode === "signup" ? "Keep your nights." : "Welcome back."}</h2>
      <p>{authMode === "signup" ? "Create an account to keep your profile, drinks, and friends. You can keep joining as a guest." : "Sign in to join with your existing profile."}</p>
      <form onSubmit={authenticate}>
        {authMode === "signup" ? <><label htmlFor="account-name">Name</label><input id="account-name" autoComplete="name" maxLength={50} value={name} onChange={(event) => setName(event.target.value)} required /><label htmlFor="account-handle">Handle</label><input id="account-handle" autoCapitalize="none" autoComplete="username" maxLength={20} pattern="[a-z0-9_]{3,20}" value={handle} onChange={(event) => setHandle(event.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ""))} required /></> : null}
        <label htmlFor="account-email">Email</label><input id="account-email" type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} required />
        <label htmlFor="account-password">Password</label><input id="account-password" type="password" autoComplete={authMode === "signup" ? "new-password" : "current-password"} minLength={authMode === "signup" ? 8 : 1} value={password} onChange={(event) => setPassword(event.target.value)} required />
        {authMessage ? <p className="form-error" role="status">{authMessage}</p> : null}
        <button className="primary" disabled={busy} type="submit">{busy ? "Please wait…" : authMode === "signup" ? "Create account" : "Sign in"}</button>
      </form>
      <button className="account-link" disabled={busy} type="button" onClick={() => { setAuthMode(authMode === "signup" ? "signin" : "signup"); setAuthMessage(""); }}>{authMode === "signup" ? "Already have an account? Sign in" : "Create an account"}</button>
    </dialog>
    <dialog className="account-dialog" ref={removalDialog} onCancel={() => setRemovalNotice("")}>
      <span className="account-wordmark">drink2</span><h2>{removalNotice}</h2>
      <button className="primary" type="button" onClick={() => setRemovalNotice("")}>OK</button>
    </dialog>
  </main>;
}
