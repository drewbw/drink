"use client";

import { FormEvent, useEffect, useState } from "react";
import { supabase } from "./supabase";
import { Brand, MartiniIcon } from "./Brand";

type InviteTarget = {
  appUrl: string;
  token: string | null;
  role: string | null;
};

type JoinState =
  | { status: "idle" }
  | { status: "joining" }
  | { status: "joined"; eventTitle: string }
  | { status: "error"; message: string };

function Arrow() {
  return <span aria-hidden="true" className="arrow">→</span>;
}

function EspressoMartini() {
  return (
    <div className="martini-stage" aria-hidden="true">
      <span className="martini-shadow" />
      <span className="martini-bowl"><span className="martini-liquid" /></span>
      <span className="martini-stem" />
      <span className="martini-base" />
      <span className="bean bean-one" />
      <span className="bean bean-two" />
      <span className="bean bean-three" />
    </div>
  );
}

export default function Home() {
  const [invite, setInvite] = useState<InviteTarget>({ appUrl: "drink2://", token: null, role: null });
  const [name, setName] = useState("");
  const [join, setJoin] = useState<JoinState>({ status: "idle" });

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const token = params.get("invite")?.toLowerCase() ?? null;
    const role = params.get("role")?.toLowerCase() ?? null;
    const safeToken = token && /^[a-f0-9]{32}$/.test(token) ? token : null;
    const safeRole = role && ["host", "bartender", "guest"].includes(role) ? role : null;
    if (!safeToken) return;

    // The server cannot see the browser URL during the static render.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setInvite({
      token: safeToken,
      role: safeRole,
      appUrl: `drink2://invite/${safeToken}${safeRole ? `?role=${safeRole}` : ""}`,
    });
  }, []);

  const isGuestInvite = Boolean(invite.token && invite.role === "guest");
  const isAccountInvite = Boolean(invite.token && invite.role !== "guest");

  async function joinFromBrowser(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const displayName = name.trim().slice(0, 50);
    if (!invite.token || displayName.length < 2 || join.status === "joining") return;
    setJoin({ status: "joining" });

    try {
      const { data: sessionData } = await supabase.auth.getSession();
      let userId = sessionData.session?.user.id;

      if (!userId) {
        const { data, error } = await supabase.auth.signInAnonymously({
          options: { data: { display_name: displayName } },
        });
        if (error) throw error;
        userId = data.user?.id;
      } else {
        const { error } = await supabase.auth.updateUser({ data: { display_name: displayName } });
        if (error) throw error;
        await supabase.from("profiles").update({ display_name: displayName }).eq("id", userId);
      }

      const { data, error } = await supabase.rpc("join_event_by_token", { invite_token: invite.token });
      if (error) throw error;
      const result = Array.isArray(data) ? data[0] : data;
      if (!result?.event_id) throw new Error("This invitation is no longer available.");
      setJoin({ status: "joined", eventTitle: result.title ?? "the event" });
    } catch (error) {
      const message = error instanceof Error && /anonymous|disabled/i.test(error.message)
        ? "Guest joining is being enabled. Open the invitation in DRINK2 for now."
        : error instanceof Error ? error.message : "Could not join this event. Try again.";
      setJoin({ status: "error", message });
    }
  }

  if (isGuestInvite) {
    return (
      <main className="invite-shell">
        <header className="site-header"><Brand /><a className="quiet-link" href={invite.appUrl}>Open app <Arrow /></a></header>
        <section className="invite-panel">
          <div className="invite-art"><EspressoMartini /></div>
          <div className="invite-copy">
            {join.status === "joined" ? (
              <>
                <p className="eyebrow">YOU&apos;RE IN</p>
                <h1>See you<br />at {join.eventTitle}.</h1>
                <p className="short-copy">Your name is on the guest list. Open DRINK2 to see the bar and order.</p>
                <a className="primary" href={invite.appUrl}><span>Open DRINK2</span><Arrow /></a>
              </>
            ) : (
              <>
                <p className="eyebrow">YOU&apos;RE INVITED</p>
                <h1>What should<br />we call you?</h1>
                <form className="join-form" onSubmit={joinFromBrowser}>
                  <label htmlFor="guest-name">Your name</label>
                  <div className="name-row">
                    <input id="guest-name" autoCapitalize="words" autoComplete="name" maxLength={50} onChange={(event) => setName(event.target.value)} placeholder="Alex" value={name} />
                    <button aria-label="Join event" disabled={name.trim().length < 2 || join.status === "joining"} type="submit">
                      {join.status === "joining" ? <span className="spinner" /> : <Arrow />}
                    </button>
                  </div>
                  {join.status === "error" ? <p className="form-error" role="alert">{join.message}</p> : null}
                </form>
                <p className="privacy-note">No email. No password. By joining, you agree to the <a href="/terms">terms</a> and <a href="/privacy">privacy policy</a>.</p>
              </>
            )}
          </div>
        </section>
      </main>
    );
  }

  return (
    <main className="home-page">
      <header className="site-header home-header">
        <Brand />
        <nav className="header-nav" aria-label="Primary navigation">
          <a href="#experience">The experience</a>
          <a href="#how-it-works">How it works</a>
          <a className="download-small" href="#download">Get the app <Arrow /></a>
        </nav>
      </header>

      <section className="hero" aria-labelledby="hero-title">
        <div className="hero-art" aria-hidden="true">
          <span className="hero-sun" /><span className="hero-spark hero-spark-one">✳</span><span className="hero-spark hero-spark-two">✴</span>
          <div className="hero-drink"><div className="hero-drink-rim" /><div className="hero-drink-liquid" /><div className="hero-drink-straw" /><div className="hero-drink-cherry" /></div>
        </div>
        <div className="hero-content">
          <p className="hero-kicker"><span className="status-dot" /> THE NIGHT IS YOURS</p>
          <h1 id="hero-title">THE<br />NIGHT<br /><em>IS ON!</em></h1>
          <p className="hero-description">Your people. Their drinks. All the good bits. One app for the whole night.</p>
          {isAccountInvite ? (
            <a className="primary hero-cta" href={invite.appUrl}><span>Open your invitation</span><Arrow /></a>
          ) : (
            <a className="primary hero-cta" href="#experience"><span>See what DRINK2 does</span><Arrow /></a>
          )}
        </div>
        <div className="hero-bottom">
          <span>HOST / ORDER / REMEMBER</span>
          <a href="#experience">SCROLL TO EXPLORE <span aria-hidden="true">↓</span></a>
          <span>MADE FOR REAL NIGHTS</span>
        </div>
      </section>

      <div className="ticker" aria-label="Good nights happen together"><div className="ticker-track" aria-hidden="true">GOOD NIGHTS HAPPEN TOGETHER <span>✳</span> GOOD NIGHTS HAPPEN TOGETHER <span>✳</span> GOOD NIGHTS HAPPEN TOGETHER <span>✳</span> GOOD NIGHTS HAPPEN TOGETHER <span>✳</span></div></div>

      <section className="intro" id="experience">
        <p className="section-label">01 / THE IDEA</p>
        <div className="intro-body">
          <h2>Less planning.<br />More <em>partying.</em></h2>
          <p>Send the invite, get the drinks flowing, and keep every photo worth saving. DRINK2 helps the whole night click.</p>
        </div>
      </section>

      <section className="chapters" id="how-it-works" aria-label="How DRINK2 works">
        <article className="chapter chapter-host">
          <div className="chapter-copy"><span className="chapter-index">01 / ROUND UP THE CREW</span><h2>Send<br />the <em>invite.</em></h2><p>Create your event, bring your people in, and get everyone in the mood before the first drink.</p></div>
          <div className="chapter-art host-art" aria-label="Event invitation preview">
            <div className="invite-preview"><div className="preview-top"><span>DRINK2</span><span>↗</span></div><div className="invite-preview-bottom"><span>YOU&apos;RE INVITED</span><strong>Friday night<br />at ours.</strong><small>GOOD PEOPLE. GREAT NIGHT.</small></div></div>
            <span className="art-caption">THE INVITE / 8:00 PM</span>
          </div>
        </article>

        <article className="chapter chapter-order">
          <div className="chapter-copy"><span className="chapter-index">02 / ORDER UP</span><h2>Drinks,<br /><em>handled.</em></h2><p>Guests send their drink requests to the bar. The bartender gets a clear queue. Everyone gets back to the good stuff.</p></div>
          <div className="chapter-art order-art" aria-label="Drink order preview">
            <div className="order-preview"><div className="order-preview-top"><span>YOUR ORDER</span><span>01 / 03</span></div><EspressoMartini /><div className="order-preview-bottom"><strong>Espresso martini</strong><span>Vodka · Coffee · A little magic</span><div>Send to the bar <Arrow /></div></div></div>
            <span className="order-stamp">ON<br />THE<br />WAY ↗</span>
          </div>
        </article>

        <article className="chapter chapter-keep">
          <div className="chapter-copy"><span className="chapter-index">03 / AGAIN TOMORROW?</span><h2>Keep the<br /><em>receipts.</em></h2><p>Save the photos and look back at the night together, long after the last round.</p></div>
          <div className="chapter-art keep-art" aria-label="Event memories preview"><div className="memory-photo"><span>★</span><span>☺</span><span>✳</span></div><div className="memory-caption"><span>THE NIGHT IN PICTURES</span><strong>The good stuff<br />stays with you.</strong><span>DRINK2 / YOUR EVENT</span></div></div>
        </article>
      </section>

      <section className="closing-line"><p>GOOD PEOPLE.<br /><em>GREAT NIGHT.</em></p><span>✳</span></section>

      <section className="download" id="download">
        <div className="download-top"><p className="section-label">THE NEXT ROUND STARTS HERE</p><span aria-hidden="true">↘</span></div>
        <h2>LET&apos;S MAKE<br /><em>A NIGHT</em><br />OF IT<span>.</span></h2>
        <div className="download-bottom">
          <div className="download-note"><span className="download-note-icon" aria-hidden="true"><MartiniIcon /></span><p>Round up your people.<br />We&apos;ll see you there.</p></div>
          <div className="download-ticket" aria-label="DRINK2 coming soon to Google Play"><div><span>ADMIT EVERYONE</span><span>NO. 002</span></div><strong>DRINK2</strong><p>The app for a better night together.</p><div className="ticket-bottom"><span><span className="play-mark" aria-hidden="true">▶</span> GOOGLE PLAY</span><span>COMING SOON ✳</span></div></div>
        </div>
      </section>

      <footer className="home-footer">
        <Brand />
        <div className="legal-links"><a href="/privacy">Privacy</a><a href="/terms">Terms</a></div>
        <span>© 2026 DRINK2 · THE NIGHT, TOGETHER.</span>
      </footer>
    </main>
  );
}
