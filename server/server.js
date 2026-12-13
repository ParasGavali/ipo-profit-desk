'use strict';

require('dotenv').config();

const env = require('./config/env');
const app = require('./app');
const db = require('./db/connect');
const logger = require('./lib/logger');
const brokerService = require('./services/broker-service');
const ipoService = require('./services/ipo-service');
const Ipo = require('./models/Ipo');

let server;
let timers = [];

async function bootstrap() {
  try {
    await db.connect();
  } catch (err) {
    logger.error('Startup failed: database connection error', { error: err.message });
    logger.error('Set MONGODB_URI in .env to a MongoDB Atlas connection string, then restart.');
    process.exitCode = 1;
    return;
  }

  await brokerService.seed();

  server = app.listen(env.port, () => {
    logger.info('IPO Profit Desk listening', {
      port: env.port,
      env: env.nodeEnv,
      publicBaseUrl: env.publicBaseUrl || '(same origin)'
    });
  });

  server.on('error', (err) => {
    logger.error('HTTP server error', { error: err.message });
    process.exitCode = 1;
  });

  // Every 12 hours the whole dataset is refreshed: IPO calendar, issue details,
  // GMP from all three sites and recent listing prices. On startup we catch up
  // immediately if the last good sync is older than the interval (important on
  // hosts that sleep idle instances).
  const count = await Ipo.estimatedDocumentCount().catch(() => 0);
  const syncState = await ipoService.syncStatus().catch(() => ({ stale: true, intervalHours: env.syncIntervalHours }));
  if (count === 0 || syncState.stale) {
    logger.info(
      count === 0
        ? 'IPO collection is empty; running initial full data sync in the background'
        : 'Last data sync is stale; catching up in the background',
      { lastSyncAt: syncState.lastRun ? syncState.lastRun.at : null, intervalHours: env.syncIntervalHours }
    );
    ipoService
      .syncAll({ trigger: 'bootstrap', includeHistory: count === 0 })
      .then((r) => logger.info('Startup sync complete', { status: r.lastSync.status, stats: r.stats }))
      .catch((err) => logger.error('Startup sync failed', { error: err.message }));
  }

  if (env.schedulerEnabled) startScheduler();
}

let syncRunning = false;

function startScheduler() {
  const syncMs = env.syncIntervalHours * 60 * 60 * 1000;

  timers.push(
    setInterval(async () => {
      if (syncRunning) {
        logger.warn('Scheduled sync skipped because the previous sync is still running');
        return;
      }
      syncRunning = true;
      try {
        const r = await ipoService.syncAll({ trigger: 'scheduler' });
        logger.info('Scheduled full sync finished', { status: r.lastSync.status, stats: r.stats });
      } catch (err) {
        logger.warn('Scheduled full sync failed', { error: err.message });
      } finally {
        syncRunning = false;
      }
    }, syncMs)
  );

  logger.info('Data sync scheduler enabled', {
    everyHours: env.syncIntervalHours,
    sources: 'IPOS.MARKETS calendar/details, IPO Watch + InvestorGain + IPO360 GMP, listing prices',
    caveat: 'Render free instances sleep. Startup catch-up runs the sync when the service wakes; an external cron can call POST /api/admin/refresh with kind=all.'
  });
}

async function shutdown(signal) {
  logger.info('Shutting down', { signal });
  timers.forEach(clearInterval);
  timers = [];
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
  await db.disconnect().catch(() => {});
  process.exit(0);
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('unhandledRejection', (reason) => {
  logger.error('Unhandled promise rejection', { error: reason instanceof Error ? reason.message : String(reason) });
});
process.on('uncaughtException', (err) => {
  logger.error('Uncaught exception', { error: err.message });
  process.exitCode = 1;
});

bootstrap();

module.exports = { bootstrap };
