'use strict';

const express = require('express');
const { rateLimit } = require('express-rate-limit');
const { z } = require('zod');
const mongoose = require('mongoose');

const db = require('../db/connect');
const Ipo = require('../models/Ipo');
const Broker = require('../models/Broker');
const GmpSnapshot = require('../models/GmpSnapshot');
const ProviderCache = require('../models/ProviderCache');
const RefreshLog = require('../models/RefreshLog');
const Setting = require('../models/Setting');
const ipos = require('../services/ipo-service');
const brokerService = require('../services/broker-service');
const cache = require('../services/cache');
const scrapers = require('../services/scraper-service');
const { signToken, verifyCredentials, requireAdmin, adminConfigured } = require('../middleware/auth');
const { asyncHandler } = require('../middleware/errors');
const logger = require('../lib/logger');

const router = express.Router();

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 8,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  message: { error: 'Too many sign-in attempts. Try again later.' }
});

router.get('/status', (req, res) => {
  res.json({ configured: adminConfigured() });
});

router.post('/login', loginLimiter, asyncHandler(async (req, res) => {
  const { username, password } = req.body || {};
  if (!username || !password) return res.status(400).json({ error: 'Username and password are required.' });
  const ok = await verifyCredentials(username, password);
  if (!ok) {
    logger.warn('Failed admin login', { username: String(username).slice(0, 40) });
    return res.status(401).json({ error: 'Invalid credentials.' });
  }
  const token = signToken(String(username));
  res.json({ token, user: { username: String(username), role: 'admin' } });
}));

router.use(requireAdmin);

router.get('/me', (req, res) => {
  res.json({ user: req.admin });
});

/* ------------------------------- refresh -------------------------------- */

const refreshSchema = z.object({
  kind: z.enum(['calendar', 'gmp', 'all']).default('all'),
  includeHistory: z.coerce.boolean().default(false)
});

router.post('/refresh', asyncHandler(async (req, res) => {
  const parsed = refreshSchema.safeParse(req.body || {});
  if (!parsed.success) return res.status(400).json({ error: 'Invalid refresh request', details: parsed.error.issues });
  const { kind, includeHistory } = parsed.data;

  const log = await RefreshLog.create({ kind, trigger: 'admin:' + req.admin.username, status: 'running' });
  const errors = [];
  const stats = {};

  try {
    if (kind === 'all') {
      const r = await ipos.syncAll({ trigger: 'admin', includeHistory });
      stats.calendar = r.stats.calendar;
      stats.gmp = r.stats.gmp;
      errors.push(...r.errors);
    } else {
      if (kind === 'calendar') {
        const r = await ipos.refreshCalendar({ trigger: 'admin', includeHistory });
        stats.calendar = r.stats;
        errors.push(...r.errors);
      }
      if (kind === 'gmp') {
        const r = await ipos.refreshGmp({ trigger: 'admin' });
        stats.gmp = r.stats;
        errors.push(...r.errors);
      }
    }
    log.status = errors.length ? 'partial' : 'success';
    log.stats = stats;
    log.errors = errors;
    log.finishedAt = new Date();
    log.durationMs = log.finishedAt - log.startedAt;
    await log.save();
    // Surface the persisted 12-hour sync state so the admin UI can show the
    // next scheduled run without a second request.
    const sync = await ipos.syncStatus();
    res.json({ ok: true, status: log.status, stats, errors, sync, refreshLogId: log._id });
  } catch (err) {
    log.status = 'error';
    log.errors = [err.message];
    log.finishedAt = new Date();
    log.durationMs = log.finishedAt - log.startedAt;
    await log.save();
    logger.error('Admin refresh failed', { error: err.message });
    res.status(502).json({ error: 'Refresh failed: ' + err.message, refreshLogId: log._id });
  }
}));

router.get('/refresh-logs', asyncHandler(async (req, res) => {
  const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 20, 1), 100);
  const rows = await RefreshLog.find({}).sort({ startedAt: -1 }).limit(limit).lean();
  res.json({ logs: rows });
}));

/* ------------------------------- providers ------------------------------ */

