'use strict';

const env = require('../config/env');
const { request } = require('../lib/http');

/*
 * IPOS.MARKETS adapter.
 * Free, public, no-key NSE/BSE data mirror. It republishes official exchange
 * data and SEBI document links. We use it for the calendar, issue details and
 * live subscription snapshots. It is NOT the source of GMP.
 *
 * Attribution: "IPO data via IPOS.MARKETS (official NSE/BSE data)" with link.
 */
const BASE = env.iposMarketsBaseUrl;

async function getJson(path, opts = {}) {
  if (!/^https?:\/\//.test(path)) path = BASE + path;
  const res = await request(path, opts);
  if (res.data == null) throw new Error('Empty response from IPOS.MARKETS: ' + path);
  return res.data;
}

function getOverview() {
  return getJson('/data/overview.json');
}

function getCalendar() {
  return getJson('/data/calendar.json');
}

function getCardsIndex() {
  return getJson('/data/cards_index.json');
}

function getIssue(slug, opts = {}) {
  if (!/^[a-z0-9-]+$/i.test(slug)) throw new Error('Invalid IPO slug');
  return getJson('/data/issue/' + encodeURIComponent(slug) + '.json', opts);
}

function getSubscription(symbolOrSlug, opts = {}) {
  if (!/^[a-z0-9-]+$/i.test(symbolOrSlug)) throw new Error('Invalid symbol');
  return getJson('/api/v1/subscription?symbol=' + encodeURIComponent(symbolOrSlug), opts);
}

function getSubscriptionIndex() {
  return getJson('/api/v1/subscription/index.json');
}

module.exports = {
  name: 'ipos.markets',
  label: 'IPOS.MARKETS',
  baseUrl: BASE,
  attribution: 'IPO data via IPOS.MARKETS (official NSE/BSE data)',
  getOverview,
  getCalendar,
  getCardsIndex,
  getIssue,
  getSubscription,
  getSubscriptionIndex
};
