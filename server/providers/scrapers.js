'use strict';

/*
 * Keyless market-data scrapers.
 *
 * Sources (all public pages, no API keys):
 *   - ipowatch.in   : GMP + issue details + recent listing prices + performance history
 *   - investorgain  : GMP live table (name, GMP, lot, size, dates, updated time)
 *   - ipo360.in     : GMP live table + recent listing prices/gains
 *
 * Every parser is deliberately defensive: a missing value stays null instead of
 * becoming 0, and a zero that the source really published stays zero. The
 * service layer decides how to merge the sources.
 */

const cheerio = require('cheerio');
const { request } = require('../lib/http');

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const URLS = {
  ipowatchGmp: 'https://ipowatch.in/ipo-grey-market-premium-latest-ipo-gmp/',
  ipowatchPerformance: 'https://ipowatch.in/ipo-performance-tracker',
  investorgainGmp: 'https://www.investorgain.com/report/ipo-gmp-live/331/',
  ipo360Gmp: 'https://www.ipo360.in/gmp',
  ipo360Listed: 'https://www.ipo360.in/past-ipo'
};

const MONTHS = {
  jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5,
  jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11
};

function num(value) {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  const cleaned = String(value).replace(/[₹,%\s]/g, '').replace(/,/g, '');
  if (!cleaned || cleaned === '-' || cleaned === '--' || cleaned === '—') return null;
  const n = parseFloat(cleaned);
  return Number.isFinite(n) ? n : null;
}

function positiveInt(value) {
  const n = num(value);
  if (n == null || n <= 0) return null;
  return Math.round(n);
}

function clean(value) {
  return String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
}

function istParts(date = new Date()) {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  });
  const parts = {};
  for (const p of fmt.formatToParts(date)) {
    if (p.type !== 'literal') parts[p.type] = p.value;
  }
  return parts;
}

function istToday() {
  const p = istParts();
  return `${p.year}-${p.month}-${p.day}`;
}

function isoFromParts(year, monthIdx, day) {
  if (!Number.isFinite(year) || !Number.isFinite(monthIdx) || !Number.isFinite(day)) return '';
  const d = new Date(Date.UTC(year, monthIdx, day));
  if (Number.isNaN(d.getTime())) return '';
  return d.toISOString().slice(0, 10);
}

/** Choose the year that puts a day/month label closest to today. */
function inferYear(monthIdx, day) {
  const today = new Date(istToday() + 'T00:00:00Z');
  let best = today.getUTCFullYear();
  let bestDiff = Infinity;
  for (const candidate of [best - 1, best, best + 1]) {
    const d = new Date(Date.UTC(candidate, monthIdx, day));
    const diff = Math.abs(d.getTime() - today.getTime());
    if (diff < bestDiff) {
      bestDiff = diff;
      best = candidate;
    }
  }
  return best;
}

/** "7 Dec 2026", "17-Dec", "11 Dec" -> YYYY-MM-DD ('' when unparseable). */
function parseDateLabel(value) {
  const text = clean(value);
  if (!text) return '';
  let m = text.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = text.match(/^(\d{1,2})[\s-]+([A-Za-z]{3,})[\s-]+(\d{4})$/);
  if (m) {
    const mon = MONTHS[m[2].slice(0, 3).toLowerCase()];
    if (mon == null) return '';
    return isoFromParts(Number(m[3]), mon, Number(m[1]));
  }
  m = text.match(/^(\d{1,2})[\s-]+([A-Za-z]{3,})$/);
  if (m) {
    const mon = MONTHS[m[2].slice(0, 3).toLowerCase()];
    if (mon == null) return '';
    return isoFromParts(inferYear(mon, Number(m[1])), mon, Number(m[1]));
  }
  return '';
}

/** "17-21 Dec" -> { open: '2026-12-17', close: '2026-12-21' } */
function parseDayRange(value) {
  const m = clean(value).match(/^(\d{1,2})\s*[-–]\s*(\d{1,2})\s+([A-Za-z]{3,})/);
  if (!m) return { open: '', close: '' };
  const mon = MONTHS[m[3].slice(0, 3).toLowerCase()];
  if (mon == null) return { open: '', close: '' };
  const year = inferYear(mon, Number(m[1]));
  return {
    open: isoFromParts(year, mon, Number(m[1])),
    close: isoFromParts(year, mon, Number(m[2]))
  };
}

