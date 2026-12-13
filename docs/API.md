# API reference

Base URL: `http://localhost:3000` in development, or your Render URL in
production. All responses are JSON. Errors use `{ "error": "message" }` with an
appropriate HTTP status.

- Public routes are rate limited to 240 requests/minute per IP.
- Calculator routes are additionally limited to 120 requests/minute per IP.
- Admin routes require `Authorization: Bearer <token>` from `/api/admin/login`.

## Public endpoints

### `GET /api/health`

Liveness plus database state.

```json
{
  "ok": true,
  "service": "ipo-profit-desk",
  "version": "1.0.0",
  "database": { "status": "connected", "ping": { "ok": true, "latencyMs": 3 } },
  "accountsConfigured": true
}
```

Returns `503` when the database ping fails.

### `GET /api/config/public`

Non-secret runtime configuration (`syncIntervalHours`, `homeListedDays`),
attribution text and disclaimers. Never contains keys, hashes or tokens.

### `GET /api/home`

```json
{
  "windowDays": 60,
  "counts": { "open": 7, "upcoming": 24, "closed": 13, "listed": 43 },
  "open": [ /* rows */ ],
  "upcoming": [],
  "closed": [],
  "recent": [],
  "lastGmpRefresh": {},
  "sync": { "intervalHours": 12, "lastRun": {}, "stale": false }
}
```

`recent` contains only issues whose listing date falls inside the last
`windowDays` (60) days, enforced on the server. Each row includes `slug`,
`name`, `stage`, dates, `priceBand`, `issuePrice`, `lotSize`, `issueSizeCr`,
`listingPrice`, `listingGain`, `listingGainPercent`, `subscription`, `gmp`,
`dataWarnings`, `verification` and source freshness.

### `GET /api/ipos`

Query parameters: `stage` (`open|upcoming|closed|listed|all`), `q`, `board`
(`mainboard|sme|all`), `year`, `limit` (1-200, default 50), `offset`,
`watchlist` (comma-separated slugs).

```json
{ "total": 45, "items": [ /* rows */ ], "limit": 50, "offset": 0 }
```

### `GET /api/ipos/:slug`

Full detail: identifiers, dates, price band, lot size (may be `null`), documents,
official links, sources, verification, `dataWarnings`, current GMP and GMP
history. Add `?refresh=1` to force a provider detail fetch.

Returns `404` for an unknown slug.

### `GET /api/ipos/:slug/subscription?refresh=1`

Latest NSE/BSE subscription snapshot with category-wise demand and an `asOf`
timestamp. When no snapshot exists the fields are `null`, never zero.

### `GET /api/ipos/:slug/gmp-history`

```json
{ "slug": "example-limited", "gmp": { "status": "unavailable", "price": null }, "history": [] }
```

`status` is `live` when a value exists, otherwise `unavailable`. History is
only real provider observations.

### `POST /api/ipos/:slug/refresh`

Forces a live refresh of **one** IPO instead of waiting for the 12-hour sync.
It bypasses the provider cache and re-reads the official issue detail, the
official NSE/BSE subscription snapshot, and the GMP + listing sources (IPO
Watch, InvestorGain, IPO360), then writes only that row.

```json
{
  "slug": "example-limited",
  "refreshed": { "detail": true, "subscription": true, "gmp": true, "listing": true },
  "errors": [],
  "sources": [ /* per-source ok/stale/count */ ],
  "timings": { "officialMs": 995, "scrapersMs": 1964, "totalMs": 2978 },
  "ipo": { /* the updated detail payload */ }
}
```

`refreshed.*` is only `true` when a genuinely new value was applied. Provider
failures are reported in `errors` and the stored, verified values are kept — a
provider that falls back to its cached copy is marked stale and never rewrites
the displayed GMP. The official detail and subscription calls run in parallel
and use a shorter timeout (`REFRESH_HTTP_TIMEOUT_MS`, default 8 s) so a slow
official mirror cannot stall the button. The scraper sources get the same
per-source deadline with no retry, and an issue that has not listed yet skips
the two listing-history pages entirely. A healthy refresh completes in roughly
2-5 seconds and a slow upstream is capped instead of hanging. Rate limited to
12 refreshes per 5 minutes per IP. The 12-hour background sync is unaffected and
still keeps the whole site current.

### `GET /api/gmp`

GMP list for every issue with a scraped value. When no source has returned a
value yet:

```json
{ "configured": true, "status": "no_data", "count": 0, "items": [], "note": "..." }
```

### `GET /api/calendar?month=YYYY-MM`

Month view. Defaults to the current month. Returns `{ month, range, total, items }`;
each item carries the dates it belongs to. Dates are never invented.

### `GET /api/brokers` and `GET /api/brokers/:id`

Verified delivery-charge configurations. Every broker includes `sourceUrl`,
`verifiedAt` and a `delivery` object of decimal-fraction rates.

