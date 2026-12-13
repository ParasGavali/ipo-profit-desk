'use strict';

const crypto = require('node:crypto');
const mongoose = require('mongoose');
const Account = require('../models/Account');
const env = require('../config/env');

const PREF_KEYS = [
  'brokerId', 'taxReservePercent', 'exchange', 'entryType',
  'lastIpo', 'defaultLotSize', 'compact'
];

function configured() {
  return Boolean(env.jwtSecret);
}

/** Deterministic lookup hash: the code is never stored in plaintext. */
function codeHash(code) {
  if (!configured()) {
    const err = new Error('Accounts are not configured. Set JWT_SECRET on the server.');
    err.status = 503;
    throw err;
  }
  return crypto.createHmac('sha256', env.jwtSecret).update('ipo-code:' + String(code)).digest('hex');
}

function validCode(code) {
  return /^\d{4}$/.test(String(code || ''));
}

function sanitizeWatchlist(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const value of list) {
    if (typeof value !== 'string') continue;
    const slug = value.trim().toLowerCase();
    if (!/^[a-z0-9][a-z0-9-]{1,120}$/.test(slug)) continue;
    if (!out.includes(slug)) out.push(slug);
    if (out.length >= 200) break;
  }
  return out;
}

function sanitizeScenarios(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  const seen = new Set();
  for (const row of list) {
    if (!row || typeof row !== 'object') continue;
    const id = typeof row.id === 'string' && row.id ? row.id.slice(0, 80) : '';
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const json = JSON.stringify(row);
    if (json.length > 12000) continue;
    out.push(JSON.parse(json));
    if (out.length >= 50) break;
  }
  return out;
}

function sanitizePrefs(prefs) {
  if (!prefs || typeof prefs !== 'object') return {};
  const out = {};
  for (const key of PREF_KEYS) {
    if (prefs[key] !== undefined) {
      const value = prefs[key];
      if (value === null || ['string', 'number', 'boolean'].includes(typeof value)) {
        if (typeof value === 'string' && value.length > 200) continue;
        out[key] = value;
      }
    }
  }
  return out;
}

function sanitizeData(data) {
  if (!data || typeof data !== 'object') return {};
  return {
    watchlist: sanitizeWatchlist(data.watchlist),
    scenarios: sanitizeScenarios(data.scenarios),
    prefs: sanitizePrefs(data.prefs)
  };
}

function mergeData(existing, incoming) {
  const current = sanitizeData(existing || {});
  const next = sanitizeData(incoming || {});
  const watchlist = sanitizeWatchlist([...next.watchlist, ...current.watchlist]);
  const scenarios = sanitizeScenarios([...next.scenarios, ...current.scenarios]);
  const prefs = { ...current.prefs, ...next.prefs };
  return { watchlist, scenarios, prefs };
}

async function login(code, incoming) {
  if (!configured()) {
    const err = new Error('Accounts are not configured. Set JWT_SECRET on the server.');
    err.status = 503;
    throw err;
  }
  if (!validCode(code)) {
    const err = new Error('Enter a 4-digit account code.');
    err.status = 400;
    throw err;
  }
  const hash = codeHash(code);
  let account = await Account.findOne({ codeHash: hash });
  let created = false;
  if (!account) {
    account = await Account.create({ codeHash: hash, ...mergeData({}, incoming) });
    created = true;
  } else {
    const merged = mergeData(account, incoming);
    account.watchlist = merged.watchlist;
    account.scenarios = merged.scenarios;
    account.prefs = { ...(account.prefs || {}), ...merged.prefs };
    account.lastSeenAt = new Date();
    await account.save();
  }
  return { account, created };
}

async function getById(id) {
  if (!mongoose.isValidObjectId(id)) return null;
  return Account.findById(id);
}

async function update(id, incoming) {
  const account = await getById(id);
  if (!account) return null;
  const merged = mergeData(account, incoming);
  account.watchlist = merged.watchlist;
  account.scenarios = merged.scenarios;
  account.prefs = { ...(account.prefs || {}), ...merged.prefs };
  account.lastSeenAt = new Date();
  await account.save();
  return account;
}

async function count() {
  return Account.estimatedDocumentCount();
}

module.exports = {
  configured,
  validCode,
  codeHash,
  login,
  getById,
  update,
  sanitizeData,
  mergeData,
  count
};
