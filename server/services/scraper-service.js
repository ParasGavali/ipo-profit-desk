'use strict';

/*
 * Merge several keyless scrapers into the IPO collection.
 *
 * Design rules:
 *  - Never invent a value. A missing number stays null; a published zero stays zero.
 *  - Existing official-ish calendar data (IPOS.MARKETS) is only filled in where
 *    it is missing; scraped data does not overwrite richer official fields.
 *  - Admin corrections are locked and never touched by a refresh.
 *  - GMP is merged across IPO Watch, InvestorGain and IPO360. The consensus is
 *    the median of the observations, and every individual source stays visible.
 */

const Ipo = require('../models/Ipo');
const GmpSnapshot = require('../models/GmpSnapshot');
const cache = require('./cache');
const env = require('../config/env');
const scrapers = require('../providers/scrapers');
const logger = require('../lib/logger');

const SOURCE_DEFS = [
  { id: 'ipowatch', name: 'IPO Watch', url: scrapers.URLS.ipowatchGmp, ttl: () => env.cache.gmp, fn: scrapers.fetchIpowatch },
  { id: 'investorgain', name: 'InvestorGain', url: scrapers.URLS.investorgainGmp, ttl: () => env.cache.gmp, fn: scrapers.fetchInvestorGain },
  { id: 'ipo360', name: 'IPO360', url: scrapers.URLS.ipo360Gmp, ttl: () => env.cache.gmp, fn: scrapers.fetchIpo360Gmp },
  { id: 'ipo360-listed', name: 'IPO360 listing history', url: scrapers.URLS.ipo360Listed, ttl: () => env.cache.listed, fn: scrapers.fetchIpo360Listed },
  { id: 'ipowatch-performance', name: 'IPO Watch performance', url: scrapers.URLS.ipowatchPerformance, ttl: () => env.cache.listed, fn: scrapers.fetchIpowatchPerformance }
];

const PRIORITY = {
  ipowatch: 5,
  investorgain: 4,
  ipo360: 3,
  'ipowatch-listed': 5,
  'ipo360-listed': 3,
  'ipowatch-performance': 4,
  'ipos.markets': 2,
  scrapers: 1
};

// Sources that only contribute listing history are parsed out of a page that is
// already in SOURCE_DEFS, so they need their own display metadata.
const SOURCE_META = {
  'ipowatch-listed': { name: 'IPO Watch listing table', url: scrapers.URLS.ipowatchGmp },
  'ipos.markets': { name: 'IPOS.MARKETS', url: 'https://ipos.markets/' }
};

const GENERIC_WORDS = new Set([
  'limited', 'ltd', 'pvt', 'private', 'company', 'co', 'corp', 'corporation',
  'ipo', 'india', 'indian', 'and', 'the', 'of'
]);

function clean(value) {
  return String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
}

function normName(value) {
  return clean(value)
    .toLowerCase()
    .replace(/\([^)]*\)/g, ' ')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .split(' ')
    .filter((w) => w && !GENERIC_WORDS.has(w))
    .join(' ');
}

function nameScore(a, b) {
  return nameScoreNorm(cachedNorm(a), cachedNorm(b));
}

function nameScoreNorm(na, nb) {
  if (!na || !nb) return 0;
  if (na === nb) return 100;
  if (na.startsWith(nb) || nb.startsWith(na)) return 90 + Math.min(na.length, nb.length) / 1000;
  const ta = new Set(na.split(' ').filter((w) => w.length > 2));
  const tb = new Set(nb.split(' ').filter((w) => w.length > 2));
  if (!ta.size || !tb.size) return 0;
  let shared = 0;
  for (const t of ta) if (tb.has(t)) shared += 1;
  const union = ta.size + tb.size - shared;
  const jaccard = shared / union;
  return jaccard >= 0.5 ? 50 + jaccard * 30 : 0;
}

// Name normalisation dominates matching cost. Cache it so a full sync does not
// re-normalise the same company names hundreds of thousands of times.
const normCache = new Map();
function cachedNorm(value) {
  const key = clean(value);
  let norm = normCache.get(key);
  if (norm === undefined) {
    norm = normName(key);
    if (normCache.size > 20000) normCache.clear();
    normCache.set(key, norm);
  }
  return norm;
}

function slugify(value) {
  return clean(value)
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80) || 'ipo';
}

