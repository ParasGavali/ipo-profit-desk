'use strict';

const express = require('express');
const { z } = require('zod');
const { rateLimit } = require('express-rate-limit');

const env = require('../config/env');
const ipos = require('../services/ipo-service');
const brokers = require('../services/broker-service');
const accounts = require('../services/account-service');
const cache = require('../services/cache');
const db = require('../db/connect');
const { asyncHandler } = require('../middleware/errors');
const { adminConfigured, signUserToken, requireUser } = require('../middleware/auth');
const logger = require('../lib/logger');
const calc = require('../../public/js/calc-engine');

const router = express.Router();

const calcLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 120,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many calculations. Please slow down.' }
});

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  message: { error: 'Too many sign-in attempts. Try again later.' }
});

const syncLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 60,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many sync requests. Please slow down.' }
});

// The per-IPO refresh hits five upstream sources, so it is capped separately.
const ipoRefreshLimiter = rateLimit({
  windowMs: 5 * 60 * 1000,
  limit: 12,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many manual refreshes. Please wait a few minutes.' }
});

router.get('/health', asyncHandler(async (req, res) => {
  const database = db.state();
  const ping = await db.ping();
  res.status(ping.ok ? 200 : 503).json({
    ok: ping.ok,
    service: 'ipo-profit-desk',
    version: require('../../package.json').version,
    time: new Date().toISOString(),
    database: { ...database, ping },
    accountsConfigured: accounts.configured()
  });
}));

router.get('/config/public', (req, res) => {
  res.json({
    appName: 'IPO Profit Desk',
    tagline: 'Plan the listing. Know the true profit.',
    accountsConfigured: accounts.configured(),
    adminConfigured: adminConfigured(),
    homeListedDays: env.homeListedDays,
    syncIntervalHours: env.syncIntervalHours,
    baseUrl: env.publicBaseUrl || '',
    attribution: {
      marketData: {
        label: 'IPO data via IPOS.MARKETS',
        note: 'Official NSE/BSE data re-published by IPOS.MARKETS. Verify on the exchange before investing.',
        url: 'https://ipos.markets/'
      },
      gmp: {
        label: 'GMP from IPO Watch, InvestorGain and IPO360',
        note: 'GMP is unofficial, unregulated and merged from three public sources. It is not a guarantee of listing price.',
        url: 'https://ipowatch.in/ipo-grey-market-premium-latest-ipo-gmp/'
      },
      listing: {
        label: 'Listing prices from IPO Watch and IPO360',
        note: 'Listing prices and gains are public post-listing figures. Always confirm on the exchange.',
        url: 'https://www.ipo360.in/past-ipo'
      },
      calculations: 'Charge estimates are based on published broker tariff pages and may differ from your contract note.'
    },
    disclaimers: [
      'This tool is for education and planning, not investment advice.',
      'GMP is unofficial and speculative. It can change or disappear without notice.',
      'The tax reserve is an estimate, not a final tax liability.',
      'Always verify issue details on NSE, BSE and SEBI before applying.'
    ]
  });
});

/* -------------------------------- accounts ------------------------------- */

const loginSchema = z.object({
  code: z.string().regex(/^\d{4}$/, 'Enter a 4-digit account code.'),
  data: z.object({
    watchlist: z.array(z.string()).max(200).optional(),
    scenarios: z.array(z.any()).max(50).optional(),
    prefs: z.record(z.any()).optional()
  }).optional()
});

router.post('/auth/login', loginLimiter, asyncHandler(async (req, res) => {
  const parsed = loginSchema.safeParse(req.body || {});
  if (!parsed.success) return res.status(400).json({ error: 'Enter a 4-digit account code.', details: parsed.error.issues });
  const { code, data } = parsed.data;
  try {
    const { account, created } = await accounts.login(code, data || {});
    logger.info('Account sign-in', { accountId: String(account._id), created });
    res.json({
      token: signUserToken(account._id),
      created,
      account: account.toPublic()
    });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    throw err;
  }
}));

router.get('/auth/me', requireUser, asyncHandler(async (req, res) => {
  const account = await accounts.getById(req.accountId);
  if (!account) return res.status(401).json({ error: 'Account not found. Sign in again.' });
  res.json({ account: account.toPublic() });
}));

router.put('/account', syncLimiter, requireUser, asyncHandler(async (req, res) => {
  const account = await accounts.update(req.accountId, req.body || {});
  if (!account) return res.status(401).json({ error: 'Account not found. Sign in again.' });
  res.json({ account: account.toPublic() });
}));

router.get('/home', asyncHandler(async (req, res) => {
  res.json(await ipos.home());
}));

router.get('/gmp', asyncHandler(async (req, res) => {
  res.json(await ipos.gmpList());
}));

router.get('/ipos', asyncHandler(async (req, res) => {
  const watchlist = req.query.watchlist
    ? String(req.query.watchlist).split(',').map((s) => s.trim().toLowerCase()).filter(Boolean)
    : undefined;
  res.json(await ipos.list({
    stage: req.query.stage,
    q: req.query.q,
    board: req.query.board,
    year: req.query.year,
    limit: req.query.limit,
    offset: req.query.offset,
    watchlist
  }));
}));

router.get('/ipos/:slug', asyncHandler(async (req, res) => {
  res.json(await ipos.getBySlug(req.params.slug, { refresh: req.query.refresh === '1' }));
}));

router.get('/ipos/:slug/subscription', asyncHandler(async (req, res) => {
  res.json(await ipos.subscriptionFor(req.params.slug, { refresh: req.query.refresh === '1' }));
}));

