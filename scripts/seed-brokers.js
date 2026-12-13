'use strict';

require('dotenv').config();
const db = require('../server/db/connect');
const brokerService = require('../server/services/broker-service');
const logger = require('../server/lib/logger');

async function main() {
  await db.connect();
  const reset = process.argv.includes('--reset');
  if (reset) {
    for (const b of brokerService.defaults) {
      await brokerService.reset(b.id, 'seed-script');
    }
    logger.info('All broker configurations reset to verified defaults', { count: brokerService.defaults.length });
  } else {
    const created = await brokerService.seed();
    logger.info('Broker seed complete', { created });
  }
  await db.disconnect();
}

main().catch((err) => {
  logger.error('Broker seed failed', { error: err.message });
  process.exit(1);
});
