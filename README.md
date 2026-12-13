# IPO Profit Desk

Track Indian IPOs, follow unofficial grey-market premium (GMP), and work out the
**real** money you keep after brokerage, statutory charges and a tax reserve.

Built as a single Node.js/Express service that serves a vanilla HTML/CSS/JS PWA
plus a JSON API, backed by MongoDB. No frontend framework, no build step.

> Educational planning tool, **not investment advice**. GMP is unofficial and
> speculative. Verify every issue on NSE, BSE and SEBI before applying.

---

## What it does

- **Homepage (`#/ipos`)** - open, upcoming, recently listed (last 60 days) and
  recently closed IPOs with issue price, lot size, issue size, listing price,
  listing gain, GMP and source freshness. This page replaces the old dashboard.
- **IPO detail** - price band, dates, lot size, issue size, subscription
  snapshot, listing price and gain, three-source GMP, official NSE/BSE/SEBI
  links, verification status and data-quality warnings. A **refresh button** on
  the detail page force-pulls that one IPO's GMP, subscription, listing price
  and gain live, without waiting for the 12-hour sync.
- **Profit calculator** - IPO allotment or market-buy entry, lots or shares,
  three sell modes (expected gain %, GMP, target price), five brokers with
  **Groww as the default**, a full 14-metric breakdown, tax reserve (default
  20.8%), saved scenarios and a 5/10/15/20/custom/GMP comparison.
- **GMP tracker** - current GMP, percentage, change and an append-only history.
  Every row shows its observation time and the contributing sources.
- **Calendar** - month view of opens, closes and listings.
- **Watchlist and saved scenarios** - device-local for guests; a 4-digit-code
  account syncs them (and preferences) to the server so the web app and Android
  wrapper share one profile.
- **Admin panel** - protected full sync, provider/cache status, 12-hour sync
  status, broker tariff editor, manual IPO corrections, DB health and JSON
  export.
- **Dark-only UI** - one consistent theme, no light mode.
- **PWA** - installable, offline app shell with cached data clearly marked.
- **Android wrapper** - lightweight Kotlin WebView app that loads the deployed
  HTTPS site (source in `android/`).

## Data integrity rules

- No fabricated IPO, GMP, subscription, lot-size or issue-size data. Unavailable
  values are shown as unavailable, never as `0`.
- Every displayed figure carries its source and last-updated time.
- GMP is labelled unofficial/speculative and attributed to IPO Watch,
  InvestorGain and IPO360. The headline number is the median of the sources that
  returned a value, and each source stays visible.
- A provider's stage label is reconciled against its own dates; once a past
  listing date is known the issue is treated as listed, never "closed".
- Admin corrections are authoritative and are not overwritten by refreshes.
- When a provider fails, cached data is served and explicitly marked stale.
- A full data sync runs every 12 hours; on hosts that sleep idle instances it
  also catches up on startup when the last good run is older than the interval.
  The per-IPO refresh button is independent: it force-pulls only the issue on
  screen and completes in about 2-5 seconds.

## Data sources

| Source | Used for | Auth |
| --- | --- | --- |
| [IPO Watch](https://ipowatch.in/ipo-grey-market-premium-latest-ipo-gmp/) | GMP, lot size, issue size, listing price/gain, performance history | None |
| [InvestorGain](https://www.investorgain.com/report/ipo-gmp-live/331/) | GMP, lot size, issue size, issue dates, subscription | None |
| [IPO360](https://www.ipo360.in/gmp) | GMP, expected gain, recent listing prices/gains | None |
| [IPOS.MARKETS](https://ipos.markets/) | Base IPO calendar, issue details, subscription snapshots, NSE/BSE/SEBI links | None |
| NSE / BSE / SEBI | Official verification links only | Public pages |

All market data is scraped from public pages; there are **no API keys** in the
project. The three GMP sites are the primary source for GMP, lot size, issue size
and listing figures, and each value keeps its provenance. IPOS.MARKETS fills the
calendar and official links. Respect the source sites and verify everything on
the exchanges before investing.

## Architecture

```
public/                 Vanilla PWA (HTML, CSS, ES modules, service worker)
server/
  app.js                Express app, security headers, static hosting
  server.js             Startup, DB bootstrap, 12-hour sync scheduler
  routes/api.js         Public REST API
  routes/admin.js       Protected admin API
  services/             IPO, scraper merge, account, broker, cache and sync logic
  providers/            Keyless adapters (IPOS.MARKETS, IPO Watch, InvestorGain, IPO360)
  models/               Mongoose models
public/js/calc-engine.js  Shared financial engine (browser + Node, tested)
tests/                  Financial + HTTP integration tests
android/                Kotlin WebView wrapper
scripts/                Dev runner, seeding, password hashing, icons
```

## Local development

Requirements: Node.js 20+ (tested on 24), npm. No local MongoDB needed - the dev
runner starts an in-memory database.

```bash
npm install
cp .env.example .env        # Windows: copy .env.example .env
npm run dev                 # http://localhost:3000
```

`npm run dev` starts an ephemeral in-memory MongoDB and seeds the verified
broker tariffs.

To use a real database instead:

```bash
# fill MONGODB_URI, ADMIN_PASSWORD_HASH and JWT_SECRET in .env first
npm run dev:atlas
```

### Admin credentials

```bash
npm run hash-password -- "a-strong-password-of-10-plus-chars"
# paste the printed ADMIN_PASSWORD_HASH into .env
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
# use the output as JWT_SECRET
```

The plaintext password is never stored or sent to the browser. The admin token
is kept in `sessionStorage`.

## Scripts

| Command | Purpose |
| --- | --- |
| `npm start` | Start the production server |
| `npm run dev` | Local server + in-memory MongoDB |
| `npm run dev:atlas` | Local server against `MONGODB_URI` with watch mode |
| `npm test` | Financial engine + HTTP integration tests |
| `npm run seed` | Seed/refresh broker tariff defaults |
| `npm run hash-password -- "..."` | Generate `ADMIN_PASSWORD_HASH` |

## API

Public endpoints are under `/api`; admin endpoints under `/api/admin` require a
Bearer token. See [docs/API.md](docs/API.md) for request/response examples.

## Deployment

See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) for MongoDB Atlas and Render
instructions, environment variables, free-tier caveats and the Android build.

## Calculator assumptions

- **IPO allotment** is not a secondary-market purchase: buy-side STT, stamp duty
  and exchange charges are zero. A market-buy mode models a listing-day purchase.
- Sell-side charges follow each broker's published delivery tariff: brokerage
  (with min/max rules), STT, exchange transaction charges, SEBI turnover fee,
  IPFT where applicable, stamp duty, DP charges and GST only on eligible fees.
- STT is not deductible from capital gains. The tax reserve is
  `taxable gain x 20.8%` by default and is an **estimate**, not a final liability.
- Broker tariffs are editable in the admin panel and always show the official
  source URL and the date they were verified.

## Tests

```bash
npm test
```

The suite covers rounding and charge maths against known results, lot/quantity
validation, GMP and scenario comparison, API shapes, the 60-day homepage window,
the 12-hour sync staleness rule, 4-digit-code accounts, admin authentication and
validation. Latest results: [docs/TEST-RESULTS.md](docs/TEST-RESULTS.md).

## Known limitations

See [docs/LIMITATIONS.md](docs/LIMITATIONS.md). Highlights: public pages can
change or rate-limit without notice, GMP disappears for many listed issues (shown
as unavailable), and Render's free tier sleeps - the 12-hour sync catches up on
startup but a wall-clock schedule needs an external cron.

## License

MIT. Market data remains subject to each provider's terms.
