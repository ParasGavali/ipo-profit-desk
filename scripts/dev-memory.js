'use strict';

/*
 * Local development with an in-memory MongoDB.
 * No Atlas account or local MongoDB install required.
 *
 *   npm run dev
 *
 * Data is lost when the process exits. This is for development only.
 */
require('dotenv').config();

async function main() {
  const { MongoMemoryServer } = require('mongodb-memory-server');
  const mongod = await MongoMemoryServer.create({
    instance: { dbName: 'ipo_profit_desk_dev' }
  });
  const uri = mongod.getUri();
  process.env.MONGODB_URI = uri;
  process.env.MONGODB_DB = 'ipo_profit_desk_dev';
  console.log('[dev] In-memory MongoDB started at ' + uri);
  console.log('[dev] Data is ephemeral. Use a real Atlas URI for persistence.');

  const db = require('./../server/db/connect');
  const app = require('./../server/app');
  const env = require('./../server/config/env');
  const brokerService = require('./../server/services/broker-service');
  const ipoService = require('./../server/services/ipo-service');
  const Ipo = require('./../server/models/Ipo');
  const logger = require('./../server/lib/logger');

  await db.connect(uri, 'ipo_profit_desk_dev');
  await brokerService.seed();

  const server = app.listen(env.port, () => {
    logger.info('Dev server ready', { url: 'http://localhost:' + env.port });
  });

  const count = await Ipo.estimatedDocumentCount();
  if (count === 0) {
    logger.info('Seeding IPO data (calendar, GMP and listings)...');
    ipoService
      .syncAll({ trigger: 'dev', includeHistory: true })
      .then((r) => logger.info('Dev IPO data ready', r.stats))
      .catch((err) => logger.error('Dev IPO seed failed', { error: err.message }));
  }

  async function stop() {
    server.close(async () => {
      await db.disconnect();
      await mongod.stop();
      process.exit(0);
    });
  }
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
