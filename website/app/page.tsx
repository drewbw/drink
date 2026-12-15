"use client";

import { lazy, Suspense, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { EventFeatures } from "./EventFeatures";
import { Icon } from "./AppLink";
import { NightArt } from "./NightArt";
import Heatwave from "./Heatwave";
import { GOOGLE_PLAY_URL } from "./PlayLink";
import "./home.css";

// The invite flow (Supabase, accounts) is only needed when someone arrives through an invite link, so it loads in the
// browser on demand instead of with the page.
const InviteJoin = lazy(() => import("./InviteJoin").then((module) => ({ default: module.InviteJoin })));

/** Heatwave's own palette, its pale crowns swapped for saturated ones (as in the app). */
const HEAT = ["#4a3a9c", "#6b5ce0", "#8eb2ea", "#6e8c3c", "#a6c94a"];

/** Google Play's mark, in its own four colours. */
function GooglePlayLogo() {
  return (
    <svg className="hm-play-logo" viewBox="0 0 28 30" width="22" height="24" aria-hidden="true">
      <path fill="#4285F4" d="M2.2 1.3 15.4 15 2.2 28.7c-.5-.3-.8-.9-.8-1.6V2.9c0-.7.3-1.3.8-1.6Z" />
      <path fill="#34A853" d="M2.2 1.3c.5-.3 1.2-.3 1.8 0L19.8 10.4 15.4 15Z" />
      <path fill="#EA4335" d="M2.2 28.7 15.4 15l4.4 4.6L4 28.7c-.6.3-1.3.3-1.8 0Z" />
      <path fill="#FBBC04" d="m19.8 10.4 5.1 2.9c1.3.8 1.3 2.6 0 3.4l-5.1 2.9-4.4-4.6Z" />
    </svg>
  );
}

/** A number that climbs to its value once it scrolls into view (instantly with reduced motion). */
function Count({ to, suffix = "" }: { to: number; suffix?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [shown, setShown] = useState(0);
  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    let frame = 0;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      observer.disconnect();
      if (still) { setShown(to); return; }
      const start = performance.now();
      const tick = (now: number) => {
        const t = Math.min(1, (now - start) / 1600);
        setShown(Math.round(to * (1 - Math.pow(1 - t, 4))));
        if (t < 1) frame = requestAnimationFrame(tick);
      };
      frame = requestAnimationFrame(tick);
    }, { threshold: .5 });
    observer.observe(node);
    return () => { observer.disconnect(); cancelAnimationFrame(frame); };
  }, [to]);
  return <span ref={ref}>{shown.toLocaleString("en-NZ")}{suffix}</span>;
}

