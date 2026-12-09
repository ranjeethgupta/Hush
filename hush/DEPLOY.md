# Deploy Hush on Render (step by step)

Hush runs as one Node web service with a persistent disk for its SQLite database. Render gives you HTTPS and WebSockets automatically, which the app needs for location and live chat.

## 0. What you need
- A GitHub account and a Render account (render.com)
- A Twilio account with a **Verify** service (for real SMS codes)
- Node 20+ and Git on your computer (only to generate a key and push the code)

## 1. Generate your encryption key
    node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
Save the 64-character result somewhere safe. This is `ENC_KEY`. **Never change or lose it**: it protects stored phone numbers and messages.

## 2. Set up Twilio Verify
1. In the Twilio Console go to Verify > Services > Create new, name it "Hush", enable SMS.
2. Copy the **Service SID** (starts with `VA`). Also copy your Account SID and Auth Token from the Console home.
3. A trial account only sends codes to numbers you have verified in Twilio. Upgrade to message the public.
4. For Indian numbers, complete Twilio's DLT registration, or codes will be blocked. This can take several days, so start early.

## 3. Push the code to GitHub
    unzip hush.zip && cd hush
    git init && git add . && git commit -m "Hush"
    git branch -M main
    git remote add origin https://github.com/YOUR-USER/hush.git
    git push -u origin main
`.env` and the database are git-ignored, so no secrets are uploaded.

## 4. Create the service on Render
1. Render Dashboard > New > **Blueprint** > connect your GitHub repo. Render reads `render.yaml`.
2. Fill in the values it asks for:
   - `ENC_KEY`: from step 1
   - `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_VERIFY_SID`: from step 2
   - `ADMIN_PHONES`: your own number in international format, e.g. `+919812345678` (becomes admin on first sign-in)
   - `OPENAI_API_KEY`: optional, leave blank to use the built-in keyword filter
3. Click **Apply**. The first build takes a few minutes. The plan is Starter (about $7/month) because the database needs a persistent disk.

## 4b. Without the Blueprint (manual)
New > Web Service > your repo. Runtime Node, build `npm install`, start `npm start`, plan Starter, health check path `/healthz`. Add a Disk mounted at `/var/data`. Add the environment variables from `render.yaml` (use `DB_PATH=/var/data/hush.db`, `NODE_ENV=production`, and your own random `JWT_SECRET`).

## 5. Test it
1. Open `https://hush-xxxx.onrender.com` (shown on the service page) on your phone.
2. Enter your number as +91..., receive the SMS code, create a profile, allow location.
3. Use a second phone or a friend to check Nearby, Message, groups and live chat.
4. Check **Logs** in Render if anything fails. A missing `ENC_KEY` or `JWT_SECRET` stops the server at startup with a clear message.

## 6. Go public checklist
- Add a custom domain: Service > Settings > Custom Domains. HTTPS is issued for you.
- Render snapshots the disk daily, but also download backups of `/var/data/hush.db` regularly.
- Keep it to **one instance**. SQLite and in-memory sockets don't support scaling out. To scale, move to Postgres and a Redis Socket.io adapter.
- Add Privacy Policy, Terms and a minors policy before launch. See README for the compliance notes.

## Troubleshooting
- **No SMS arrives:** trial account, unverified number, or missing DLT registration for India.
- **"Allow location access" message:** the site must be on HTTPS and the browser permission must be allowed.
- **Data disappeared after deploy:** the service is on a free plan or `DB_PATH` isn't on the mounted disk.
- **Build fails on better-sqlite3:** confirm `NODE_VERSION` is 20 or 22.
