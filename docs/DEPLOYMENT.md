# Deployment guide

This app is one Node service that serves both the PWA and the API. You need a
MongoDB database (Atlas free tier is enough) and an HTTPS host (Render).

---

## 1. MongoDB Atlas

1. Create a free account at <https://www.mongodb.com/atlas> and a **free M0**
   cluster.
2. **Database Access** -> add a database user with a strong password. Give it
   `readWrite` on the app database only.
3. **Network Access** -> add an IP allow-list entry. Render's free instances use
   dynamic egress, so the simplest option is `0.0.0.0/0`. Tighten this if you
   move to a host with static egress.
4. **Connect** -> **Drivers** -> copy the `mongodb+srv://...` connection string.
5. Replace `<password>` with the user's password. Keep `retryWrites=true`.

Test it locally before deploying:

```bash
MONGODB_URI="mongodb+srv://..." npm run dev:atlas
```

The server creates indexes automatically and seeds broker tariffs on first start.

---

## 2. Render

### Option A - Blueprint

The repository includes `render.yaml`. In Render: **New -> Blueprint**, connect
the GitHub repo, then fill the secret environment variables it prompts for.

### Option B - Manual web service

1. **New -> Web Service**, connect the GitHub repository.
2. Runtime **Node**, build command `npm install`, start command `npm start`.
3. Health check path: `/api/health`.
4. Add the environment variables below.
5. Deploy. Render provides HTTPS automatically.

### Required environment variables

| Variable | Value |
| --- | --- |
| `NODE_ENV` | `production` |
| `MONGODB_URI` | Atlas connection string (secret) |
| `MONGODB_DB` | `ipo_profit_desk` |
| `ADMIN_USERNAME` | your admin username |
| `ADMIN_PASSWORD_HASH` | bcrypt hash, **not** the plaintext password (secret) |
| `JWT_SECRET` | 32+ random characters (secret) |
| `PUBLIC_BASE_URL` | `https://your-service.onrender.com` |
| `TRUST_PROXY` | `true` |

### Optional environment variables

| Variable | Default | Notes |
| --- | --- | --- |
| `CORS_ORIGINS` | empty | Comma-separated; blank means same-origin only. |
| `ENABLE_SCHEDULER` | `true` | In-process 12-hour full sync. Startup catches up after sleep. |
| `SYNC_INTERVAL_HOURS` | `12` | Full sync cadence: calendar, details, GMP and listings. |
| `CACHE_GMP_MS` | `2700000` | Upstream scraper cache. |
| `HTTP_TIMEOUT_MS` | `15000` | Upstream request timeout. |

Generate the two admin secrets locally:

```bash
npm run hash-password -- "a-strong-password"
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

Never commit `.env`, the plaintext password, the hash, or the JWT secret.

---

## 3. Free-tier behaviour (important)

- Render **free** web services **sleep** after inactivity and cold-start on the
  next request. The first request after sleep can take 30-60 seconds.
- The in-process scheduler runs a **full sync every 12 hours** while the
  instance is awake, and **startup catches up immediately** when the last
  successful sync is older than 12 hours. A sleeping instance therefore syncs
  as soon as it wakes.
- For a guaranteed wall-clock cadence, an external cron (GitHub Actions,
  cron-job.org, or a paid always-on instance) can also:
  1. `POST https://YOUR-SERVICE.onrender.com/api/admin/login` with the admin
     credentials from secrets to obtain a token, then
  2. `POST /api/admin/refresh` with `{"kind":"all"}` and
     `Authorization: Bearer <token>`.
- A lightweight `GET /api/health` ping every 10-14 minutes keeps a free instance
  warm, within Render's fair-use expectations.
- Mongo Atlas M0 has a 512 MB storage cap, shared CPU and connection limits. The
  dataset here (a few thousand IPO rows plus cache entries) is small, but prune
  old refresh logs and cache entries if you keep history for a long time.

Suggested refresh cadence:

| Data | Cadence | Why |
| --- | --- | --- |
| Calendar / details / GMP / listings | every 12 hours | One consistent full sync, cached per source with timeouts |
| Fresh subscription during bidding | on demand | Short client cache; non-blocking fallback when upstream is slow |

---

## 4. Post-deploy verification

```bash
curl https://YOUR-SERVICE.onrender.com/api/health
curl https://YOUR-SERVICE.onrender.com/api/config/public
curl https://YOUR-SERVICE.onrender.com/api/home
curl -I https://YOUR-SERVICE.onrender.com/manifest.webmanifest
```

Then in a browser:

1. The homepage loads with open, upcoming and last-60-days listings.
2. Open an IPO and confirm listing price, source links and data-quality notes.
3. Run a calculator calculation and compare scenarios.
4. Sign in to `/#/admin`, trigger **Refresh all**, and confirm the log.
5. Install the PWA and reload offline - cached data must be labelled.

---

## 5. Android wrapper

The wrapper loads the deployed HTTPS URL; it does not bundle the web app.

1. Set the URL in `android/gradle.properties` (`webAppUrl`).
2. Build from the `android/` folder with JDK 20:

   ```bash
   cd android
   ./gradlew assembleDebug
   ```

   Windows:

   ```powershell
   cd android
   .\gradlew.bat assembleDebug
   ```

3. The APK is written to
   `android/app/build/outputs/apk/debug/app-debug.apk`.
   Launcher icons are regenerated with `node scripts/generate-android-icons.js`.

### Release signing

```bash
keytool -genkeypair -v -keystore release.keystore \
  -alias ipo-profit-desk -keyalg RSA -keysize 2048 -validity 10000
```

Create `android/keystore.properties` (never commit it):

```properties
storeFile=../release.keystore
storePassword=...
keyAlias=ipo-profit-desk
keyPassword=...
```

Then run `./gradlew assembleRelease`. Keep the keystore and passwords backed up;
losing them prevents future updates to the same Play Store listing.

---

## 6. Security checklist

- `.env` and signing files are git-ignored.
- `ADMIN_PASSWORD_HASH` and `JWT_SECRET` are set only in the host dashboard.
- `CORS_ORIGINS` is blank in production unless another origin is genuinely needed.
- Rotate `JWT_SECRET` to invalidate all admin sessions.
- Keep dependencies patched: `npm audit`.