router.get('/providers', asyncHandler(async (req, res) => {
  const cacheRows = await cache.list();
  const lastCalendar = await Setting.findOne({ key: 'calendar:lastRefresh' }).lean();
  const lastGmp = await Setting.findOne({ key: 'gmp:lastRefresh' }).lean();
  const scraperStatus = await scrapers.sourceStatus();
  const sync = await ipos.syncStatus();
  res.json({
    sync,
    providers: [
      {
        id: 'ipos.markets',
        name: 'IPOS.MARKETS',
        configured: true,
        role: 'IPO calendar, details, subscription',
        baseUrl: 'https://ipos.markets',
        cache: cacheRows.filter((c) => c.provider === 'ipos.markets').slice(0, 10),
        lastRefresh: lastCalendar?.value || null
      },
      ...scraperStatus.map((s) => ({
        id: s.id,
        name: s.name,
        configured: true,
        role: 'Public page scraper (no API key)',
        baseUrl: s.url,
        cache: cacheRows.filter((c) => c.provider === s.id),
        lastRefresh: lastGmp?.value || null,
        notes: 'Scraped from a public page. A missing value stays unavailable and a cache hit is clearly labelled.'
      })),
      {
        id: 'nse',
        name: 'NSE',
        configured: true,
        role: 'Official verification links',
        baseUrl: 'https://www.nseindia.com',
        notes: 'NSE blocks unattended scraping in many cases. The app links users to official pages instead of bypassing protections.'
      },
      {
        id: 'bse',
        name: 'BSE',
        configured: true,
        role: 'Official verification links',
        baseUrl: 'https://www.bseindia.com',
        notes: 'BSE pages are linked directly for verification.'
      },
      {
        id: 'sebi',
        name: 'SEBI',
        configured: true,
        role: 'Offer documents',
        baseUrl: 'https://www.sebi.gov.in',
        notes: 'Document links come from the upstream public dataset.'
      }
    ]
  });
}));

/* --------------------------- IPO corrections ---------------------------- */

const correctionSchema = z.object({
  name: z.string().min(2).max(200).optional(),
  symbol: z.string().max(30).optional(),
  isin: z.string().max(20).optional(),
  sector: z.string().max(120).optional(),
  issuePrice: z.coerce.number().positive().nullable().optional(),
  lotSize: z.coerce.number().int().positive().max(1000000).nullable().optional(),
  listingPrice: z.coerce.number().positive().nullable().optional(),
  listingGain: z.coerce.number().nullable().optional(),
  listingGainPercent: z.coerce.number().nullable().optional(),
  priceBandMin: z.coerce.number().positive().nullable().optional(),
  priceBandMax: z.coerce.number().positive().nullable().optional(),
  openDate: z.string().max(20).optional(),
  closeDate: z.string().max(20).optional(),
  listingDate: z.string().max(20).optional(),
  allotmentDate: z.string().max(20).optional(),
  board: z.enum(['mainboard', 'sme', 'debt', 'other']).optional(),
  stage: z.enum(['upcoming', 'open', 'closed', 'listed', 'unknown']).optional(),
  note: z.string().max(500).optional()
});

router.put('/ipos/:slug', asyncHandler(async (req, res) => {
  const parsed = correctionSchema.safeParse(req.body || {});
  if (!parsed.success) return res.status(400).json({ error: 'Invalid correction', details: parsed.error.issues });
  const { note, ...fields } = parsed.data;

  const row = await Ipo.findOne({ slug: req.params.slug });
  if (!row) return res.status(404).json({ error: 'IPO not found' });

  for (const [k, v] of Object.entries(fields)) {
    if (v !== undefined) row[k] = v;
  }
  row.dataSource = 'admin-correction';
  row.verification = {
    status: 'manually-corrected',
    checkedAt: new Date(),
    notes: (note ? note + ' ' : '') + 'Corrected by admin "' + req.admin.username + '" at ' + new Date().toISOString() + '. Verify against NSE/BSE/SEBI.'
  };
  await row.save();
  logger.info('IPO manually corrected', { slug: row.slug, admin: req.admin.username });
  res.json({ ok: true, ipo: await ipos.getBySlug(row.slug, { refresh: false }) });
}));

