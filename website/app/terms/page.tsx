export const metadata = {
  title: "Terms of Use — DRINK2",
  description: "Terms that apply when using DRINK2.",
};

export default function TermsOfUse() {
  return (
    <main className="legal-page">
      <header className="legal-header"><Brand /><Link href="/">Back home</Link></header>
      <article>
        <p className="eyebrow">LEGAL · EFFECTIVE 15 AUGUST 2026</p>
        <h1>Terms of use.</h1>
        <p className="legal-lead">These terms govern your use of the DRINK2 app, website, invitations, and event services. By using DRINK2, you agree to them.</p>

        <h2>Eligibility</h2>
        <p>You must be legally able to enter these terms. If an event involves alcohol, you must meet the legal drinking age and all other requirements that apply where the event takes place.</p>

        <h2>Accounts and guest access</h2>
        <p>Keep your account and device secure and give us accurate information. You are responsible for activity under your account. A guest may join with a name-only anonymous account. Anonymous accounts may not be recoverable after logout or device loss.</p>

        <h2>Events and responsible use</h2>
        <p>DRINK2 helps people coordinate private events and requests. We do not sell, supply, deliver, or serve alcohol and we do not verify a person&apos;s age or licensing status. Hosts, bartenders, and guests are solely responsible for lawful and responsible service, consent, safety, and compliance with venue rules and local law. Never use DRINK2 to pressure unsafe consumption or coordinate illegal activity.</p>

        <h2>Your content</h2>
        <p>You retain ownership of content you upload. You give DRINK2 a limited licence to host, process, display, and transmit that content only as needed to operate and improve the service. You must have permission to share content featuring other people and must not upload unlawful, harmful, infringing, or abusive material.</p>

        <h2>Acceptable use</h2>
        <p>Do not interfere with the service, probe or bypass security, scrape personal information, impersonate others, misuse invitations, submit fraudulent requests, distribute malware, or use DRINK2 in a way that harms people or violates law. We may restrict or remove access where reasonably necessary to protect users or the service.</p>

        <h2>Availability and changes</h2>
        <p>We aim to keep DRINK2 reliable, but the service may change, pause, or be unavailable. Features may be added, removed, or updated. We do not guarantee that every invitation, notification, request, or stored item will always be delivered or retained.</p>

        <h2>Disclaimers and liability</h2>
        <p>To the extent permitted by law, DRINK2 is provided “as is” and without implied guarantees beyond those that cannot legally be excluded. DRINK2 is not responsible for event conduct, alcohol service, user content, third-party services, or indirect or consequential loss. Nothing in these terms excludes rights or liability that cannot be excluded under applicable law.</p>

        <h2>Ending use</h2>
        <p>You may stop using DRINK2 at any time. We may suspend or end access for serious or repeated violations, security risk, legal requirements, or discontinuation of the service. Provisions that logically continue after termination will remain in effect.</p>

        <h2>Law and contact</h2>
        <p>These terms are governed by the laws of New Zealand. Before starting formal proceedings, both sides should try in good faith to resolve the issue. Questions can be sent to <a href="mailto:legal@drink2.co">legal@drink2.co</a>.</p>
      </article>
      <footer className="legal-footer"><span>© 2026 DRINK2</span><a href="/privacy">Privacy policy</a></footer>
    </main>
  );
}
import Link from "next/link";
import { Brand } from "../Brand";
