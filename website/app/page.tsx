"use client";

import { lazy, Suspense, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AppIcon, type AppIconName } from "./AppIcons";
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

/** A feature's icon, as the app shows it: the glyph in a dark rounded square. */
function FeatureIcon({ name, light = false }: { name: AppIconName; light?: boolean }) {
  return <span className={`hm-icon${light ? " hm-icon-light" : ""}`}><AppIcon name={name} size={24} /></span>;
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
    <main className="hm">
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
          <h1 id="hm-title">The night, together.</h1>
          <p className="hm-lead">Invite your people, keep the drinks flowing and hold on to the best moments. One app for the whole night.</p>
          <div className="hm-actions">
            <a className="hm-button" href={GOOGLE_PLAY_URL} target="_blank" rel="noopener noreferrer"><GooglePlayLogo />Get the app</a>
            <a className="hm-link" href="#how">How it works</a>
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
          <p className="hm-recap-lead">Watch the night unfold as it happens: every order, every pour, and exactly how long the queue is.</p>
          <div className="hm-stats">
            <div><p className="hm-stat hm-lime"><Count to={86} /></p><p className="hm-stat-label">drinks poured</p></div>
            <div><p className="hm-stat hm-lavender"><Count to={4} suffix=" min" /></p><p className="hm-stat-label">average wait</p></div>
            <div><p className="hm-stat hm-cyan">11 PM</p><p className="hm-stat-label">busiest hour</p></div>
          </div>
          <p className="hm-recap-note">An example night.</p>
        </div>
      </section>

      <section className="hm-section" id="how" aria-labelledby="hm-how-title">
        <p className="hm-eyebrow">How it works</p>
        <h2 id="hm-how-title" className="hm-heading">Three steps to<br />a better night.</h2>
        <div className="hm-steps">
          <article className="hm-step">
            <FeatureIcon name="qr-code-outline" />
            <h3>Send the invite</h3>
            <p>Create your event and share a link or a QR code. Guests are in within seconds.</p>
          </article>
          <article className="hm-step">
            <FeatureIcon name="wine-outline" />
            <h3>Order from your phone</h3>
            <p>Guests pick a drink and it lands in the bar&apos;s queue, so the bartender always knows what&apos;s next.</p>
          </article>
          <article className="hm-step">
            <FeatureIcon name="aperture-outline" />
            <h3>Keep the moments</h3>
            <p>Share photos through the night, then look back on it together with your recap.</p>
          </article>
        </div>
      </section>

      <section className="hm-section hm-guests" id="guests" aria-labelledby="hm-guests-title">
        <div className="hm-guests-copy">
          <p className="hm-eyebrow">Join as a guest</p>
          <h2 id="hm-guests-title" className="hm-heading">No app?<br />No problem.</h2>
          <p className="hm-guests-lead">Guests can join right from their browser. Scan the QR code or tap the invite link, add your name, and order drinks straight to the bar. Nothing to download.</p>
          <ul className="hm-guests-points">
            <li><AppIcon name="checkmark-circle" size={24} />Join with just your name</li>
            <li><AppIcon name="checkmark-circle" size={24} />Order from the bar&apos;s menu</li>
            <li><AppIcon name="checkmark-circle" size={24} />Follow your drink as it&apos;s made</li>
          </ul>
        </div>
        <figure className="hm-guest-shot">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/guest-join.png" alt="The drink2 web page a guest sees after scanning an invite: Join on the web, with just their name." width={390} height={844} />
        </figure>
      </section>

      <section className="hm-section hm-section-tight" aria-labelledby="hm-more-title">
        <p className="hm-eyebrow">Everything for the night</p>
        <h2 id="hm-more-title" className="hm-heading">Made for the people<br />behind the bar, too.</h2>
        <div className="hm-tiles">
          <article className="hm-tile hm-tile-dark">
            <FeatureIcon name="glass-cocktail" light />
            <h3>Mix</h3>
            <p>Cocktail recipes matched to what&apos;s already on your shelf.</p>
          </article>
          <article className="hm-tile">
            <FeatureIcon name="beer-outline" />
            <h3>Bar stock</h3>
            <p>Track what&apos;s left as you pour, with a heads-up before anything runs out.</p>
          </article>
          <article className="hm-tile">
            <FeatureIcon name="aperture-outline" />
            <h3>Moments</h3>
            <p>Photos and videos from the night, shared with the people who were there.</p>
          </article>
          <article className="hm-tile">
            <FeatureIcon name="dice-outline" />
            <h3>Party games</h3>
            <p>Games for the whole room, built right into your event.</p>
          </article>
        </div>
      </section>

      <section className="hm-download" id="download" aria-labelledby="hm-download-title">
        <h2 id="hm-download-title">Make a night<br />of it.</h2>
        <p>drink2 is coming soon to Google Play. Guests can already join any event from the web.</p>
        <span className="hm-button hm-button-light" aria-disabled="true">Coming soon to Google Play</span>
      </section>

      <footer className="hm-footer">
        <Link className="hm-wordmark" href="/" aria-label="drink2 home">drink2</Link>
        <nav aria-label="Legal"><a href="/privacy">Privacy</a><a href="/terms">Terms</a></nav>
        <p>© 2026 drink2</p>
      </footer>
    </main>
  );
}
