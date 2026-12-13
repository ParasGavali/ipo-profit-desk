'use strict';

/*
 * Central environment configuration.
 * Nothing here is ever sent to the browser except the values explicitly
 * exposed by /api/config/public.
 */
const path = require('node:path');

function bool(value, fallback = false) {
  if (value == null || value === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(String(value).toLowerCase());
}

function int(value, fallback) {
  const n = parseInt(value, 10);
  return Number.isFinite(n) ? n : fallback;
}

const ROOT = path.resolve(__dirname, '..', '..');

const env = {
  root: ROOT,
  nodeEnv: process.env.NODE_ENV || 'development',
  isProd: process.env.NODE_ENV === 'production',
  port: int(process.env.PORT, 3000),
  mongoUri: process.env.MONGODB_URI || '',
  mongoDbName: process.env.MONGODB_DB || 'ipo_profit_desk',

  // Public base URL, used for absolute links and the Android wrapper.
  publicBaseUrl: (process.env.PUBLIC_BASE_URL || '').replace(/\/+$/, ''),

  // Admin and account authentication. Only hashes are stored server-side.
  adminUsername: process.env.ADMIN_USERNAME || 'admin',
  adminPasswordHash: process.env.ADMIN_PASSWORD_HASH || '',
  jwtSecret: process.env.JWT_SECRET || '',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '8h',
  accountTokenExpiresIn: process.env.ACCOUNT_TOKEN_EXPIRES_IN || '30d',

  // Keyless market data providers.
  iposMarketsBaseUrl: (process.env.IPOS_MARKETS_BASE_URL || 'https://ipos.markets').replace(/\/+$/, ''),

  // How many days of listed IPOs appear on the homepage.
  homeListedDays: int(process.env.HOME_LISTED_DAYS, 60),

  // Cache TTLs (milliseconds).
  cache: {
    overview: int(process.env.CACHE_OVERVIEW_MS, 6 * 60 * 60 * 1000),
    issue: int(process.env.CACHE_ISSUE_MS, 6 * 60 * 60 * 1000),
    subscription: int(process.env.CACHE_SUBSCRIPTION_MS, 5 * 60 * 1000),
    gmp: int(process.env.CACHE_GMP_MS, 15 * 60 * 1000),
    listed: int(process.env.CACHE_LISTED_MS, 3 * 60 * 60 * 1000),
    staleMultiplier: Number(process.env.CACHE_STALE_MULTIPLIER || 4)
  },

  httpTimeoutMs: int(process.env.HTTP_TIMEOUT_MS, 15000),
  // On-demand single-IPO refresh must feel instant. The official mirror can be
  // slow, so give it a shorter leash and no retry; a failure is surfaced while
  // the stored, verified values stay on screen.
  refreshTimeoutMs: int(process.env.REFRESH_HTTP_TIMEOUT_MS, 8000),

  // Full data sync: IPO calendar + issue details + GMP + recent listings.
  // The scheduler runs a full sync on this cadence, and startup catches up
  // immediately when the last successful sync is older than the interval.
  // Render free instances sleep, so the stale check on boot is important.
  syncIntervalHours: Math.max(1, int(process.env.SYNC_INTERVAL_HOURS, 12)),
  schedulerEnabled: bool(process.env.ENABLE_SCHEDULER, true),

  corsOrigins: (process.env.CORS_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),

  trustProxy: bool(process.env.TRUST_PROXY, true),
  logLevel: process.env.LOG_LEVEL || 'info'
};

module.exports = env;