/** "12-Dec 22:37" -> ISO timestamp (best effort, IST assumed). */
function parseUpdatedAt(value) {
  const text = clean(value);
  const m = text.match(/^(\d{1,2})[\s-]+([A-Za-z]{3,})(?:\s+(\d{1,2}):(\d{2}))?$/);
  if (!m) return '';
  const mon = MONTHS[m[2].slice(0, 3).toLowerCase()];
  if (mon == null) return '';
  const year = inferYear(mon, Number(m[1]));
  const day = String(m[1]).padStart(2, '0');
  const month = String(mon + 1).padStart(2, '0');
  const hour = m[3] ? String(m[3]).padStart(2, '0') : '00';
  const minute = m[4] || '00';
  return `${year}-${month}-${day}T${hour}:${minute}:00+05:30`;
}

function stageFromText(value) {
  const s = clean(value).toLowerCase();
  if (s.includes('open') || s.includes('live')) return 'open';
  if (s.includes('upcoming') || s.includes('forthcoming')) return 'upcoming';
  if (s.includes('closed')) return 'closed';
  if (s.includes('listed')) return 'listed';
  return '';
}

/* ------------------------------------------------------------------ */
/* ipowatch                                                            */
/* ------------------------------------------------------------------ */

function extractBalanced(text, start, openChar, closeChar) {
  let depth = 0;
  let inStr = false;
  let esc = false;
  for (let i = start; i < text.length; i += 1) {
    const c = text[i];
    if (inStr) {
      if (esc) esc = false;
      else if (c === '\\') esc = true;
      else if (c === '"') inStr = false;
    } else if (c === '"') {
      inStr = true;
    } else if (c === openChar) {
      depth += 1;
    } else if (c === closeChar) {
      depth -= 1;
      if (depth === 0) return text.slice(start, i + 1);
    }
  }
  return '';
}

