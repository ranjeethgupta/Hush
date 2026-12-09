# Hush: anonymous nearby community

Real phone-OTP sign-in, nearby discovery, anonymous groups with live chat, moderation, reports, blocks, and data export/delete.
Stack: Node 20+, Express 5, Socket.io, SQLite (better-sqlite3), vanilla JS frontend served from `public/`.

## Run locally
    npm install
    cp .env.example .env     # set JWT_SECRET and ENC_KEY (command inside the file)
    npm start                # http://localhost:3000  (OTP prints in the console until Twilio is set)

## Go live with real SMS
1. Create a Twilio account, then a **Verify** service (Console > Verify > Services). For India, complete Twilio's DLT registration.
2. Put `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_VERIFY_SID` in the host's environment variables. Set `NODE_ENV=production`.
3. Deploy on a host with HTTPS and a **persistent disk** for the SQLite file (Render, Railway, Fly.io). Set `DB_PATH` to the mounted disk. Geolocation only works over HTTPS.
4. To make yourself admin, put your number in `ADMIN_PHONES` before first sign-in.
5. Optional: `OPENAI_API_KEY` switches moderation from a keyword filter to OpenAI's moderation API.

## Privacy design
- Phone numbers: AES-256-GCM encrypted, plus a keyed hash for lookups. Never returned by any endpoint.
- Group members get random aliases per group; owners appear as `Admin`. Only moderators can map an alias to an account (when banning), and that is audit-logged.
- Locations are stored at about 500 m precision, and distances are rounded, to blunt triangulation.
- Message text is encrypted at rest. Users can export or delete their data.

## Not included yet (do before a wide public launch)
One-to-one chat, payments (Premium flag exists; wire Razorpay/Stripe webhooks to set `users.premium`), ads, push notifications, refresh-token rotation, CSRF/device fingerprinting, a PWA manifest, admin analytics, and legal pages (Privacy Policy, Terms, cookie consent). The app enforces 18+ by self-declared age only. A public stranger-meeting app needs a minors policy, a grievance officer and compliance with India's DPDP Act / GDPR. Get legal review.
SQLite suits one server; move to Postgres and Redis for the Socket.io adapter before scaling out.
