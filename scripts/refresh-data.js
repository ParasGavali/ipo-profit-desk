'use strict';

require('dotenv').config();
const db = require('../server/db/connect');
const ipoService = require('../server/services/ipo-service');
const logger = require('../server/lib/logger');

async function main() {
  await db.connect();
  const history = process.argv.includes('--history');
  logger.info('Refreshing calendar', { includeHistory: history });
  const calendar = await ipoService.refreshCalendar({ trigger: 'cli', includeHistory: history });
  logger.info('Calendar refresh done', calendar.stats);

  const gmp = await ipoService.refreshGmp({ trigger: 'cli' });
  logger.info('GMP refresh done', gmp.stats);
  if (gmp.errors.length) logger.warn('GMP notes', { errors: gmp.errors });

  const stats = await ipoService.stats();
  logger.info('Database counts', stats);
  await db.disconnect();
}

main().catch((err) => {
  logger.error('Refresh script failed', { error: err.message });
  process.exit(1);
});
