'use strict';

const ProviderCache = require('../models/ProviderCache');
const logger = require('../lib/logger');

/**
 * Cache helpers backed by MongoDB. A cache hit inside TTL is returned without
 * touching the upstream provider. Expired entries can still be served as
 * "stale" if the provider is down, with an explicit stale flag.
 */
async function read(key) {
  const row = await ProviderCache.findOne({ key }).lean();
  if (!row) return null;
  const ageMs = Date.now() - new Date(row.fetchedAt).getTime();
  const expired = row.ttlMs > 0 ? ageMs > row.ttlMs : true;
  return {
    payload: row.payload,
    fetchedAt: row.fetchedAt,
    ageMs,
    ttlMs: row.ttlMs,
    expired,
    lastError: row.lastError,
    lastErrorAt: row.lastErrorAt
  };
}

async function write(key, provider, payload, ttlMs) {
  await ProviderCache.updateOne(
    { key },
    {
      $set: {
        provider,
        payload,
        fetchedAt: new Date(),
        ttlMs,
        lastError: '',
        lastErrorAt: null
      }
    },
    { upsert: true }
  );
}

async function markError(key, provider, message) {
  await ProviderCache.updateOne(
    { key },
    {
      $set: { lastError: message, lastErrorAt: new Date() },
      $setOnInsert: { provider, payload: null, fetchedAt: new Date(0), ttlMs: 0 }
    },
    { upsert: true }
  ).catch((err) => logger.warn('Could not record provider error', { key, error: err.message }));
}

async function bumpHit(key) {
  await ProviderCache.updateOne({ key }, { $inc: { hits: 1 } }).catch(() => {});
}

async function clear(prefix) {
  const filter = prefix ? { key: new RegExp('^' + escapeRegex(prefix)) } : {};
  const res = await ProviderCache.deleteMany(filter);
  return res.deletedCount || 0;
}

function escapeRegex(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Fetch-through helper.
 * fetchFn must resolve to a JSON-serialisable payload.
 * Returns { payload, fetchedAt, stale, fromCache, error }.
 */
async function through(key, provider, ttlMs, fetchFn, { staleMultiplier = 4, force = false } = {}) {
  const cached = await read(key);
  if (cached && !cached.expired && !force) {
    await bumpHit(key);
    return {
      payload: cached.payload,
      fetchedAt: cached.fetchedAt,
      stale: false,
      fromCache: true,
      error: null
    };
  }

  try {
    const payload = await fetchFn();
    await write(key, provider, payload, ttlMs);
    return { payload, fetchedAt: new Date(), stale: false, fromCache: false, error: null };
  } catch (err) {
    await markError(key, provider, err.message);
    if (cached && cached.payload != null) {
      return {
        payload: cached.payload,
        fetchedAt: cached.fetchedAt,
        // Served from a cache entry after a provider failure: always stale.
        stale: true,
        fromCache: true,
        error: err.message
      };
    }
    throw err;
  }
}

async function list() {
  const rows = await ProviderCache.find({}, { payload: 0 }).sort({ fetchedAt: -1 }).lean();
  return rows.map((r) => ({
    key: r.key,
    provider: r.provider,
    fetchedAt: r.fetchedAt,
    ageMs: Date.now() - new Date(r.fetchedAt).getTime(),
    ttlMs: r.ttlMs,
    expired: r.ttlMs > 0 ? Date.now() - new Date(r.fetchedAt).getTime() > r.ttlMs : true,
    lastError: r.lastError,
    lastErrorAt: r.lastErrorAt,
    hits: r.hits
  }));
}

module.exports = { read, write, markError, through, clear, list };