function median(values) {
  const nums = values.filter((v) => typeof v === 'number' && Number.isFinite(v)).sort((a, b) => a - b);
  if (!nums.length) return null;
  const mid = Math.floor(nums.length / 2);
  return nums.length % 2 ? nums[mid] : Math.round(((nums[mid - 1] + nums[mid]) / 2) * 10000) / 10000;
}

function istToday() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date());
}

function dateShift(iso, days) {
  const d = new Date(iso + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function stageByDates(openDate, closeDate, listingDate, fallback = '') {
  const today = istToday();
  if (listingDate && listingDate <= today) return 'listed';
  if (openDate && closeDate) {
    if (today < openDate) return 'upcoming';
    if (today > closeDate) return 'closed';
    return 'open';
  }
  return fallback || 'unknown';
}

function isBlank(value) {
  return value === undefined || value === null || value === '' || (typeof value === 'number' && !Number.isFinite(value));
}

function mergedNumber(values) {
  for (const v of values) {
    if (typeof v === 'number' && Number.isFinite(v)) return v;
  }
  return null;
}

const LISTING_SOURCE_IDS = new Set(['ipo360-listed', 'ipowatch-performance']);

async function fetchSources({ force = false, timeoutMs = null, includeListingSources = true } = {}) {
  // A single-IPO refresh of an issue that has not listed yet does not need the
  // two listing-history pages, so they are skipped to keep the button fast.
  const defs = includeListingSources
    ? SOURCE_DEFS
    : SOURCE_DEFS.filter((d) => !LISTING_SOURCE_IDS.has(d.id));
  const fetchOpts = timeoutMs ? { timeout: timeoutMs, retries: 0 } : undefined;

  const results = await Promise.allSettled(
    defs.map(async (def) => {
      const res = await cache.through(
        'scraper:' + def.id,
        def.id,
        def.ttl(),
        () => def.fn(fetchOpts),
        { staleMultiplier: env.cache.staleMultiplier, force }
      );
      return { def, res };
    })
  );

  const sources = [];
  const ipos = [];
  const listings = [];
  const performance = [];

  results.forEach((outcome, index) => {
    const def = defs[index];
    if (outcome.status === 'rejected') {
      const message = outcome.reason && outcome.reason.message ? outcome.reason.message : String(outcome.reason);
      sources.push({ id: def.id, name: def.name, url: def.url, ok: false, stale: false, error: message, count: 0, fetchedAt: null });
      logger.warn('Scraper source failed', { source: def.id, error: message });
      return;
    }
    const { res } = outcome.value;
    const payload = res.payload || {};
    const stale = Boolean(res.stale);
    let rows = [];
    let listed = [];
    let perf = [];
    if (def.id === 'ipowatch') {
      rows = Array.isArray(payload.ipos) ? payload.ipos : [];
      listed = Array.isArray(payload.recentListings) ? payload.recentListings : [];
      perf = Array.isArray(payload.performance) ? payload.performance : [];
    } else if (def.id === 'ipo360-listed') {
      listed = Array.isArray(payload.rows) ? payload.rows : [];
    } else if (def.id === 'ipowatch-performance') {
      perf = Array.isArray(payload.rows) ? payload.rows : [];
    } else {
      rows = Array.isArray(payload.rows) ? payload.rows : [];
    }
    // Carry per-source freshness onto every row so a write can tell a live
    // observation from a cached copy served after a provider failure.
    const tagged = (arr) => arr.map((r) => ({ ...r, __stale: stale }));
    ipos.push(...tagged(rows));
    listings.push(...tagged(listed));
    performance.push(...tagged(perf));
    sources.push({
      id: def.id,
      name: def.name,
      url: def.url,
      ok: true,
      stale,
      error: res.error || null,
      count: rows.length || listed.length || perf.length,
      fetchedAt: res.fetchedAt
    });
  });

  return { sources, ipos, listings, performance };
}

function buildIndex(rows) {
  const index = [];
  const bySlug = new Map();
  rows.forEach((row) => {
    const entry = { row, name: row.name, slug: row.slug, norm: normName(row.name) };
    index.push(entry);
    if (row.slug) bySlug.set(row.slug, row);
  });

  // Name scoring is the hot path of a full sync (every provider row is compared
  // against every stored IPO). Normalise each candidate once per call instead of
  // once per comparison.
  function resolve(row) {
    if (!row || !row.name) return null;
    if (row.slug) {
      const exact = bySlug.get(row.slug);
      if (exact) return exact;
    }
    const rowNorm = cachedNorm(row.name);
    let best = null;
    let bestScore = 0;
    for (const entry of index) {
      const score = nameScoreNorm(rowNorm, entry.norm);
      if (score > bestScore) {
        bestScore = score;
        best = entry.row;
      }
    }
    return bestScore >= 72 ? best : null;
  }

  return { resolve };
}

function sourceMeta(sourceId) {
  if (SOURCE_META[sourceId]) return SOURCE_META[sourceId];
  const def = SOURCE_DEFS.find((s) => s.id === sourceId);
  return {
    name: def ? def.name : sourceId,
    url: def ? def.url : ''
  };
}

function applyField(record, field, value, sourceId, { force = false } = {}) {
  if (isBlank(value)) return;
  const current = record.fields[field];
  const currentPriority = record.priorities[field] || 0;
  const nextPriority = sourceId ? PRIORITY[sourceId] || 0 : 0;
  if (!force && !isBlank(current) && currentPriority >= nextPriority) return;
  record.fields[field] = value;
  record.priorities[field] = nextPriority;
  if (sourceId) {
    const meta = sourceMeta(sourceId);
    record.provenance[field] = { source: meta.name, url: meta.url, updatedAt: new Date().toISOString() };
  }
}

function recordFor(map, key, existing, displayName) {
  if (map.has(key)) return map.get(key);
  const rec = {
    key,
    existing: existing || null,
    name: displayName || (existing && existing.name) || '',
    fields: {},
    priorities: {},
    provenance: {},
    sources: new Set(),
    gmp: [],
    listing: null
  };
  map.set(key, rec);
  return rec;
}

function chooseListing(rowName, rowKey, listingsByKey, performanceIndex, isFresh) {
  const candidates = listingsByKey.get(rowKey) || [];
  if (!candidates.length) {
    const perf = performanceIndex.find(rowName);
    if (perf) {
      return {
        listingPrice: perf.listingPrice,
        listingGainPercent: perf.listingGainPercent,
        issuePrice: perf.issuePrice,
        listingDate: '',
        sourceId: 'ipowatch-performance'
      };
    }
    return null;
  }
  const byPriority = candidates.slice().sort((a, b) => (PRIORITY[b.sourceId] || 0) - (PRIORITY[a.sourceId] || 0));
  // Prefer a genuinely fresh observation over a cached copy when both exist.
  const fresh = typeof isFresh === 'function' ? byPriority.filter((c) => isFresh(c.sourceId)) : [];
  const sorted = fresh.length ? fresh : byPriority;
  const withPrice = sorted.find((c) => c.listingPrice != null) || sorted[0];
  const withDate = sorted.find((c) => c.listingDate) || withPrice;
  const withIssue = sorted.find((c) => c.issuePrice != null) || withPrice;
  const withPct = sorted.find((c) => c.listingGainPercent != null) || withPrice;
  return {
    listingPrice: withPrice.listingPrice ?? null,
    listingGainPercent: withPct.listingGainPercent ?? null,
    issuePrice: withIssue.issuePrice ?? null,
    listingDate: withDate.listingDate || '',
    sourceId: withPrice.sourceId
  };
}

function performanceFinder(rows) {
  const entries = rows.map((row) => ({ row, norm: normName(row.name) }));
  return {
    find(name) {
      const nameNorm = cachedNorm(name);
      let best = null;
      let bestScore = 0;
      for (const entry of entries) {
        const score = nameScoreNorm(nameNorm, entry.norm);
        if (score > bestScore) {
          bestScore = score;
          best = entry.row;
        }
      }
      return bestScore >= 80 ? best : null;
    }
  };
}

/**
 * Refresh GMP + issue details + recent listing prices.
 * Returns stats and per-source status. Never throws because one source is down.
 */
async function refresh({ trigger = 'manual', includeListed = true, force = false, onlySlug = null } = {}) {
  const started = Date.now();
  const timings = {};
  const tQuery = Date.now();
  const projection = {
    slug: 1, name: 1, stage: 1, dataSource: 1, issuePrice: 1, lotSize: 1,
    priceBand: 1, priceBandMin: 1, priceBandMax: 1, issueSizeCr: 1, sector: 1,
    openDate: 1, closeDate: 1, listingDate: 1, listingPrice: 1, listingGain: 1,
    listingGainPercent: 1, 'subscription.overall': 1, provenance: 1
  };
  // A single-IPO refresh needs one stored row, not the whole collection. This
  // keeps the on-demand button fast even on a remote Atlas cluster.
  const existingRows = onlySlug
    ? [await Ipo.findOne({ slug: onlySlug }, projection).lean()].filter(Boolean)
    : await Ipo.find({}, projection).lean();
  timings.queryMs = Date.now() - tQuery;

  // A listed issue needs the listing-history pages; an open/upcoming one does
  // not, so the on-demand refresh skips them and answers sooner.
  const targetRow = onlySlug ? existingRows.find((r) => r.slug === onlySlug) : null;
  const targetListed = Boolean(
    targetRow &&
      (targetRow.stage === 'listed' ||
        (targetRow.listingDate && targetRow.listingDate <= istToday()))
  );
  const includeListingSources = onlySlug ? targetListed : true;

  const tFetch = Date.now();
  const data = await fetchSources({
    force,
    // The button gets a hard per-source deadline with no retry; a slow source
    // falls back to its cached copy (marked stale) instead of stalling the UI.
    timeoutMs: onlySlug ? env.refreshTimeoutMs : null,
    includeListingSources
  });
  timings.fetchMs = Date.now() - tFetch;
  const tBuild = Date.now();

  // Filter the provider rows down to the ones that can match the requested IPO
  // before doing any name scoring.
  if (onlySlug) {
    const target = targetRow;
    if (target) {
      const targetNorm = cachedNorm(target.name);
      const keep = (row) =>
        Boolean(row) &&
        (((row.slug && row.slug === onlySlug)) ||
          nameScoreNorm(targetNorm, cachedNorm(row.name)) >= 72);
      data.ipos = data.ipos.filter(keep);
      data.listings = data.listings.filter(keep);
      data.performance = data.performance.filter(keep);
      includeListed = false;
    }
  }

  const index = buildIndex(existingRows);
  const usedSlugs = new Set(existingRows.map((r) => r.slug));
  const freshSources = new Set(
    data.sources.filter((s) => s.ok && !s.stale).map((s) => s.id)
  );
  // Listing rows are parsed out of the IPO Watch page, so they share its
  // freshness even though they carry their own display source id.
  if (freshSources.has('ipowatch')) {
    freshSources.add('ipowatch-listed');
    freshSources.add('ipowatch-performance');
  }
  const records = new Map();

  function uniqueSlug(base, name) {
    let slug = base || slugify(name);
    if (!usedSlugs.has(slug)) {
      usedSlugs.add(slug);
      return slug;
    }
    let n = 2;
    while (usedSlugs.has(slug + '-' + n)) n += 1;
    slug = slug + '-' + n;
    usedSlugs.add(slug);
    return slug;
  }

  // 1) Issue details and GMP rows.
  for (const row of data.ipos) {
    const existing = index.resolve(row);
    if (existing && existing.dataSource === 'admin-correction') continue;
    const key = existing ? existing.slug : (row.slug || uniqueSlug(slugify(row.name), row.name));
    const rec = recordFor(records, key, existing, row.name);
    rec.sources.add(row.sourceId);

    applyField(rec, 'name', clean(row.name), row.sourceId);
    applyField(rec, 'board', row.board, row.sourceId);
    applyField(rec, 'sector', row.sector, row.sourceId);
    applyField(rec, 'issuePrice', row.issuePrice, row.sourceId);
    applyField(rec, 'priceBand', row.priceBand, row.sourceId);
    applyField(rec, 'lotSize', row.lotSize, row.sourceId);
    applyField(rec, 'issueSizeCr', row.issueSizeCr, row.sourceId);
    applyField(rec, 'openDate', row.openDate, row.sourceId);
    applyField(rec, 'closeDate', row.closeDate, row.sourceId);
    applyField(rec, 'listingDate', row.listingDate, row.sourceId);
    applyField(rec, 'subscriptionOverall', row.subscription, row.sourceId);
    if (row.stage) applyField(rec, 'stage', row.stage, row.sourceId);

    if (row.gmp != null) {
      rec.gmp.push({
        sourceId: row.sourceId,
        sourceName: row.sourceName,
        sourceUrl: row.sourceUrl,
        price: row.gmp,
        percent: row.gmpPercent,
        estimatedListingPrice: row.estimatedListingPrice,
        updatedAt: row.updatedAt || '',
        // A provider failure falls back to its cached copy. That copy is marked
        // stale and must never be presented as a fresh GMP observation.
        stale: Boolean(row.__stale)
      });
    }
  }

  // 2) Listing history rows (recent listed prices / gains).
  const listingsByKey = new Map();
  for (const row of data.listings) {
    if (!row.name) continue;
    const existing = index.resolve(row);
    const key = existing ? existing.slug : null;
    if (!key) continue;
    if (!listingsByKey.has(key)) listingsByKey.set(key, []);
    listingsByKey.get(key).push(row);
  }

  // Build records for listing-only matches too.
  const perf = performanceFinder(data.performance);
  const listingNames = new Set(data.listings.map((r) => r.name));
  for (const name of listingNames) {
    const existing = index.resolve({ name });
    const listing = chooseListing(
      name,
      existing ? existing.slug : '',
      listingsByKey,
      perf,
      (sourceId) => freshSources.has(sourceId)
    );
    if (!existing || !listing) continue;
    if (existing.dataSource === 'admin-correction') continue;
    const rec = recordFor(records, existing.slug, existing, existing.name);
    rec.listing = mergeListing(rec.listing, listing);
    rec.sources.add(listing.sourceId);
  }
  for (const row of data.performance) {
    if (!row.listingPrice) continue;
    const existing = index.resolve({ name: row.name });
    if (!existing || existing.dataSource === 'admin-correction') continue;
    if (listingsByKey.has(existing.slug)) continue;
    const rec = recordFor(records, existing.slug, existing, existing.name);
    rec.listing = mergeListing(rec.listing, {
      listingPrice: row.listingPrice,
      listingGainPercent: row.listingGainPercent,
      issuePrice: row.issuePrice,
      listingDate: '',
      sourceId: 'ipowatch-performance'
    });
    rec.sources.add('ipowatch-performance');
  }

  const stats = { records: records.size, matched: 0, inserted: 0, updated: 0, gmpRows: 0, listingRows: 0, snapshots: 0, sources: data.sources, trigger, onlySlug };
  const today = istToday();
  const cutoff = dateShift(today, -env.homeListedDays);

  if (includeListed) {
    for (const row of data.listings) {
      if (!row.listingDate) continue;
      if (row.listingDate < cutoff) continue;
      const existing = index.resolve(row);
      if (existing) continue;
      const perfRow = perf.find(row.name);
      // The same company may already have a record from a GMP row in this
      // refresh. Match it by name instead of inserting a duplicate.
      let rec = null;
      let bestScore = 0;
      const rowNorm = cachedNorm(row.name);
      for (const candidate of records.values()) {
        const score = nameScoreNorm(rowNorm, cachedNorm(candidate.name));
        if (score > bestScore) {
          bestScore = score;
          rec = candidate;
        }
      }
      if (bestScore < 80) rec = null;
      if (!rec) {
        const key = uniqueSlug(slugify(row.name), row.name);
        rec = recordFor(records, key, null, row.name);
        applyField(rec, 'name', clean(row.name), row.sourceId);
        applyField(rec, 'board', row.board, row.sourceId);
      }
      // Listing history is authoritative for these fields.
      applyField(rec, 'stage', 'listed', row.sourceId, { force: true });
      applyField(rec, 'listingDate', row.listingDate, row.sourceId, { force: true });
      applyField(rec, 'listingPrice', row.listingPrice, row.sourceId, { force: true });
      applyField(
        rec,
        'listingGainPercent',
        row.listingGainPercent != null ? row.listingGainPercent : perfRow ? perfRow.listingGainPercent : null,
        row.sourceId,
        { force: true }
      );
      applyField(rec, 'issuePrice', row.issuePrice || (perfRow && perfRow.issuePrice), row.sourceId);
      rec.listing = mergeListing(rec.listing, {
        listingPrice: row.listingPrice,
        listingGainPercent: row.listingGainPercent != null ? row.listingGainPercent : perfRow ? perfRow.listingGainPercent : null,
        issuePrice: row.issuePrice || (perfRow && perfRow.issuePrice),
        listingDate: row.listingDate,
        sourceId: row.sourceId
      });
      rec.sources.add(row.sourceId);
    }
  }

  timings.buildMs = Date.now() - tBuild;
  const tWrite = Date.now();
  for (const rec of records.values()) {
    if (onlySlug && rec.key !== onlySlug) continue;
    if (rec.existing && rec.existing.dataSource === 'admin-correction') continue;
    stats.matched += 1;
    const fields = { ...rec.fields };
    const existing = rec.existing;

    // Fill-only behaviour for existing calendar rows.
    if (existing) {
      for (const [field, value] of Object.entries(fields)) {
        if (field === 'stage') continue;
        if (!isBlank(existing[field])) delete fields[field];
      }
    }

    const openDate = fields.openDate ?? (existing && existing.openDate) ?? '';
    const closeDate = fields.closeDate ?? (existing && existing.closeDate) ?? '';
    const listingDate = fields.listingDate ?? (existing && existing.listingDate) ?? '';
    const stage = stageByDates(openDate, closeDate, listingDate, fields.stage || (existing && existing.stage) || 'unknown');
    if (stage !== 'unknown') fields.stage = stage;

    if (!existing) fields.name = clean(rec.name || fields.name);
    if (!existing && !fields.name) continue;

    const listing = rec.listing;
    if (listing) {
      // Listing history is authoritative. A live observation updates an existing
      // row; a cached copy served after a provider failure only fills blanks.
      const freshListing = freshSources.has(listing.sourceId);
      if (listing.issuePrice != null && isBlank(fields.issuePrice) && isBlank(existing && existing.issuePrice)) {
        fields.issuePrice = listing.issuePrice;
        rec.provenance.issuePrice = {
          source: sourceMeta(listing.sourceId).name,
          url: sourceMeta(listing.sourceId).url,
          updatedAt: new Date().toISOString()
        };
      }
      if (listing.listingPrice != null && (freshListing || isBlank(existing && existing.listingPrice))) {
        stats.listingRows += 1;
        fields.listingPrice = listing.listingPrice;
      }
      if (listing.listingGainPercent != null && (freshListing || isBlank(existing && existing.listingGainPercent))) {
        fields.listingGainPercent = listing.listingGainPercent;
      }
      if (listing.listingDate && (freshListing || isBlank(existing && existing.listingDate))) {
        fields.listingDate = listing.listingDate;
        fields.stage = 'listed';
      }
      const issue = fields.issuePrice ?? (existing && existing.issuePrice);
      const listPrice = fields.listingPrice ?? (existing && existing.listingPrice);
      if (issue != null && listPrice != null) fields.listingGain = Math.round((listPrice - issue) * 100) / 100;
      const meta = sourceMeta(listing.sourceId);
      rec.provenance.listingPrice = { source: meta.name, url: meta.url, updatedAt: new Date().toISOString() };
    }

    // GMP consensus (median across the sources that returned a fresh value this
    // refresh). Stale fallbacks are ignored so a failed provider never rewrites
    // the displayed GMP.
    const gmpValues = rec.gmp.filter((g) => g.price != null && !g.stale);
    if (gmpValues.length) {
      const issue = fields.issuePrice ?? (existing && existing.issuePrice) ?? null;
      const consensusPrice = median(gmpValues.map((g) => g.price));
      const consensusPercent = issue
        ? Math.round((consensusPrice / issue) * 10000) / 100
        : median(gmpValues.map((g) => g.percent));
      const estimated = median(gmpValues.map((g) => g.estimatedListingPrice));
      const updatedAt = gmpValues.map((g) => g.updatedAt).filter(Boolean).sort().pop() || new Date().toISOString();
      fields.gmp = {
        price: consensusPrice,
        percent: consensusPercent,
        estimatedListingPrice: estimated != null ? estimated : issue != null ? Math.round((issue + consensusPrice) * 100) / 100 : null,
        updatedAt,
        source: [...new Set(gmpValues.map((g) => g.sourceName))].join(' + '),
        fetchedAt: new Date(),
        status: 'live',
        sources: gmpValues.map((g) => ({
          name: g.sourceName,
          url: g.sourceUrl,
          price: g.price,
          percent: g.percent,
          estimatedListingPrice: g.estimatedListingPrice,
          updatedAt: g.updatedAt
        }))
      };
      if (issue != null) {
        fields.gmp.estimatedListingPrice = Math.round((issue + consensusPrice) * 100) / 100;
      }
      rec.provenance.gmp = {
        source: fields.gmp.source,
        url: sourceMeta(gmpValues[0].sourceId).url,
        updatedAt
      };
      stats.gmpRows += 1;
    }

    fields.provenance = { ...(existing && existing.provenance ? existing.provenance : {}), ...rec.provenance };

    if (Object.keys(fields).length === 0) continue;
    if (existing) {
      const set = { ...fields };
      delete set.name;
      delete set.subscriptionOverall;
      if (fields.subscriptionOverall != null && isBlank(existing.subscription && existing.subscription.overall)) {
        set['subscription.overall'] = fields.subscriptionOverall;
        set['subscription.source'] = 'scrapers';
      }
      if (Object.keys(set).length) {
        await Ipo.updateOne({ slug: existing.slug }, { $set: set });
        stats.updated += 1;
      }
    } else {
      const payload = {
        ...fields,
        slug: rec.key,
        dataSource: 'scrapers',
        sourceUpdatedAt: new Date().toISOString(),
        isSynthetic: false
      };
      if (fields.subscriptionOverall != null) {
        payload.subscription = { overall: fields.subscriptionOverall, source: 'scrapers' };
      }
      delete payload.subscriptionOverall;
      try {
        await Ipo.create(payload);
        stats.inserted += 1;
      } catch (err) {
        if (err.code === 11000) {
          const set = { ...fields };
          delete set.subscriptionOverall;
          await Ipo.updateOne({ slug: rec.key }, { $set: set });
          stats.updated += 1;
        } else {
          logger.warn('Could not insert scraped IPO', { slug: rec.key, error: err.message });
        }
      }
    }

    // GMP snapshots: record only genuinely new source observations.
    if (gmpValues.length && rec.key) {
      for (const value of gmpValues) {
        const observedAt = value.updatedAt || new Date().toISOString().slice(0, 13) + ':00:00.000Z';
        const exists = await GmpSnapshot.findOne({
          slug: rec.key,
          source: value.sourceId,
          observedAt,
          price: value.price
        }).lean();
        if (exists) continue;
        await GmpSnapshot.create({
          slug: rec.key,
          price: value.price,
          percent: value.percent,
          estimatedListingPrice: value.estimatedListingPrice,
          observedAt,
          source: value.sourceId,
          fetchedAt: new Date()
        });
        stats.snapshots += 1;
      }
    }
  }

  timings.writeMs = Date.now() - tWrite;
  stats.timings = timings;
  stats.durationMs = Date.now() - started;
  stats.trigger = trigger;
  logger.info('Scraper refresh finished', {
    records: stats.records,
    inserted: stats.inserted,
    updated: stats.updated,
    gmpRows: stats.gmpRows,
    snapshots: stats.snapshots,
    timings,
    sources: stats.sources.map((s) => ({ id: s.id, ok: s.ok, stale: s.stale, count: s.count }))
  });
  return stats;
}

/**
 * Force a live refresh for a single IPO: bypass the provider cache, re-read the
 * GMP and listing sources, and write only this row. Used by the "refresh this
 * IPO" button so a user never has to wait for the 12-hour background sync.
 */
async function refreshOne(slug, { trigger = 'ipo-detail' } = {}) {
  return refresh({ trigger, force: true, includeListed: true, onlySlug: slug });
}

function mergeListing(current, next) {
  if (!current) return next;
  const out = { ...current };
  if (next.listingPrice != null) out.listingPrice = next.listingPrice;
  if (next.listingGainPercent != null) out.listingGainPercent = next.listingGainPercent;
  if (next.issuePrice != null) out.issuePrice = next.issuePrice;
  if (next.listingDate) out.listingDate = next.listingDate;
  if ((PRIORITY[next.sourceId] || 0) >= (PRIORITY[current.sourceId] || 0)) out.sourceId = next.sourceId;
  return out;
}

async function sourceStatus() {
  const rows = await cache.list();
  return SOURCE_DEFS.map((def) => {
    const entry = rows.find((r) => r.key === 'scraper:' + def.id);
    return {
      id: def.id,
      name: def.name,
      url: def.url,
      configured: true,
      cache: entry || null
    };
  });
}

module.exports = {
  refresh,
  refreshOne,
  sourceStatus,
  SOURCE_DEFS,
  nameScore,
  normName,
  stageByDates,
  median,
  slugify
};
