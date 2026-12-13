'use strict';

const Ipo = require('../models/Ipo');
const GmpSnapshot = require('../models/GmpSnapshot');
const Setting = require('../models/Setting');
const cache = require('./cache');
const iposMarkets = require('../providers/ipos-markets');
const scrapers = require('./scraper-service');
const env = require('../config/env');
const logger = require('../lib/logger');

const LAST_REFRESH_KEY = 'calendar:lastRefresh';
const LAST_GMP_KEY = 'gmp:lastRefresh';
const LAST_SYNC_KEY = 'sync:lastRun';

/* ------------------------------- helpers -------------------------------- */

function num(v) {
  if (v === undefined || v === null || v === '') return null;
  const n = typeof v === 'number' ? v : parseFloat(String(v).replace(/[,₹%\s]/g, ''));
  return Number.isFinite(n) ? n : null;
}

/** Today's date in IST as YYYY-MM-DD (the exchange's business calendar). */
function istToday() {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

/** Shift a YYYY-MM-DD date by a number of days. */
function shiftDate(isoDate, days) {
  const d = new Date(isoDate + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/**
 * Query fragment that limits recent listings to the homepage window.
 * Rows with a real listing date are filtered on it; rows that only carry a
 * close date fall back to that, so nothing recent silently disappears.
 */
function recentListedFilter() {
  const cutoff = shiftDate(istToday(), -env.homeListedDays);
  return {
    cutoff,
    query: {
      $or: [
        { listingDate: { $gte: cutoff } },
        {
          $and: [
            { $or: [{ listingDate: '' }, { listingDate: null }, { listingDate: { $exists: false } }] },
            { closeDate: { $gte: cutoff } }
          ]
        }
      ]
    }
  };
}

/**
 * Reconcile a provider's stage label with its own dates.
 *
 * Upstream calendars occasionally keep an issue grouped as "open" long after
 * its bidding window. Showing it as live would be misleading, so when the
 * close date has unambiguously passed we treat it as closed and record a
 * visible data-quality warning instead of silently rewriting history.
 */
function reconcileStage(stage, openDate, closeDate) {
  const today = istToday();
  const warnings = [];
  const iso = /^\d{4}-\d{2}-\d{2}$/;
  const hasClose = iso.test(closeDate || '');
  const hasOpen = iso.test(openDate || '');

  if (stage === 'open' && hasClose && closeDate < today) {
    warnings.push(
      `Upstream calendar still groups this issue as open, but its bidding window closed on ${closeDate}. Shown as closed.`
    );
    return { stage: 'closed', warnings };
  }
  if (stage === 'upcoming' && hasOpen && hasClose && closeDate < today) {
    warnings.push(
      `Upstream calendar still groups this issue as upcoming, but its bidding window ended on ${closeDate}. Shown as closed.`
    );
    return { stage: 'closed', warnings };
  }
  if (stage === 'closed' && hasClose && closeDate >= today) {
    warnings.push(
      `Upstream calendar groups this issue as closed, but its stated close date (${closeDate}) has not passed yet. Verify with the exchange.`
    );
  }
  if (stage === 'upcoming' && hasOpen && openDate < today && (!hasClose || closeDate >= today)) {
    warnings.push(
      `Upstream calendar still groups this issue as upcoming, but its scheduled open date (${openDate}) has passed. Verify with the exchange.`
    );
  }
  return { stage, warnings };
}

function stageOf(raw, listingDate) {
  const s = String(raw || '').toLowerCase();
  if (['open', 'live', 'bidding'].includes(s)) return 'open';
  if (['upcoming', 'forthcoming', 'announced'].includes(s)) return 'upcoming';
  if (['closed', 'close'].includes(s)) return 'closed';
  if (['post_listing', 'listed', 'listing', 'traded'].includes(s)) return 'listed';
  if (listingDate) return 'listed';
  return 'unknown';
}

function parseBand(band, price) {
  if (price) return { min: null, max: null, price };
  if (!band) return { min: null, max: null, price: null };
  const cleaned = String(band).replace(/[₹,\s]/g, '');
  const parts = cleaned.split(/[-–—]/).map(num).filter((n) => n !== null);
  if (!parts.length) return { min: null, max: null, price: null };
  return {
    min: parts.length > 1 ? Math.min(...parts) : null,
    max: parts.length > 1 ? Math.max(...parts) : parts[0],
    price: null
  };
}

function normalizeOverviewItem(item, groupStage) {
  const rawStage = stageOf(item.stage, item.listing);
  // The upstream overview groups issues explicitly (open / upcoming / closed /
  // recent) while individual rows may use stage names we do not recognise
  // (for example "rhp_filed"). Fall back to the group rather than "unknown".
  const baseStage = rawStage === 'unknown' && groupStage ? groupStage : rawStage;
  const reconciled = reconcileStage(baseStage, item.open || '', item.close || '');
  const stage = reconciled.stage;
  const band = parseBand(item.band, item.price);
  return {
    slug: String(item.slug || '').toLowerCase(),
    name: String(item.name || '').trim(),
    board: item.board || 'mainboard',
    offerType: item.offer_type || 'ipo',
    stage,
    status: item.status || '',
    symbol: item.symbol || '',
    sector: item.sector || '',
    openDate: item.open || '',
    closeDate: item.close || '',
    listingDate: item.listing || '',
    priceBand: item.band || '',
    priceBandMin: band.min,
    priceBandMax: band.max,
    issuePrice: item.price != null ? num(item.price) : band.price,
    issueSizeCr: num(item.size),
    subscription: {
      overall: num(item.sub),
      retail: null,
      nii: null,
      qib: null,
      employee: null,
      asOf: '',
      final: false,
      source: 'IPOS.MARKETS'
    },
    listingGainPercent: num(item.gain),
    cmp: num(item.cmp),
    cmpGainPercent: num(item.cmp_gain),
    dataSource: 'ipos.markets',
    sourceUpdatedAt: '',
    dataWarnings: reconciled.warnings,
    sources: [{ name: 'IPOS.MARKETS', url: 'https://ipos.markets/ipo/' + item.slug, official: false }]
  };
}

/**
 * Build a non-destructive $set payload from a provider row.
 * Empty values never erase data we already hold (for example a manually
 * corrected lot size, or a richer subscription snapshot loaded from details).
 * Subscription is flattened so a null category cannot wipe a known category.
 */
function mergeableFields(it) {
  const out = {};
  for (const [k, v] of Object.entries(it)) {
    if (v === undefined || v === null || v === '') continue;
    if (k === 'subscription') {
      if (v && v.overall != null) out['subscription.overall'] = v.overall;
      continue;
    }
    out[k] = v;
  }
  return out;
}

function sectionOfCategory(categories, patterns) {
  if (!categories) return null;
  for (const [name, value] of Object.entries(categories)) {
    const lower = name.toLowerCase();
    if (patterns.some((p) => lower.includes(p))) return num(value && value.times);
  }
  return null;
}

function buildOfficialLinks(ipo) {
  const links = {
    nseQuote: ipo.symbol
      ? 'https://www.nseindia.com/get-quotes/equity?symbol=' + encodeURIComponent(ipo.symbol)
      : '',
    nseIssues: 'https://www.nseindia.com/market-data/all-upcoming-issues-ipo',
    bseIssues: 'https://www.bseindia.com/markets/PublicIssues/IPOIissues.aspx',
    sebi: (ipo.documents && ipo.documents.sebi) || '',
    iposMarkets: 'https://ipos.markets/ipo/' + ipo.slug
  };
  return links;
}

function verificationFor(ipo) {
  const official = (ipo.sources || []).filter((s) => s.official && s.url).length;
  const hasSebi = Boolean(ipo.documents && (ipo.documents.sebi || ipo.documents.rhp));
  const hasExchange = Boolean(ipo.symbol || ipo.bseScrip || ipo.isin);
  if (hasSebi && hasExchange) {
    return {
      status: 'cross-checked',
      checkedAt: new Date(),
      notes: 'Offer document and exchange identifiers are present. Verify the latest figures on NSE/BSE/SEBI before investing.'
    };
  }
  if (official > 0 || hasExchange) {
    return {
      status: 'source-linked',
      checkedAt: new Date(),
      notes: 'Linked to at least one official source. Not all identifiers were available for a full cross-check.'
    };
  }
  return {
    status: 'unverified',
    checkedAt: new Date(),
    notes: 'Could not link this record to an official exchange or SEBI document. Treat figures as unverified.'
  };
}

/* ------------------------------- refresh -------------------------------- */

async function upsertItems(items, dataSource, { insertOnly = false } = {}) {
  if (!items.length) return { upserted: 0, modified: 0 };
  // Admin corrections are authoritative: never let a provider refresh undo one.
  const corrected = await Ipo.find({ dataSource: 'admin-correction' }).distinct('slug');
  const locked = new Set(corrected);
  const ops = items
    .filter((it) => it && it.slug && it.name && !(locked.has(it.slug)))
    .map((it) => {
      const payload = mergeableFields({ ...it, dataSource });
      return {
        updateOne: {
          filter: { slug: it.slug },
          // Historical backfills are insert-only: they must never overwrite the
          // live calendar stage, dates or subscription of an issue already known.
          update: insertOnly ? { $setOnInsert: payload } : { $set: payload },
          upsert: true
        }
      };
    });
  if (!ops.length) return { upserted: 0, modified: 0 };
  let upserted = 0;
  let modified = 0;
  for (let i = 0; i < ops.length; i += 400) {
    const res = await Ipo.bulkWrite(ops.slice(i, i + 400), { ordered: false });
    upserted += res.upsertedCount || 0;
    modified += res.modifiedCount || 0;
  }
  return { upserted, modified };
}

async function refreshCalendar({ trigger = 'manual', includeHistory = false } = {}) {
  const started = Date.now();
  const result = { trigger, stats: {}, errors: [], partial: false };

  const overviewRes = await cache.through(
    'iposmarkets:overview',
    'ipos.markets',
    env.cache.overview,
    () => iposMarkets.getOverview(),
    { staleMultiplier: env.cache.staleMultiplier }
  );
  const overview = overviewRes.payload;
  if (!overview || typeof overview !== 'object') throw new Error('Overview payload was not an object');

  const groups = [
    ['open', overview.open],
    ['upcoming', overview.upcoming],
    ['closed', overview.closed],
    ['recent', overview.recent]
  ];
  let items = [];
  for (const [label, list] of groups) {
    if (!Array.isArray(list)) continue;
    const groupStage = label === 'recent' ? 'listed' : label;
    items = items.concat(list.map((x) => normalizeOverviewItem(x, groupStage)));
  }
  // Deduplicate by slug, open items win over recent duplicates.
  const map = new Map();
  for (const item of items) {
    if (!map.has(item.slug)) map.set(item.slug, item);
  }
  items = [...map.values()].filter((x) => x.slug && x.name);

  const stats = await upsertItems(items, 'ipos.markets');
  result.stats.calendar = { total: items.length, ...stats, stale: overviewRes.stale };

  if (includeHistory) {
    try {
      const cardsRes = await cache.through(
        'iposmarkets:cards',
        'ipos.markets',
        env.cache.overview,
        () => iposMarkets.getCardsIndex(),
        { staleMultiplier: env.cache.staleMultiplier }
      );
      const cards = (cardsRes.payload && cardsRes.payload.issues) || [];
      const rows = cards.map((c) => {
        const band = parseBand(c.band, null);
        return {
          slug: String(c.slug || '').toLowerCase(),
          name: String(c.name || '').trim(),
          board: c.board || 'mainboard',
          offerType: c.offer_type || 'ipo',
          stage: 'listed',
          symbol: c.symbol || '',
          openDate: c.open || '',
          closeDate: c.close || '',
          listingDate: c.listing || '',
          priceBand: c.band || '',
          priceBandMin: band.min,
          priceBandMax: band.max,
          issuePrice: c.price != null ? num(c.price) : null,
          listingGainPercent: num(c.gain),
          dataSource: 'ipos.markets'
        };
      });
      const hist = await upsertItems(rows, 'ipos.markets', { insertOnly: true });
      result.stats.history = { total: rows.length, ...hist, stale: cardsRes.stale };
    } catch (err) {
      result.errors.push('history: ' + err.message);
      result.partial = true;
    }
  }

  await cache.write('iposmarkets:calendar', 'ipos.markets', overview, env.cache.overview);

  result.lastRefresh = await saveRefresh('calendar', result, started);
  logger.info('Calendar refresh finished', result.stats);
  return result;
}

async function saveRefresh(kind, result, started) {
  const meta = {
    at: new Date().toISOString(),
    trigger: result.trigger,
    durationMs: Date.now() - started,
    stats: result.stats,
    errors: result.errors,
    status: result.errors.length ? 'partial' : 'success'
  };
  const key = kind === 'gmp' ? LAST_GMP_KEY : LAST_REFRESH_KEY;
  await Setting.findOneAndUpdate(
    { key },
    { $set: { value: meta, updatedBy: 'system' } },
    { upsert: true }
  );
  return meta;
}

async function refreshGmp({ trigger = 'manual' } = {}) {
  const started = Date.now();
  const result = { trigger, stats: {}, errors: [], partial: false };

  try {
    const stats = await scrapers.refresh({ trigger });
    result.stats = stats;
    for (const source of stats.sources || []) {
      if (!source.ok) result.errors.push(source.name + ': ' + (source.error || 'source unavailable'));
      else if (source.stale) result.errors.push(source.name + ': served a cached copy');
    }
    if (result.errors.length) result.partial = true;
  } catch (err) {
    result.errors.push('scrapers: ' + err.message);
    result.partial = true;
  }

  result.lastRefresh = await saveRefresh('gmp', result, started);
  logger.info('GMP refresh finished', result.stats);
  return result;
}

/**
 * One full sync: calendar + issue details + GMP + recent listings.
 * Each half is isolated so a failure in one does not cancel the other, and the
 * outcome is persisted so the scheduler can catch up after a restart.
 */
async function syncAll({ trigger = 'manual', includeHistory = false } = {}) {
  const started = Date.now();
  const result = { trigger, stats: {}, errors: [], partial: false };
  let calendarOk = false;
  let gmpOk = false;

  try {
    const calendar = await refreshCalendar({ trigger, includeHistory });
    result.stats.calendar = calendar.stats;
    result.errors.push(...calendar.errors);
    if (calendar.partial) result.partial = true;
    calendarOk = true;
  } catch (err) {
    result.errors.push('calendar: ' + err.message);
    result.partial = true;
  }

  try {
    const gmp = await refreshGmp({ trigger });
    result.stats.gmp = gmp.stats;
    result.errors.push(...gmp.errors);
    if (gmp.partial) result.partial = true;
    gmpOk = true;
  } catch (err) {
    result.errors.push('gmp: ' + err.message);
    result.partial = true;
  }

  const now = Date.now();
  // A fully failed sync must not count as a fresh run, otherwise a broken
  // 12-hour cycle would postpone the next retry by another 12 hours.
  const status = !calendarOk && !gmpOk ? 'error' : result.errors.length ? 'partial' : 'success';
  const meta = {
    at: new Date(now).toISOString(),
    trigger,
    intervalHours: env.syncIntervalHours,
    nextAt: new Date(now + env.syncIntervalHours * 60 * 60 * 1000).toISOString(),
    durationMs: now - started,
    stats: result.stats,
    errors: result.errors,
    status
  };
  await Setting.findOneAndUpdate(
    { key: LAST_SYNC_KEY },
    { $set: { value: meta, updatedBy: 'system' } },
    { upsert: true }
  );
  result.lastSync = meta;
  logger.info('Full data sync finished', {
    status: meta.status,
    durationMs: meta.durationMs,
    errors: meta.errors.length,
    nextAt: meta.nextAt
  });
  return result;
}

function isSyncStale(meta) {
  if (!meta || !meta.at || meta.status === 'error') return true;
  const age = Date.now() - new Date(meta.at).getTime();
  return !Number.isFinite(age) || age >= env.syncIntervalHours * 60 * 60 * 1000;
}

async function syncStatus() {
  const row = await Setting.findOne({ key: LAST_SYNC_KEY }).lean();
  const lastRun = row?.value || null;
  const stale = isSyncStale(lastRun);
  return {
    intervalHours: env.syncIntervalHours,
    lastRun,
    stale,
    nextAt: lastRun?.at
      ? new Date(new Date(lastRun.at).getTime() + env.syncIntervalHours * 60 * 60 * 1000).toISOString()
      : null
  };
}

function escapeRegex(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/* -------------------------------- query --------------------------------- */

function sortFor(stage) {
  if (stage === 'listed') return { listingDate: -1, name: 1 };
  return { openDate: 1, name: 1 };
}

async function list({ stage, q, board, year, limit = 50, offset = 0, watchlist } = {}) {
  const filter = {};
  const and = [];
  if (stage && stage !== 'all') filter.stage = stage;
  if (board && board !== 'all') filter.board = board;
  if (year) {
    and.push({ $or: [{ openDate: { $regex: '^' + year } }, { listingDate: { $regex: '^' + year } }] });
  }
  if (q) {
    const rx = new RegExp(escapeRegex(q), 'i');
    and.push({ $or: [{ name: rx }, { symbol: rx }, { slug: rx }] });
  }
  if (Array.isArray(watchlist)) {
    if (!watchlist.length) return { total: 0, items: [], limit, offset };
    filter.slug = { $in: watchlist };
  }
  // The public "recently listed" view only covers the homepage window.
  if (stage === 'listed') and.push(recentListedFilter().query);
  if (and.length) filter.$and = and;

  const maxLimit = Math.min(Math.max(parseInt(limit, 10) || 50, 1), 200);
  const skip = Math.max(parseInt(offset, 10) || 0, 0);
  const [total, rows] = await Promise.all([
    Ipo.countDocuments(filter),
    stage && stage !== 'all'
      ? Ipo.find(filter).sort(sortFor(stage)).skip(skip).limit(maxLimit).lean()
      : Ipo.aggregate([
          { $match: filter },
          {
            $addFields: {
              _rank: {
                $switch: {
                  branches: [
                    { case: { $eq: ['$stage', 'open'] }, then: 0 },
                    { case: { $eq: ['$stage', 'upcoming'] }, then: 1 },
                    { case: { $eq: ['$stage', 'closed'] }, then: 2 }
                  ],
                  default: 3
                }
              }
            }
          },
          { $sort: { _rank: 1, listingDate: -1, closeDate: -1, openDate: 1, name: 1 } },
          { $skip: skip },
          { $limit: maxLimit }
        ])
  ]);
  return { total, items: rows.map(publicRow), limit: maxLimit, offset: skip };
}

function publicRow(row) {
  const g = row.gmp || {};
  return {
    slug: row.slug,
    name: row.name,
    board: row.board,
    offerType: row.offerType,
    stage: row.stage,
    status: row.status,
    symbol: row.symbol,
    sector: row.sector,
    openDate: row.openDate,
    closeDate: row.closeDate,
    listingDate: row.listingDate,
    priceBand: row.priceBand,
    priceBandMin: row.priceBandMin,
    priceBandMax: row.priceBandMax,
    issuePrice: row.issuePrice,
    lotSize: row.lotSize ?? null,
    issueSizeCr: row.issueSizeCr,
    subscription: row.subscription,
    listingPrice: row.listingPrice ?? null,
    listingGain: row.listingGain ?? null,
    listingGainPercent: row.listingGainPercent ?? null,
    cmp: row.cmp ?? null,
    cmpGainPercent: row.cmpGainPercent ?? null,
    gmp: {
      price: g.price ?? null,
      percent: g.percent ?? null,
      estimatedListingPrice: g.estimatedListingPrice ?? null,
      updatedAt: g.updatedAt || '',
      status: g.status || 'unavailable',
      source: g.source || '',
      sourceUrl: (Array.isArray(g.sources) && g.sources[0] && g.sources[0].url) || '',
      sources: Array.isArray(g.sources) ? g.sources : []
    },
    verification: row.verification,
    provenance: row.provenance || {},
    sourceUpdatedAt: row.sourceUpdatedAt,
    dataSource: row.dataSource,
    dataWarnings: row.dataWarnings || [],
    isSynthetic: Boolean(row.isSynthetic)
  };
}

async function getBySlug(slug, { refresh = false, skipFetch = false } = {}) {
  let row = await Ipo.findOne({ slug }).lean();
  if (!row) {
    const err = new Error('IPO not found');
    err.status = 404;
    throw err;
  }

  const age = row.detailFetchedAt ? Date.now() - new Date(row.detailFetchedAt).getTime() : Infinity;
  const corrected = row.dataSource === 'admin-correction';
  if (!corrected && !skipFetch && (refresh || age > env.cache.issue)) {
    try {
      const detail = await cache.through(
        'iposmarkets:issue:' + slug,
        'ipos.markets',
        env.cache.issue,
        () => iposMarkets.getIssue(slug, refresh ? { timeout: env.refreshTimeoutMs, retries: 0 } : {}),
        { staleMultiplier: env.cache.staleMultiplier, force: refresh }
      );
      row = await mergeDetail(row, detail.payload, detail.stale);
    } catch (err) {
      logger.warn('Issue detail fetch failed; serving stored row', { slug, error: err.message });
      row = await Ipo.findOneAndUpdate(
        { slug },
        { $set: { 'verification.notes': 'Latest detail fetch failed at ' + new Date().toISOString() + '. Showing cached data.' } },
        { returnDocument: 'after' }
      ).lean();
    }
  }

  const docs = row.documents || {};
  row.officialLinks = buildOfficialLinks(row);
  // A manual correction carries its own verification note; do not overwrite it
  // with the automatic source-link check.
  const verification = row.dataSource === 'admin-correction' ? row.verification : verificationFor(row);
  const gmp = await gmpFor(row);

  return {
    ...publicRow(row),
    isin: row.isin,
    bseScrip: row.bseScrip,
    allotmentDate: row.allotmentDate,
    faceValue: row.faceValue,
    leadManagers: row.leadManagers,
    registrar: row.registrar,
    issueSizeDesc: row.issueSizeDesc,
    documents: {
      drhp: docs.drhp || '',
      rhp: docs.rhp || '',
      prospectus: docs.prospectus || '',
      sebi: docs.sebi || ''
    },
    sources: row.sources || [],
    officialLinks: row.officialLinks,
    verification,
    gmp: gmp.summary,
    gmpHistory: gmp.history,
    detailFetchedAt: row.detailFetchedAt
  };
}

async function mergeDetail(stored, detail, stale) {
  if (!detail || typeof detail !== 'object') return stored;
  const band = detail.price_band || {};
  const parsedBand = parseBand(band.raw, null);
  const min = num(band.min) ?? parsedBand.min;
  const max = num(band.max) ?? parsedBand.max;
  const issuePrice = num(detail.issue_price) ?? num(detail.issue_price_clean) ?? stored.issuePrice ?? max;

  const snapshots = (detail.subscription && detail.subscription.snapshots) || [];
  const latest = snapshots.length ? snapshots[snapshots.length - 1] : null;
  const categories = latest && latest.categories;
  const docs = detail.documents || {};
  const docSebi = detail.sebi_url || docs.drhp_detail || '';
  const symbol = (detail.symbols && (detail.symbols.nse || detail.symbols.bse)) || stored.symbol || '';

  const detailStageRaw = stageOf(detail.stage, detail.listing_date);
  const detailStage = detailStageRaw === 'unknown' ? stored.stage : detailStageRaw;
  const detailListingDate = detail.listing_date || stored.listingDate || '';
  const reconciled = reconcileStage(
    detailStage,
    detail.open_date || stored.openDate || '',
    detail.close_date || stored.closeDate || ''
  );
  // The upstream calendar sometimes still calls a traded issue "closed" and
  // omits its listing date. Scraped listing history is authoritative here: once
  // a past listing date is known the issue is listed, never "closed".
  let resolvedStage = reconciled.stage;
  if (/^\d{4}-\d{2}-\d{2}$/.test(detailListingDate) && detailListingDate <= istToday()) {
    resolvedStage = 'listed';
  }
  const set = {
    name: detail.display || stored.name,
    board: detail.board || stored.board,
    offerType: detail.offer_type || stored.offerType,
    stage: resolvedStage,
    status: detail.status || stored.status,
    symbol,
    bseScrip: detail.bse_scrip || stored.bseScrip,
    isin: detail.isin || stored.isin,
    openDate: detail.open_date || stored.openDate,
    closeDate: detail.close_date || stored.closeDate,
    listingDate: detailListingDate,
    allotmentDate: detail.allotment_date || detail.allotment_date_sched || stored.allotmentDate,
    priceBandMin: min != null ? min : stored.priceBandMin,
    priceBandMax: max != null ? max : stored.priceBandMax,
    priceBand: band.raw || detailBand(min, max) || stored.priceBand,
    issuePrice: issuePrice != null ? issuePrice : stored.issuePrice,
    issueSizeCr: num(detail.issue_size_cr) ?? stored.issueSizeCr,
    issueSizeDesc: detail.issue_size_desc || stored.issueSizeDesc,
    faceValue: num(detail.face_value) ?? stored.faceValue,
    leadManagers: detail.lead_managers || stored.leadManagers,
    registrar: detail.registrar || detail.registrar_slug || stored.registrar,
    listingGainPercent: num(detail.listing_gain_pct) ?? stored.listingGainPercent,
    dataWarnings: reconciled.warnings,
    documents: {
      drhp: docs.drhp_detail || '',
      rhp: docs.rhp_detail || '',
      prospectus: docs.prospectus_detail || '',
      sebi: docSebi
    },
    sources: buildSources(detail, stored),
    sourceUpdatedAt: detail.updated || stored.sourceUpdatedAt,
    detailFetchedAt: new Date(),
    dataSource: 'ipos.markets'
  };

  if (latest) {
    set.subscription = {
      overall: num(latest.total_times) ?? num(detail.sub_times) ?? stored.subscription?.overall ?? null,
      retail: sectionOfCategory(categories, ['retail', 'rii']),
      nii: sectionOfCategory(categories, ['non institutional', 'nii']),
      qib: sectionOfCategory(categories, ['qualified institutional', 'qib']),
      employee: sectionOfCategory(categories, ['employee']),
      asOf: latest.as_of || '',
      final: Boolean(latest.final),
      source: 'IPOS.MARKETS (NSE/BSE)'
    };
  }

  set.verification = verificationFor(set);
  const row = await Ipo.findOneAndUpdate({ slug: stored.slug }, { $set: set }, { returnDocument: 'after' }).lean();
  return row;
}

function detailBand(min, max) {
  if (min != null && max != null) return `${min} - ${max}`;
  if (max != null) return String(max);
  return '';
}

function buildSources(detail, stored) {
  const sources = [
    { name: 'IPOS.MARKETS', url: 'https://ipos.markets/ipo/' + stored.slug, official: false }
  ];
  const venues = Array.isArray(detail.source_venues) ? detail.source_venues.map((v) => String(v).toUpperCase()) : [];
  if (venues.includes('NSE') || detail.seen_nse) {
    sources.push({ name: 'NSE', url: 'https://www.nseindia.com/market-data/all-upcoming-issues-ipo', official: true });
  }
  if (venues.includes('BSE') || detail.seen_bse) {
    sources.push({ name: 'BSE', url: 'https://www.bseindia.com/markets/PublicIssues/IPOIissues.aspx', official: true });
  }
  if (venues.includes('SEBI') || detail.seen_sebi || detail.sebi_url) {
    sources.push({ name: 'SEBI', url: detail.sebi_url || 'https://www.sebi.gov.in/filings/public-issues.html', official: true });
  }
  return sources;
}

/* --------------------------------- GMP ---------------------------------- */

async function gmpFor(row) {
  const g = row.gmp || {};
  const sources = Array.isArray(g.sources) ? g.sources : [];
  const history = await GmpSnapshot.find({ slug: row.slug }).sort({ observedAt: 1, fetchedAt: 1 }).limit(60).lean();
  const hasValue = g.price != null;
  return {
    summary: {
      price: g.price ?? null,
      percent: g.percent ?? null,
      estimatedListingPrice: g.estimatedListingPrice ?? null,
      updatedAt: g.updatedAt || '',
      updatedAtLabel: g.updatedAtLabel || '',
      status: hasValue ? g.status || 'live' : 'unavailable',
      source: g.source || sources.map((s) => s.name).filter(Boolean).join(' + '),
      sourceUrl: (sources[0] && sources[0].url) || '',
      sources,
      disclaimer: 'GMP is an unofficial, unregulated indicator. It is not a guarantee of listing price.'
    },
    history: history.map((h) => ({
      price: h.price,
      percent: h.percent,
      estimatedListingPrice: h.estimatedListingPrice,
      observedAt: h.observedAt,
      fetchedAt: h.fetchedAt,
      source: h.source || ''
    }))
  };
}

async function subscriptionFor(slug, { refresh = false } = {}) {
  const ipo = await Ipo.findOne({ slug }).lean();
  if (!ipo) {
    const err = new Error('IPO not found');
    err.status = 404;
    throw err;
  }
  const key = ipo.symbol || ipo.slug;
  try {
    const res = await cache.through(
      'iposmarkets:subscription:' + key,
      'ipos.markets',
      env.cache.subscription,
      () => iposMarkets.getSubscription(key, refresh ? { timeout: env.refreshTimeoutMs, retries: 0 } : {}),
      { staleMultiplier: env.cache.staleMultiplier, force: refresh }
    );
    const d = res.payload || {};
    const categories = d.categories || {};
    const data = {
      symbol: d.symbol,
      name: d.name,
      status: d.status,
      asOf: d.as_of,
      venue: d.venue,
      final: Boolean(d.final),
      basis: d.basis,
      totalTimes: num(d.total_times),
      lowerBoundTimes: num(d.lower_bound_times),
      overall: num(d.total_times) ?? num(d.lower_bound_times),
      qib: sectionOfCategory(categories, ['qualified institutional', 'qib']),
      nii: sectionOfCategory(categories, ['non institutional', 'nii']),
      retail: sectionOfCategory(categories, ['retail', 'rii']),
      employee: sectionOfCategory(categories, ['employee']),
      categories,
      source: 'IPOS.MARKETS (official NSE/BSE)',
      stale: res.stale,
      fetchedAt: res.fetchedAt,
      error: res.error
    };
    // Persist a freshly fetched official snapshot so the detail page and the
    // homepage show the same numbers immediately, without waiting for a sync.
    if (refresh && !res.stale && !res.error) {
      const prior = ipo.subscription || {};
      const next = {
        overall: data.overall ?? prior.overall ?? null,
        qib: data.qib ?? prior.qib ?? null,
        nii: data.nii ?? prior.nii ?? null,
        retail: data.retail ?? prior.retail ?? null,
        employee: data.employee ?? prior.employee ?? null,
        asOf: data.asOf || prior.asOf || '',
        final: data.final === true ? true : Boolean(prior.final),
        source: data.source,
        fetchedAt: res.fetchedAt
      };
      await Ipo.updateOne({ slug }, { $set: { subscription: next } }).catch((err) => {
        logger.warn('Could not persist subscription snapshot', { slug, error: err.message });
      });
    }
    return data;
  } catch (err) {
    return {
      overall: ipo.subscription?.overall ?? null,
      qib: ipo.subscription?.qib ?? null,
      nii: ipo.subscription?.nii ?? null,
      retail: ipo.subscription?.retail ?? null,
      employee: ipo.subscription?.employee ?? null,
      asOf: ipo.subscription?.asOf || '',
      source: ipo.subscription?.source || 'cached',
      stale: true,
      error: err.message
    };
  }
}

/* ------------------------------ single IPO ------------------------------ */

/**
 * Force a live refresh of one IPO.
 *
 * This is what the "refresh this IPO" button calls. It bypasses every cache and
 * re-reads, in order:
 *   1. the official IPOS.MARKETS issue detail (dates, stage, documents),
 *   2. the official NSE/BSE subscription snapshot (persisted on the row),
 *   3. the GMP + listing sources (forced fetch) for GMP, listing price, gain.
 *
 * The 12-hour sync keeps the whole site current; this endpoint exists so a user
 * can pull the latest numbers for the issue they are looking at right now.
 */
async function refreshOne(slug) {
  const existing = await Ipo.findOne({ slug }).lean();
  if (!existing) {
    const err = new Error('IPO not found');
    err.status = 404;
    throw err;
  }

  const result = {
    slug,
    refreshed: { detail: false, subscription: false, gmp: false, listing: false },
    errors: [],
    sources: [],
    timings: {}
  };
  const startedAt = Date.now();

  // 1) + 2) Official issue detail and the official NSE/BSE subscription snapshot
  // are independent upstream calls, so run them together. Each swallows its own
  // provider failure and leaves the stored, verified values in place.
  const detailStep = async () => {
    const beforeDetail = existing.detailFetchedAt ? new Date(existing.detailFetchedAt).getTime() : 0;
    try {
      const row = await getBySlug(slug, { refresh: true });
      const afterDetail = row.detailFetchedAt ? new Date(row.detailFetchedAt).getTime() : 0;
      result.refreshed.detail = afterDetail > beforeDetail;
      if (!result.refreshed.detail) {
        result.errors.push('issue detail: source did not return a fresh copy');
      }
    } catch (err) {
      result.errors.push('issue detail: ' + err.message);
      logger.warn('Single-IPO detail refresh failed', { slug, error: err.message });
    }
  };

  const subscriptionStep = async () => {
    try {
      const sub = await subscriptionFor(slug, { refresh: true });
      result.refreshed.subscription = !sub.stale && !sub.error && sub.overall != null;
      if (sub.stale || sub.error) {
        result.errors.push('subscription: ' + (sub.error || 'served a cached copy'));
      }
    } catch (err) {
      result.errors.push('subscription: ' + err.message);
    }
  };

  const tOfficial = Date.now();
  await Promise.all([detailStep(), subscriptionStep()]);
  result.timings.officialMs = Date.now() - tOfficial;

  // 3) GMP + listing price/gain, forced past the provider cache and limited to
  // this single row so an on-demand refresh stays quick. Runs after the official
  // steps so a live listing observation wins over the stored detail value.
  const tScrapers = Date.now();
  try {
    const stats = await scrapers.refreshOne(slug, { trigger: 'ipo-detail' });
    result.sources = stats.sources || [];
    result.stats = stats;
    result.refreshed.gmp = stats.gmpRows > 0;
    result.refreshed.listing = stats.listingRows > 0;
    for (const source of result.sources) {
      if (!source.ok) result.errors.push(source.name + ': ' + (source.error || 'source unavailable'));
      else if (source.stale) result.errors.push(source.name + ': served a cached copy');
    }
  } catch (err) {
    result.errors.push('scrapers: ' + err.message);
    logger.warn('Single-IPO scraper refresh failed', { slug, error: err.message });
  }
  result.timings.scrapersMs = Date.now() - tScrapers;

  // Read back the stored row without a second provider round-trip, so a failed
  // detail fetch cannot add another timeout to the response.
  result.ipo = await getBySlug(slug, { refresh: false, skipFetch: true });
  result.timings.totalMs = Date.now() - startedAt;
  logger.info('Single IPO refreshed', {
    slug,
    refreshed: result.refreshed,
    errors: result.errors.length,
    timings: result.timings
  });
  return result;
}

/* --------------------------------- home --------------------------------- */

/**
 * Homepage payload: live issues, upcoming issues and listings from the last
 * `homeListedDays` days. The window is enforced server-side so the page cannot
 * drift into stale, years-old listing data.
 */
async function home() {
  const window = recentListedFilter();
  const cutoff = window.cutoff;
  const [open, upcoming, closed, recent] = await Promise.all([
    Ipo.find({ stage: 'open' }).sort({ closeDate: 1, name: 1 }).limit(60).lean(),
    Ipo.find({ stage: 'upcoming' }).sort({ openDate: 1, name: 1 }).limit(60).lean(),
    Ipo.find({ stage: 'closed', closeDate: { $gte: cutoff } }).sort({ closeDate: -1, name: 1 }).limit(60).lean(),
    Ipo.find({ stage: 'listed', ...window.query }).sort({ listingDate: -1, closeDate: -1, name: 1 }).limit(120).lean()
  ]);
  const lastRefresh = await Setting.findOne({ key: LAST_REFRESH_KEY }).lean();
  const lastGmp = await Setting.findOne({ key: LAST_GMP_KEY }).lean();
  const lastSync = await Setting.findOne({ key: LAST_SYNC_KEY }).lean();
  return {
    windowDays: env.homeListedDays,
    cutoff,
    counts: { open: open.length, upcoming: upcoming.length, closed: closed.length, listed: recent.length },
    open: open.map(publicRow),
    upcoming: upcoming.map(publicRow),
    closed: closed.map(publicRow),
    recent: recent.map(publicRow),
    lastRefresh: lastRefresh?.value || null,
    lastGmpRefresh: lastGmp?.value || null,
    sync: {
      intervalHours: env.syncIntervalHours,
      lastRun: lastSync?.value || null,
      stale: isSyncStale(lastSync?.value)
    },
    providerAttribution: {
      marketData: 'IPO calendar and issue details via IPOS.MARKETS (official NSE/BSE data)',
      gmp: 'GMP merged from IPO Watch, InvestorGain and IPO360 (unofficial)',
      listing: 'Listing prices and gains from IPO Watch and IPO360'
    }
  };
}

async function calendar(month) {
  const now = new Date();
  const requested = /^\d{4}-\d{2}$/.test(month || '')
    ? month
    : `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
  const [year, mon] = requested.split('-').map(Number);
  const start = new Date(Date.UTC(year, mon - 1, 1));
  const end = new Date(Date.UTC(year, mon, 0));
  const prevStart = new Date(Date.UTC(year, mon - 2, 1));
  const nextEnd = new Date(Date.UTC(year, mon + 1, 0));
  const iso = (d) => d.toISOString().slice(0, 10);

  const rows = await Ipo.find({
    $or: [
      { openDate: { $gte: iso(start), $lte: iso(end) } },
      { closeDate: { $gte: iso(start), $lte: iso(end) } },
      { listingDate: { $gte: iso(start), $lte: iso(end) } }
    ]
  }).sort({ openDate: 1 }).limit(400).lean();

  // Include live/upcoming issues that span into this month even if the dates
  // are at the edges. This keeps the calendar useful during long bidding windows.
  const live = await Ipo.find({ stage: { $in: ['open', 'upcoming'] } }).sort({ openDate: 1 }).limit(40).lean();
  const map = new Map();
  [...rows, ...live].forEach((r) => map.set(r.slug, r));

  return {
    month: requested,
    range: { start: iso(start), end: iso(end), prev: iso(prevStart), next: iso(nextEnd) },
    total: map.size,
    items: [...map.values()].map(publicRow)
  };
}

async function gmpList() {
  const rows = await Ipo.find({ 'gmp.price': { $ne: null } })
    .sort({ 'gmp.percent': -1 })
    .limit(200)
    .lean();
  const withData = rows.map(publicRow);
  return {
    configured: true,
    status: withData.length ? 'available' : 'no_data',
    note: 'GMP is merged from IPO Watch, InvestorGain and IPO360. It is unofficial and speculative; source and observation time are shown for every row.',
    count: withData.length,
    items: withData
  };
}

async function stats() {
  const [total, open, upcoming, listed, snapshots] = await Promise.all([
    Ipo.countDocuments({}),
    Ipo.countDocuments({ stage: 'open' }),
    Ipo.countDocuments({ stage: 'upcoming' }),
    Ipo.countDocuments({ stage: 'listed' }),
    GmpSnapshot.countDocuments({})
  ]);
  return { total, open, upcoming, listed, gmpSnapshots: snapshots };
}

module.exports = {
  refreshCalendar,
  refreshGmp,
  syncAll,
  syncStatus,
  isSyncStale,
  list,
  calendar,
  getBySlug,
  refreshOne,
  subscriptionFor,
  home,
  gmpList,
  stats,
  publicRow,
  normalizeOverviewItem,
  stageOf,
  parseBand
};
