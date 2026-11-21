# Live embedded donations — 7 November 2026

Published drink2.co/donate as Site version 24, source commit ed8ceb2dd5fae89ffc575a78c2a079a65e899ea3. Stripe keys and the generated webhook signing secret are stored as Sites runtime secrets, not in source or public app configuration. The production runtime environment revision is 2.

The restricted key was verified against the Stripe account; charges are enabled. The donation webhook was created for checkout.session.completed, checkout.session.async_payment_succeeded and checkout.session.async_payment_failed. The handler verifies HMAC signatures and timestamp tolerance. Stripe is the donation ledger; no app entitlement is granted from a return URL or webhook acknowledgement.

The current Stripe API requires ui_mode=embedded_page. The previously implemented embedded mode was rejected by the API and corrected before final verification.

Live checks on https://drink2.co:
- Donation page: HTTP 200.
- Invalid amount: HTTP 400.
- Foreign request origin: HTTP 403.
- Valid NZD custom amount: HTTP 200 with an embedded Checkout Session.
- Unsigned, invalid-signature and expired-signature webhooks: HTTP 400.
- Valid signed verification event: HTTP 200.
- Mobile Chrome: Stripe's embedded form displays Support DRINK2, the chosen NZ$5.00 amount, email/payment method fields and Donate. No card details were entered and no payment was submitted.

Browser screenshots and verification scripts are in the website checkout's ignored outputs/ directory. The confirmed visible payment form is outputs/checkout-scrolled.png. Full-page screenshots can leave cross-origin iframe content blank; the viewport screenshot and frame contents establish the rendered checkout.

The native own-profile Donate action opens https://drink2.co/donate directly, beside Log out. It is absent on other people's profiles. The price monitor list now uses 105-pixel charts and tighter spacing with a smaller headline price to fit more quotes.

No native store release was published. The Expo preview serves the native source changes.
