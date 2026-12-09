# Hush: anonymous nearby community

Real phone-OTP sign-in, nearby discovery, anonymous groups with live chat, moderation, reports, blocks, and data export/delete.
Stack: Node 20+, Express 5, Socket.io, SQLite (better-sqlite3), vanilla JS frontend served from `public/`.

## Run locally
    npm install
    cp .env.example .env     # set JWT_SECRET and ENC_KEY (command inside the file)
    npm start                # http://localhost:3000  (OTP prints in the console until Twilio is set)

## Deploy
See **DEPLOY.md** for the full Render walkthrough (`render.yaml` is included).

## Privacy design
- Phone numbers: AES-256-GCM encrypted, plus a keyed hash for lookups. Never returned by any endpoint.
- Group members get random aliases per group; owners appear as `Admin`. Only moderators can map an alias to an account (when banning), and that is audit-logged.
- Locations are stored at about 500 m precision, and distances are rounded, to blunt triangulation.
- Message text is encrypted at rest. Users can export or delete their data.

## Not included yet (do before a wide public launch)
Typing indicators and read receipts in one-to-one chat, payments (Premium flag exists; wire Razorpay/Stripe webhooks to set `users.premium`), ads, push notifications, refresh-token rotation, CSRF/device fingerprinting, a PWA manifest, admin analytics, and legal pages (Privacy Policy, Terms, cookie consent). The app enforces 18+ by self-declared age only. A public stranger-meeting app needs a minors policy, a grievance officer and compliance with India's DPDP Act / GDPR. Get legal review.
SQLite suits one server; move to Postgres and Redis for the Socket.io adapter before scaling out.