### `POST /api/calc/calculate`

```json
{
  "issuePrice": 100,
  "inputMode": "lots",
  "lots": 1,
  "lotSize": 100,
  "mode": "gain",
  "gainPercent": 20,
  "taxReservePercent": 20.8,
  "exchange": "NSE",
  "entryType": "ipo_allotment",
  "brokerId": "groww"
}
```

- `inputMode`: `lots` (requires `lots` and `lotSize`) or `quantity`.
- `mode`: `gain` (`gainPercent`), `gmp` (`gmpPerShare`) or `target` (`targetPrice`).
- `entryType`: `ipo_allotment` (no buy-side market charges) or `market_buy`.

Response fields: `shares`, `lots`, `issuePrice`, `sellPrice`, `applicationAmount`,
`saleValue`, `grossProfit`, `grossROI`, `buy`, `sell`, `buyCharges`,
`sellCharges`, `totalCharges`, `brokerage`, `statutoryCharges`, `gst`,
`dpCharges`, `netBeforeTax`, `costBasis`, `taxableGain`, `taxReserve`,
`netProfit`, `netROI`, `isProfit`, `disclaimer`, plus `broker` metadata.

Invalid input returns `400`; unknown broker returns `404`.

### `POST /api/calc/compare`

Same body plus `points` (up to 8 gain percentages, default `[5,10,15,20]`) and
optional `customGain` / `gmpPerShare`. Returns `{ ok, rows: [...] }` with
`label`, `sellPrice`, `grossProfit`, `totalCharges`, `taxReserve`, `netProfit`
and `netROI` per scenario.

### `GET /api/meta/sources`

Provider catalogue (role, URL, auth state, official flag), disclaimers and current
cache entry metadata.

## Account endpoints

Accounts are optional. A **4-digit code** is both the account identifier and the
password, so login is aggressively rate limited. The server stores only an HMAC
of the code. Guests keep using device-local storage.

### `POST /api/auth/login`

```json
{
  "code": "4821",
  "data": { "watchlist": ["example-limited"], "scenarios": [], "prefs": { "brokerId": "groww" } }
}
```

An unused code creates the account (`created: true`). An existing code merges the
supplied device data into the stored profile. Returns `{ token, account, created }`.
`400` for anything that is not exactly four digits.

### `GET /api/auth/me`

Requires `Authorization: Bearer <accountToken>`. Returns `{ account }`.

### `PUT /api/account`

Requires the account token. Body may contain `watchlist`, `scenarios` and `prefs`.
Only whitelisted preference keys are stored; unknown keys are dropped.

## Admin endpoints

### `GET /api/admin/status` (public)

`{ "configured": true }` - whether admin credentials are configured.

### `POST /api/admin/login`

```json
{ "username": "admin", "password": "your-password" }
```

Returns `{ token, user }`. Tokens expire after `JWT_EXPIRES_IN` (default 8h).
Failed logins are rate limited (8 attempts / 15 minutes).

All routes below require the Bearer token.

### `GET /api/admin/me`

Current admin identity.

### `POST /api/admin/refresh`

```json
{ "kind": "all", "includeHistory": false }
```

- `kind`: `calendar`, `gmp` or `all`.
- `includeHistory`: also backfill the historical issue index (insert-only).
- GMP refresh is a no-op with an explanatory error when no API key is set.

Returns stats and errors per provider. A `partial` status means some providers
failed while others succeeded.

### `GET /api/admin/refresh-logs?limit=20`

Recent refresh runs with duration, stats and errors.

### `GET /api/admin/providers`

Provider configuration state, last refresh timestamps and cache entries.

### `PUT /api/admin/ipos/:slug`

Manual correction. Allowed fields: `name`, `symbol`, `isin`, `sector`,
`issuePrice`, `lotSize`, `priceBandMin`, `priceBandMax`, `openDate`, `closeDate`,
`listingDate`, `allotmentDate`, `board`, `stage`, `note`.

The record is marked `admin-correction` and protected from later provider
overwrites. Returns the updated IPO.

### `DELETE /api/admin/ipos/:slug`

Deletes a stored IPO row. Returns `{ ok, deleted }`.

### `GET /api/admin/brokers`, `PUT /api/admin/brokers/:id`

List (including inactive) or update a broker. Editable: `name`, `sourceUrl`,
`verifiedAt`, `notes`, `delivery`, `active`. `sourceUrl` must be a valid URL.

### `POST /api/admin/brokers/:id/reset`

Restores the verified default configuration for that broker.

### `GET /api/admin/cache`, `DELETE /api/admin/cache?prefix=`

Inspect or clear provider cache entries. Omit `prefix` to clear everything.

### `GET /api/admin/db-health`

Connection state, ping, collection counts and database size statistics.

### `GET /api/admin/export?collection=ipos|brokers|gmp|refreshLogs`

Download a JSON export as an attachment. Unknown collections return `400`.