router.get('/ipos/:slug/gmp-history', asyncHandler(async (req, res) => {
  const row = await ipos.getBySlug(req.params.slug, { refresh: false });
  res.json({ slug: row.slug, gmp: row.gmp, history: row.gmpHistory });
}));

// Force a live refresh of one IPO: GMP, subscription, listing price and gain.
// Used by the detail page's refresh button instead of waiting for the 12-hour sync.
router.post('/ipos/:slug/refresh', ipoRefreshLimiter, asyncHandler(async (req, res) => {
  res.json(await ipos.refreshOne(req.params.slug));
}));

router.get('/calendar', asyncHandler(async (req, res) => {
  res.json(await ipos.calendar(String(req.query.month || '')));
}));

router.get('/brokers', asyncHandler(async (req, res) => {
  const rows = await brokers.list();
  res.json({
    brokers: rows,
    note: 'Rates are decimal fractions. Source URL and verification date are shown for every broker.',
    lastUpdated: rows.reduce((max, b) => (b.updatedAt && b.updatedAt > max ? b.updatedAt : max), '')
  });
}));

router.get('/brokers/:id', asyncHandler(async (req, res) => {
  const row = await brokers.get(req.params.id);
  if (!row) return res.status(404).json({ error: 'Broker not found' });
  res.json(row);
}));

const calcSchema = z.object({
  issuePrice: z.coerce.number().positive(),
  inputMode: z.enum(['lots', 'quantity']).default('lots'),
  lots: z.coerce.number().optional(),
  quantity: z.coerce.number().optional(),
  lotSize: z.coerce.number().int().positive().default(1),
  mode: z.enum(['gain', 'gmp', 'target']).default('gain'),
  gainPercent: z.coerce.number().optional(),
  gmpPerShare: z.coerce.number().optional(),
  targetPrice: z.coerce.number().optional(),
  taxReservePercent: z.coerce.number().min(0).max(60).default(20.8),
  exchange: z.enum(['NSE', 'BSE']).default('NSE'),
  entryType: z.enum(['ipo_allotment', 'market_buy']).default('ipo_allotment'),
  brokerId: z.string().min(1)
});

router.post('/calc/calculate', calcLimiter, asyncHandler(async (req, res) => {
  const parsed = calcSchema.safeParse(req.body || {});
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid calculation input', details: parsed.error.issues });
  }
  const broker = await brokers.get(parsed.data.brokerId);
  if (!broker) return res.status(404).json({ error: 'Broker not found' });
  const result = calc.calculate(parsed.data, broker);
  res.status(result.ok ? 200 : 400).json({ ...result, broker: { id: broker.id, name: broker.name, sourceUrl: broker.sourceUrl, verifiedAt: broker.verifiedAt } });
}));

router.post('/calc/compare', calcLimiter, asyncHandler(async (req, res) => {
  const parsed = calcSchema.safeParse(req.body || {});
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid calculation input', details: parsed.error.issues });
  }
  const broker = await brokers.get(parsed.data.brokerId);
  if (!broker) return res.status(404).json({ error: 'Broker not found' });
  const points = Array.isArray(req.body.points)
    ? req.body.points.map(Number).filter((n) => Number.isFinite(n) && n >= -99 && n <= 1000).slice(0, 8)
    : [5, 10, 15, 20];
  res.json(calc.compare(parsed.data, broker, {
    points,
    customGain: req.body.customGain != null ? Number(req.body.customGain) : null,
    gmpPerShare: req.body.gmpPerShare != null ? Number(req.body.gmpPerShare) : null
  }));
}));

router.get('/meta/sources', asyncHandler(async (req, res) => {
  res.json({
    providers: [
      {
        id: 'ipos.markets',
        name: 'IPOS.MARKETS',
        role: 'IPO calendar, issue details, NSE/BSE subscription snapshots, SEBI document links',
        url: 'https://ipos.markets/',
        auth: 'No key required',
        official: false,
        note: 'Republishes official NSE/BSE/SEBI data. Verify directly on the exchanges.'
      },
      {
        id: 'ipowatch',
        name: 'IPO Watch',
        role: 'GMP, issue details, lot size, recent listing prices and performance history',
        url: 'https://ipowatch.in/ipo-grey-market-premium-latest-ipo-gmp/',
        auth: 'No key required',
        official: false,
        note: 'Public page scrape. GMP is unofficial and speculative.'
      },
      {
        id: 'investorgain',
        name: 'InvestorGain',
        role: 'GMP live table with lot size, issue size and update time',
        url: 'https://www.investorgain.com/report/ipo-gmp-live/331/',
        auth: 'No key required',
        official: false,
        note: 'Public page scrape. GMP is unofficial and speculative.'
      },
      {
        id: 'ipo360',
        name: 'IPO360',
        role: 'GMP live table and recent listing prices/gains',
        url: 'https://www.ipo360.in/gmp',
        auth: 'No key required',
        official: false,
        note: 'Public page scrape. GMP is unofficial and speculative.'
      },
      {
        id: 'nse',
        name: 'NSE',
        role: 'Official issue calendar and subscription verification',
        url: 'https://www.nseindia.com/market-data/all-upcoming-issues-ipo',
        auth: 'Public pages',
        official: true
      },
      {
        id: 'bse',
        name: 'BSE',
        role: 'Official issue calendar and subscription verification',
        url: 'https://www.bseindia.com/markets/PublicIssues/IPOIissues.aspx',
        auth: 'Public pages',
        official: true
      },
      {
        id: 'sebi',
        name: 'SEBI',
        role: 'DRHP / RHP / prospectus documents',
        url: 'https://www.sebi.gov.in/filings/public-issues.html',
        auth: 'Public pages',
        official: true
      }
    ],
    cache: await cache.list()
  });
}));

module.exports = router;