router.delete('/ipos/:slug', asyncHandler(async (req, res) => {
  const row = await Ipo.findOneAndDelete({ slug: req.params.slug });
  if (!row) return res.status(404).json({ error: 'IPO not found' });
  logger.warn('IPO record deleted', { slug: req.params.slug, admin: req.admin.username });
  res.json({ ok: true, deleted: req.params.slug });
}));

/* ------------------------------- brokers -------------------------------- */

router.get('/brokers', asyncHandler(async (req, res) => {
  res.json({ brokers: await brokerService.list({ includeInactive: true }) });
}));

const brokerPatch = z.object({
  name: z.string().min(2).max(80).optional(),
  sourceUrl: z.string().url().max(300).optional(),
  verifiedAt: z.string().max(20).optional(),
  notes: z.array(z.string().max(400)).max(12).optional(),
  delivery: z.record(z.any()).optional(),
  active: z.boolean().optional()
});

router.put('/brokers/:id', asyncHandler(async (req, res) => {
  const parsed = brokerPatch.safeParse(req.body || {});
  if (!parsed.success) return res.status(400).json({ error: 'Invalid broker update', details: parsed.error.issues });
  const row = await brokerService.update(req.params.id, parsed.data, req.admin.username);
  logger.info('Broker updated', { id: row.id, admin: req.admin.username });
  res.json({ ok: true, broker: row });
}));

router.post('/brokers/:id/reset', asyncHandler(async (req, res) => {
  const row = await brokerService.reset(req.params.id, req.admin.username);
  logger.info('Broker reset to verified default', { id: row.id, admin: req.admin.username });
  res.json({ ok: true, broker: row });
}));

/* -------------------------------- cache --------------------------------- */

router.get('/cache', asyncHandler(async (req, res) => {
  res.json({ entries: await cache.list() });
}));

router.delete('/cache', asyncHandler(async (req, res) => {
  const prefix = req.query.prefix ? String(req.query.prefix) : '';
  const deleted = await cache.clear(prefix || undefined);
  logger.info('Cache cleared', { prefix: prefix || '*', deleted, admin: req.admin.username });
  res.json({ ok: true, deleted, prefix: prefix || '*' });
}));

/* ------------------------------ DB health ------------------------------- */

router.get('/db-health', asyncHandler(async (req, res) => {
  const ping = await db.ping();
  let stats = null;
  if (ping.ok) {
    const raw = await mongoose.connection.db.stats();
    stats = {
      collections: raw.collections,
      objects: raw.objects,
      dataSize: raw.dataSize,
      storageSize: raw.storageSize,
      indexes: raw.indexes
    };
  }
  res.json({
    state: db.state(),
    ping,
    stats,
    counts: {
      ipos: await Ipo.countDocuments({}),
      brokers: await Broker.countDocuments({}),
      gmpSnapshots: await GmpSnapshot.countDocuments({}),
      cacheEntries: await ProviderCache.countDocuments({}),
      refreshLogs: await RefreshLog.countDocuments({})
    }
  });
}));

/* -------------------------------- export -------------------------------- */

router.get('/export', asyncHandler(async (req, res) => {
  const collection = String(req.query.collection || 'ipos');
  const map = {
    ipos: () => Ipo.find({}).lean(),
    brokers: () => Broker.find({}).lean(),
    gmp: () => GmpSnapshot.find({}).sort({ slug: 1, observedAt: 1 }).lean(),
    refreshLogs: () => RefreshLog.find({}).sort({ startedAt: -1 }).lean()
  };
  if (!map[collection]) return res.status(400).json({ error: 'Unknown collection. Use ipos, brokers, gmp or refreshLogs.' });
  const data = await map[collection]();
  const stamp = new Date().toISOString().slice(0, 10);
  res.set('Content-Disposition', `attachment; filename="ipo-profit-desk-${collection}-${stamp}.json"`);
  res.set('Content-Type', 'application/json; charset=utf-8');
  res.send(JSON.stringify({ exportedAt: new Date().toISOString(), collection, count: data.length, data }, null, 2));
}));

module.exports = router;
