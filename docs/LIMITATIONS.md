# Known limitations and future improvements

## Data limitations

- **Values come from public pages, not official APIs.** GMP, lot size, issue size
  and listing prices are scraped from IPO Watch, InvestorGain and IPO360. If none
  of them publish a value the app shows it as unavailable; it never guesses or
  invents a number and never shows `0` for missing data. The calculator asks the
  user for a lot size when no source publishes one.
- **Issue size, face value, registrar and lead managers are still sometimes
  missing.** They are displayed as unavailable (`—`), never as `0`.
- **Stage labels can contradict dates.** When an upstream group says "open" but
  the close date has passed, the record is stored as closed with a visible
  data-quality note. Once listing history shows a past listing date the issue is
  treated as listed, not closed.
- **GMP is unofficial.** GMP is unregulated, speculative and can disappear for
  listed issues. The headline value is the median of the sources that returned a
  value and every contributing source stays visible. History only contains real
  observations.
- **Subscription snapshots are point-in-time.** The dataset updates a few times
  a day during a live issue, not in real time.
- **Historical prices/listing gains are provider-reported**, not recomputed from
  exchange bhavcopy. Verify large figures against NSE/BSE.
- **NSE and BSE do not offer stable public JSON APIs** for unattended scraping.
  The app links users to official pages and uses an official-data mirror instead.
  It does not bypass exchange anti-bot protections.

## Licensing and operational limits

- **The scraped sources' terms should be reviewed** for your distribution model.
  The app attributes each source and links out. Public pages can change their
  markup or rate-limit without notice; the scrapers degrade to cached data or
  "unavailable" rather than inventing values.
- **IPOS.MARKETS terms** should be reviewed for your distribution model. The app
  attributes the source and links out.
- **Render free tier sleeps** after inactivity. The first request after sleep can
  take 30-60 seconds. In-process timers stop while asleep, so the app also runs a
  catch-up full sync on startup when the last good run is older than 12 hours.
  For a strict wall-clock schedule use an external cron (or a paid instance).
- **MongoDB Atlas M0** has a 512 MB cap, shared CPU and connection limits. Prune
  refresh logs and cache entries if you keep them for a long time.
- Broker tariffs change. Each tariff carries a verified date and an official
  source URL; re-verify in the admin panel. They are estimates, not a broker
  contract note.

## Product scope

- **Accounts use a 4-digit code.** The code is both the account identifier and
  the password, stored only as a server-side HMAC lookup hash. It is very short,
  so login is aggressively rate limited; it is a convenience profile sync, not
  banking-grade security. Guests still keep device-local data.
- **No order placement or broker login.** The app does not connect to broker
  APIs, and it never asks for trading credentials.
- **Tax reserve is an estimate.** The default 20.8% models STCG (20%) plus 4%
  cess on listed equity held under 12 months. Holding period, income slab,
  losses and other income can change the real liability. STT is not deductible.
- **Calculator charges are per published delivery tariffs.** Intraday, BTST,
  margin, DP-per-scrip variations and broker-specific promotions are out of
  scope.
- **No multi-currency or non-Indian markets.**
- **Admin is single-user.** There is no role management, audit trail export or
  password reset flow beyond rotating the env hash.

## Android

- The wrapper is a **WebView shell**, not a bundled copy of the site. It needs
  network access and a reachable HTTPS deployment.
- The APK is debug-signed until you provide a keystore. Debug builds are for
  testing, not Play Store distribution.
- No device or emulator was attached during this build, so on-device behaviour
  still needs a manual smoke test.
- Play Store distribution of a pure WebView wrapper can require additional
  policy review; a Trusted Web Activity or native shell may be preferable for a
  store listing.

## Future improvements

1. Add official NSE/BSE corporate-announcement ingestion for lot sizes and
   issue sizes, with provenance.
2. Replace the in-process scheduler with a durable queue (Render Cron Job,
   GitHub Actions or a small worker) and idempotent refresh jobs.
3. Add an admin audit trail with actor, before/after values and rollback.
4. Add CSV/Excel export alongside JSON.
5. Add push notifications for open/close reminders.
6. Add a native TWA build with Digital Asset Links for Play Store distribution.
7. Add visual regression and accessibility (axe) tests.
8. Add per-broker charge versioning with effective dates and historical tariffs.
9. Add a second GMP feed or official source if the three public sites are
   restructured.