export default function Home() {
  const [invite, setInvite] = useState<{ appUrl: string; token: string } | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const token = params.get("invite")?.toLowerCase() ?? null;
    const role = params.get("role")?.toLowerCase() ?? null;
    const safeToken = token && /^[a-f0-9]{32}$/.test(token) ? token : null;
    const safeRole = role && ["host", "bartender", "guest"].includes(role) ? role : null;
    if (!safeToken) return;
    // The server cannot see the browser URL during the static render.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setInvite({ token: safeToken, appUrl: `drink2://invite/${safeToken}${safeRole ? `?role=${safeRole}` : ""}` });
  }, []);

  if (invite) return <Suspense fallback={null}><InviteJoin token={invite.token} appUrl={invite.appUrl} /></Suspense>;

  return (
    <main className="hm" id="top">
      <header className="hm-header">
        <Link className="hm-wordmark" href="/" aria-label="drink2 home">drink2</Link>
        <nav className="hm-nav" aria-label="Primary">
          <a href="#how">How it works</a>
          <a href="#guests">Join as a guest</a>
          <a href="#live">Live bar</a>
          <a className="hm-nav-cta" href="#download">Get the app</a>
        </nav>
      </header>

      <section className="hm-hero" aria-labelledby="hm-title">
        <div className="hm-hero-copy">
          <h1 id="hm-title">Your party, on tap.</h1>
          <p className="hm-lead">Build a drinks menu, share a QR code and let guests order from their phones.</p>
          <div className="hm-actions">
            <a className="hm-button" href={GOOGLE_PLAY_URL} target="_blank" rel="noopener noreferrer"><GooglePlayLogo />Get it on Google Play</a>
            <a className="hm-link" href="#how">How it works <Icon name="arrow" /></a>
          </div>
        </div>
      </section>

      <section className="hm-recap" id="live" aria-labelledby="hm-recap-title">
        <div className="hm-heat hm-heat-top" aria-hidden="true">
          <Heatwave colors={HEAT} source="bottom" spacing={1.25} spread={0.9} sharpness={0.9} fill={0} haze={0} fade={0.3} grain={0.25} />
        </div>
        <div className="hm-heat hm-heat-bottom" aria-hidden="true">
          <Heatwave colors={HEAT} source="top" spacing={1.25} spread={0.9} sharpness={0.9} fill={0} haze={0} fade={0.3} grain={0.25} />
        </div>
        <div className="hm-recap-copy">
          <p className="hm-recap-kicker">Live at the bar</p>
          <h2 id="hm-recap-title">Every drink,<br />live.</h2>
          <p className="hm-recap-lead">See what’s been poured, what’s up next and how long guests are waiting.</p>
          <div className="hm-stats">
            <div><p className="hm-stat hm-lime"><Count to={86} /></p><p className="hm-stat-label">drinks poured</p></div>
            <div><p className="hm-stat hm-lavender"><Count to={4} suffix=" min" /></p><p className="hm-stat-label">average wait</p></div>
            <div><p className="hm-stat hm-cyan">11 PM</p><p className="hm-stat-label">busiest hour</p></div>
          </div>
          <p className="hm-recap-note">Sample event data</p>
        </div>
      </section>

      <section className="hm-section" id="how" aria-labelledby="hm-how-title">
        <h2 id="hm-how-title" className="hm-heading">How it works</h2>
        <ol className="hm-steps">
          <li className="hm-step">
            <div className="hm-art"><NightArt kind="invite" /></div>
            <h3>Invite your guests</h3>
            <p>Create an event and share the invite link or QR code.</p>
          </li>
          <li className="hm-step">
            <div className="hm-art"><NightArt kind="drink" /></div>
            <h3>Take orders</h3>
            <p>Guests pick a drink on their phones. Orders go straight to the bar.</p>
          </li>
          <li className="hm-step">
            <div className="hm-art"><NightArt kind="camera" /></div>
            <h3>Relive the party</h3>
            <p>Share photos as you go, then look back at the recap together.</p>
          </li>
        </ol>
      </section>

      <section className="hm-section hm-guests" id="guests" aria-labelledby="hm-guests-title">
        <div className="hm-guests-copy">
          <h2 id="hm-guests-title" className="hm-heading">No app?<br /><span>No problem.
              <svg aria-hidden="true" viewBox="0 0 420 38" preserveAspectRatio="none">
                <path d="M3 27Q150 -6 407 8L415 15Q203 10 18 36Z" />
              </svg>
            </span></h2>
          <p className="hm-guests-lead">Scan the QR code or tap your invite link to order right from your browser.</p>
        </div>
        <figure className="hm-guest-shot">
          <div className="hm-phone" role="img" aria-label="Guest invitation with a Join on the web button and an option to sign in.">
            <div className="hm-phone-bar">
              <strong>drink2</strong>
              <span>Get the app <Icon name="external" /></span>
            </div>
            <div className="hm-phone-content">
              <small>Guest invitation</small>
              <strong>You’re on<br />the list.</strong>
              <p>Join and order drinks with just your name.</p>
              <div>Join on the web <Icon name="arrow" /></div>
              <span>Sign in with my account</span>
            </div>
          </div>
        </figure>
      </section>

      <EventFeatures />

      <section className="hm-download" id="download" aria-labelledby="hm-download-title">
        <h2 id="hm-download-title">Make a night <em>of it.</em></h2>
        <p>Guests can already join from their browser.</p>
        <a className="hm-button hm-button-light" href={GOOGLE_PLAY_URL} target="_blank" rel="noopener noreferrer"><GooglePlayLogo />Get it on Google Play</a>
      </section>

      <footer className="hm-footer">
        <div className="hm-footer-links">
          <nav aria-label="Explore drink2">
            <a href="#how">How it works</a>
            <a href="#guests">Join as a guest</a>
            <a href="#features">Event features</a>
            <a href="#live">Live bar</a>
          </nav>
          <a className="hm-up" href="#top" aria-label="Back to top"><Icon name="arrow" size={24} /></a>
        </div>
        <div className="hm-signature" role="img" aria-label="drink2">
          <div className="hm-seal" aria-hidden="true"><NightArt kind="drink" /></div>
        </div>
        <div className="hm-footer-base">
          <small>© 2026 drink2</small>
          <nav aria-label="Legal">
            <a href="/privacy">Privacy</a>
            <a href="/terms">Terms</a>
          </nav>
        </div>
      </footer>
    </main>
  );
}