function nextFlightText(html) {
  const chunks = [];
  const re = /self\.__next_f\.push\(\[1,("(?:[^"\\]|\\.)*")\]\)/g;
  let m;
  while ((m = re.exec(html))) {
    try {
      chunks.push(JSON.parse(m[1]));
    } catch {
      /* incomplete chunk */
    }
  }
  return chunks.join('');
}

function parseIpowatchPayload(html) {
  const candidates = [];
  const flight = nextFlightText(html);
  if (flight) candidates.push(flight);
  candidates.push(html.replace(/\\"/g, '"'));

  for (const text of candidates) {
    const marker = text.indexOf('"initialIpos"');
    if (marker === -1) continue;
    const arrStart = text.indexOf('[', marker);
    if (arrStart === -1) continue;
    const raw = extractBalanced(text, arrStart, '[', ']');
    if (!raw) continue;
    for (const attempt of [raw, raw.replace(/\\"/g, '"').replace(/\\\\/g, '\\')]) {
      try {
        const rows = JSON.parse(attempt);
        if (Array.isArray(rows) && rows.length) return rows;
      } catch {
        /* try next */
      }
    }
  }
  return [];
}

function stripIpowatchSlug(slug) {
  return clean(slug)
    .toLowerCase()
    .replace(/\/+$/, '')
    .replace(/-ipo-details$/, '')
    .replace(/-ipo$/, '');
}

function normalizeIpowatchRow(row) {
  if (!row || typeof row !== 'object') return null;
  const name = clean(row.name);
  if (!name) return null;
  const issuePrice = num(row.issuePrice);
  const lotSize = positiveInt(String(row.lotSize || '').replace(/[^\d]/g, ''));
  const listingDate = parseDateLabel(row.listingDate);
  let stage = stageFromText(row.issueStatus);
  if (!stage) {
    const open = parseDateLabel(row.openDate);
    const close = parseDateLabel(row.closeDate);
    if (open && close) {
      const today = istToday();
      stage = today < open ? 'upcoming' : today > close ? 'closed' : 'open';
    }
  }
  if (listingDate && listingDate <= istToday() && ['open', 'upcoming', 'closed'].includes(stage)) {
    stage = 'listed';
  }
  const gmp = num(row.gmp);
  const estimated = num(row.estPrice);
  const premiumPct = num(row.premiumPct);
  return {
    sourceId: 'ipowatch',
    sourceName: 'IPO Watch',
    sourceUrl: URLS.ipowatchGmp,
    slug: stripIpowatchSlug(row.slug),
    name,
    board: /sme|emerge/i.test(String(row.type || '')) ? 'sme' : 'mainboard',
    stage,
    sector: clean(row.sector),
    issuePrice: issuePrice && issuePrice > 0 ? issuePrice : null,
    priceBand: clean(row.priceBand),
    lotSize: lotSize,
    issueSizeCr: num(row.issueSize),
    openDate: parseDateLabel(row.openDate),
    closeDate: parseDateLabel(row.closeDate),
    listingDate,
    gmp,
    gmpPercent: premiumPct,
    estimatedListingPrice: estimated && estimated > 0 ? estimated : null,
    subscription: num(row.subscription),
    updatedAt: ''
  };
}

function parseTableRows($, table) {
  const rows = [];
  $(table).find('tr').each((i, tr) => {
    const cells = [];
    $(tr).find('th,td').each((j, cell) => cells.push(clean($(cell).text())));
    rows.push(cells);
  });
  return rows;
}

function parseIpowatchRecentListings($) {
  const out = [];
  $('table').each((i, table) => {
    const rows = parseTableRows($, table);
    if (!rows.length) return;
    const head = rows[0].join('|').toLowerCase();
    if (!head.includes('list date') || !head.includes('list price')) return;
    rows.slice(1).forEach((cells) => {
      if (cells.length < 5) return;
      const name = clean(cells[0]);
      const listingDate = parseDateLabel(cells[1]);
      const issuePrice = num(cells[2]);
      const listingPrice = num(cells[3]);
      const gainPercent = num(String(cells[5] || cells[4]).replace(/[^\d.+-]/g, ''));
      if (!name) return;
      out.push({
        sourceId: 'ipowatch-listed',
        sourceName: 'IPO Watch listing table',
        sourceUrl: URLS.ipowatchGmp,
        name,
        listingDate,
        issuePrice: issuePrice && issuePrice > 0 ? issuePrice : null,
        listingPrice,
        listingGainPercent: gainPercent,
        updatedAt: ''
      });
    });
  });
  return out;
}

function parseIpowatchPerformance($) {
  const out = [];
  $('table').each((i, table) => {
    const rows = parseTableRows($, table);
    if (!rows.length) return;
    const head = rows[0].join('|').toLowerCase();
    if (!head.includes('ipo price') || !head.includes('listing price')) return;
    rows.slice(1).forEach((cells) => {
      if (cells.length < 4) return;
      const name = clean(cells[0]);
      const issuePrice = num(cells[1]);
      const listingPrice = num(cells[2]);
      const gainPercent = num(String(cells[3]).replace(/[^\d.+-]/g, ''));
      if (!name) return;
      out.push({
        name,
        issuePrice: issuePrice && issuePrice > 0 ? issuePrice : null,
        listingPrice,
        listingGainPercent: gainPercent
      });
    });
  });
  return out;
}

function parseIpowatch(html) {
  const $ = cheerio.load(html);
  const ipos = parseIpowatchPayload(html).map(normalizeIpowatchRow).filter(Boolean);
  return {
    ipos,
    recentListings: parseIpowatchRecentListings($),
    performance: parseIpowatchPerformance($),
    fetchedAt: new Date().toISOString()
  };
}

/* ------------------------------------------------------------------ */
/* investorgain                                                        */
/* ------------------------------------------------------------------ */

function parseInvestorGainName(raw) {
  let name = clean(raw);
  for (let i = 0; i < 4; i += 1) {
    const next = name
      .replace(/\s*(?:NSE\s*SME|BSE\s*SME|SME|IPO|U)\s*$/i, '')
      .trim();
    if (next === name) break;
    name = next;
  }
  return name;
}

function parseInvestorGainGmpCell(raw) {
  const text = clean(raw);
  if (!text || /₹\s*--/.test(text)) return { gmp: null, percent: null };
  const m = text.match(/₹\s*([\d,.]+)/);
  const gmp = m ? num(m[1]) : null;
  const p = text.match(/\(([\d.+-]+)\s*%\)/);
  const percent = p ? num(p[1]) : null;
  return { gmp, percent };
}

function parseInvestorGain(html) {
  const $ = cheerio.load(html);
  const out = [];
  $('table').each((i, table) => {
    const rows = parseTableRows($, table);
    if (!rows.length) return;
    const head = rows[0].join('|').toLowerCase();
    if (!head.includes('gmp') || !head.includes('close') || head.includes('list price')) return;
    rows.slice(1).forEach((cells) => {
      if (cells.length < 11) return;
      const rawName = cells[0];
      const name = parseInvestorGainName(rawName);
      if (!name) return;
      const { gmp, percent } = parseInvestorGainGmpCell(cells[1]);
      const issuePrice = num(cells[4]);
      const sizeCr = num(cells[5]);
      const lotSize = positiveInt(cells[6]);
      const openDate = parseDateLabel(cells[7]);
      const closeDate = parseDateLabel(cells[8]);
      const listingDate = parseDateLabel(cells[10]);
      const updatedAt = parseUpdatedAt(cells[11]);
      const board = /sme/i.test(rawName) ? 'sme' : 'mainboard';
      const today = istToday();
      let stage = '';
      if (openDate && closeDate) {
        stage = today < openDate ? 'upcoming' : today > closeDate ? 'closed' : 'open';
      }
      if (listingDate && listingDate <= today && ['open', 'upcoming', 'closed'].includes(stage)) {
        stage = 'listed';
      }
      out.push({
        sourceId: 'investorgain',
        sourceName: 'InvestorGain',
        sourceUrl: URLS.investorgainGmp,
        name,
        board,
        stage,
        issuePrice: issuePrice && issuePrice > 0 ? issuePrice : null,
        priceBand: issuePrice ? String(issuePrice) : '',
        lotSize,
        issueSizeCr: sizeCr,
        openDate,
        closeDate,
        listingDate,
        gmp,
        gmpPercent: percent,
        estimatedListingPrice: gmp != null && issuePrice ? issuePrice + gmp : null,
        subscription: num(cells[3]),
        updatedAt
      });
    });
  });
  return { rows: out, fetchedAt: new Date().toISOString() };
}

/* ------------------------------------------------------------------ */
/* ipo360                                                             */
/* ------------------------------------------------------------------ */

function parseIpo360Gmp(html) {
  const $ = cheerio.load(html);
  const out = [];
  $('table').each((i, table) => {
    const rows = parseTableRows($, table);
    if (!rows.length) return;
    const head = rows[0].join('|').toLowerCase();
    if (!head.includes('gmp') || !head.includes('listing date')) return;
    rows.slice(1).forEach((cells) => {
      if (cells.length < 6) return;
      const first = clean(cells[0]);
      const m = first.match(/^(.*?)\s+IPO\s+(MB|SME)\b/i);
      const name = clean(m ? m[1] : first.replace(/\s+IPO\b.*$/i, ''));
      if (!name) return;
      const board = m && /sme/i.test(m[2]) ? 'sme' : 'mainboard';
      const band = clean(cells[1]);
      const bandNums = band.match(/[\d,.]+/g) || [];
      const bandPrices = bandNums.map(num).filter((n) => n != null && n > 0);
      const issuePrice = bandPrices.length ? Math.max(...bandPrices) : null;
      const openDate = parseDateLabel(cells[2]);
      const closeDate = parseDateLabel(cells[3]);
      const listingDate = parseDateLabel(cells[4]);
      const gmpText = clean(cells[5]);
      const gmpMatch = gmpText.match(/₹\s*([\d,.]+)/);
      const pctMatch = gmpText.match(/([\d.+-]+)\s*%/);
      const gmp = gmpMatch ? num(gmpMatch[1]) : null;
      const percent = pctMatch ? num(pctMatch[1]) : null;
      const today = istToday();
      let stage = '';
      if (openDate && closeDate) {
        stage = today < openDate ? 'upcoming' : today > closeDate ? 'closed' : 'open';
      }
      if (listingDate && listingDate <= today && ['open', 'upcoming', 'closed'].includes(stage)) {
        stage = 'listed';
      }
      out.push({
        sourceId: 'ipo360',
        sourceName: 'IPO360',
        sourceUrl: URLS.ipo360Gmp,
        name,
        board,
        stage,
        issuePrice,
        priceBand: band,
        lotSize: null,
        issueSizeCr: null,
        openDate,
        closeDate,
        listingDate,
        gmp,
        gmpPercent: percent,
        estimatedListingPrice: gmp != null && issuePrice ? issuePrice + gmp : null,
        subscription: null,
        updatedAt: ''
      });
    });
  });
  return { rows: out, fetchedAt: new Date().toISOString() };
}

function extractIpo360ListedArray(html) {
  const marker = html.indexOf('"gainPct"');
  if (marker === -1) return [];
  let searchFrom = marker;
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const start = html.lastIndexOf('[{"name"', searchFrom);
    if (start === -1) break;
    const raw = extractBalanced(html, start, '[', ']');
    if (raw) {
      try {
        const arr = JSON.parse(raw);
        if (Array.isArray(arr) && arr.length && arr.some((x) => x && x.gainPct !== undefined)) return arr;
      } catch {
        /* try earlier array */
      }
    }
    searchFrom = start - 1;
  }
  return [];
}

function parseIpo360Listed(html) {
  const rows = extractIpo360ListedArray(html);
  const out = [];
  rows.forEach((row) => {
    const name = clean(row.name).replace(/\s+IPO\s*$/i, '');
    if (!name) return;
    const listingDate = parseDateLabel(`${row.date || ''} ${row.year || ''}`);
    const listingPrice = num(String(row.gain || '').replace(/\s*\(.*$/, ''));
    const listingGainPercent = num(row.gainPct);
    out.push({
      sourceId: 'ipo360-listed',
      sourceName: 'IPO360 listing history',
      sourceUrl: URLS.ipo360Listed,
      name,
      board: /sme/i.test(String(row.type || '')) ? 'sme' : 'mainboard',
      listingDate,
      listingPrice,
      listingGainPercent,
      issuePrice: null,
      updatedAt: ''
    });
  });
  return { rows: out, fetchedAt: new Date().toISOString() };
}

/* ------------------------------------------------------------------ */
/* fetch helpers                                                       */
/* ------------------------------------------------------------------ */

/**
 * Fetch a public HTML page.
 * `options` may be a number (timeout in ms, legacy call style) or
 * `{ timeout, retries }`. The on-demand single-IPO refresh passes a short
 * timeout with no retry so the button always answers quickly; a source that
 * does not answer in time falls back to its cached copy, marked stale.
 */
async function fetchHtml(url, options = {}) {
  const opts = typeof options === 'number' ? { timeout: options } : options || {};
  const timeout = opts.timeout || 25000;
  const retries = opts.retries === undefined ? 1 : opts.retries;
  const res = await request(url, {
    timeout,
    retries,
    headers: {
      'user-agent': UA,
      accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'accept-language': 'en-IN,en;q=0.9',
      'cache-control': 'no-cache'
    }
  });
  if (typeof res.data !== 'string') throw new Error('Expected an HTML response from ' + url);
  return res.data;
}

async function fetchIpowatch(opts = {}) {
  return parseIpowatch(await fetchHtml(URLS.ipowatchGmp, { timeout: 25000, ...opts }));
}

async function fetchIpowatchPerformance(opts = {}) {
  const html = await fetchHtml(URLS.ipowatchPerformance, { timeout: 35000, ...opts });
  const $ = cheerio.load(html);
  return { rows: parseIpowatchPerformance($), fetchedAt: new Date().toISOString() };
}

async function fetchInvestorGain(opts = {}) {
  return parseInvestorGain(await fetchHtml(URLS.investorgainGmp, { timeout: 25000, ...opts }));
}

async function fetchIpo360Gmp(opts = {}) {
  return parseIpo360Gmp(await fetchHtml(URLS.ipo360Gmp, { timeout: 25000, ...opts }));
}

async function fetchIpo360Listed(opts = {}) {
  return parseIpo360Listed(await fetchHtml(URLS.ipo360Listed, { timeout: 35000, ...opts }));
}

module.exports = {
  URLS,
  num,
  positiveInt,
  parseDateLabel,
  parseDayRange,
  parseUpdatedAt,
  parseIpowatch,
  parseIpowatchPayload,
  parseIpowatchRecentListings,
  parseIpowatchPerformance,
  parseInvestorGain,
  parseIpo360Gmp,
  parseIpo360Listed,
  stripIpowatchSlug,
  fetchIpowatch,
  fetchIpowatchPerformance,
  fetchInvestorGain,
  fetchIpo360Gmp,
  fetchIpo360Listed
};
