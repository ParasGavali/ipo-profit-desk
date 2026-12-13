# Test results

Last run: 2026-12-13 · Node.js v24.2.0 · Windows

```bash
npm test
```

```
ℹ tests 37
ℹ pass 37
ℹ fail 0
ℹ duration_ms ~15.7s
```

The suite uses Node's built-in test runner. HTTP tests start the Express app
against an in-memory MongoDB (`mongodb-memory-server`), so no local database is
required. The 12-hour scheduler is disabled in tests (`ENABLE_SCHEDULER=false`).

## Financial engine (`tests/calc.test.js`, 14 tests)

| Test | What it proves |
| --- | --- |
| Zerodha IPO 1 lot at 100, listing at 120 | Exact charge breakdown, rounding, 14 metrics |
| Groww minimum brokerage and maximum cap | Min/max clamp rules on delivery brokerage |
| Upstox flat delivery brokerage | Flat fee charged once on the sell leg, not both sides |
| IPO allotment waives buy-side STT/stamp/exchange | Allotment is not a market purchase |
| Market-buy mode adds buy-side delivery charges | Correct buy-side STT, stamp duty, exchange fee |
| GMP mode derives sell price | `issuePrice + gmpPerShare`, percent computed from that |
| Target-price mode | Manual selling price honoured |
| Loss scenario | Zero tax reserve, negative net profit, red state |
| Configurable tax reserve incl. zero | Reserve percentage is user-controlled |
| Lot-size validation | Quantity must be a multiple of lot size in lots mode |
| Quantity mode without lot constraint | Market-buy share quantities accepted |
| Scenarios include 5, 10, 15, 20, custom, GMP | Comparison rows and labels |
| Brokerage clamp helper | Percent-of-turnover min/max boundaries |
| Invalid inputs rejected | Useful field-level messages |

Known-value check (Zerodha, 1 lot × 100 shares, issue ₹100, 20% gain):

```
saleValue      12000.00
grossProfit     2000.00
totalCharges      27.79
statutory         12.38
gst                0.07
dp                15.34
taxableGain     1984.21
taxReserve       412.72   (20.8%)
netProfit       1559.49
netROI            15.59%
```

The same numbers were reproduced in the browser UI. Groww is the default broker
in the calculator and falls back to Groww when a stored broker is unavailable.

## API and integration (`tests/api.test.js`, 23 tests)

- Health endpoint and database ping; accounts-configured flag, no secrets.
- Public config contains no API keys, hashes or tokens; exposes
  `syncIntervalHours: 12` and `homeListedDays: 60`.
- Broker list exposes all five brokers with source URL and verification date.
- Calculator endpoint and comparison endpoint response shapes.
- IPO list, search, filters and watchlist query.
- IPO detail, missing-slug 404, GMP `unavailable` empty state.
- Per-IPO live refresh route rejects an unknown slug with 404 before touching
  any provider.
- `/api/home` open, upcoming, recently closed and last-60-days listings with
  listing price, listing gain and lot size; `/api/home` exposes sync metadata.
- 12-hour sync staleness rule: stale after 12h, fresh before, and an `error`
  status is always stale.
- Calendar month payload.
- Source catalogue documents every scraper and rejects the old `ipoguru` id.
- 4-digit-code account: create, restore, update prefs/watchlist, invalid code
  rejected, unauthenticated `/me` rejected.
- Admin auth required on protected routes; bad credentials rejected.
- Admin login, `/me`, provider status (with sync status), DB health.
- Broker edit validation and reset-to-default.
- Manual IPO correction is authoritative and survives provider merges.
- Refresh endpoint rejects an unknown `kind`.
- Export contains broker data and no secrets.

## Browser verification (Chrome, 2026-12-12/13)

Verified against the live dev server on `http://localhost:3100` with the real
IPOS.MARKETS dataset plus the three live GMP/scraper sources and an in-memory
MongoDB:

| Area | Result |
| --- | --- |
| Homepage (`#/ipos`) | Dark-only; Open, Upcoming, Recently listed (last 60 days) and Recently closed sections; source labels and timestamps |
| Listing data | Listing price, listing gain, lot size and issue size shown in cards and the listing table; Encube Ethicals and Monomark Engineering appear in recently closed/listed with listing prices |
| Detail page | Price band, lot size, issue size, subscription, listing price/gain, three-source GMP, source links, official verification links, data-quality note |
| Calculator | 14 metrics; 3 modes; gain/GMP/target; Groww default; scraped lot size; loss state red; comparison 5/10/15/20 |
| Saved scenarios | Save dialog, local-storage persistence, load and delete |
| Accounts | Login with a 4-digit code creates an account; watchlist/prefs restore and sync to the server |
| Calendar | December 2026 grid, opens/closes/lists counts |
| GMP tracker | Live values merged from IPO Watch, InvestorGain and IPO360 with per-source attribution |
| Settings | Dark-only (no theme switch), defaults, device ID, account sign-in/out, local-data clearing |
| Admin | Sign-in, live DB stats, provider + 12-hour sync status, cache table, broker editor, IPO correction search, full sync, export |
| PWA | Service worker registered and controlling the page |
| Console | No errors or warnings across homepage, IPO list and calculator |
| Responsive | No horizontal overflow at 1536 px; mobile-first CSS with drawer navigation |

## Not covered by automated tests

- Real device / emulator testing of the Android APK (no device attached).
- Live Render deployment (no Render credentials).
- Long-running 12-hour scheduler over multiple real cycles (verified: startup
  catch-up, admin full sync, and the staleness rule; the interval itself is
  asserted in code/tests).
- Payment/broker order placement (out of scope; the app is a calculator).
