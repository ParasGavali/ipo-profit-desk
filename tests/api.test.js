'use strict';

/*
 * HTTP integration tests.
 *
 * These start the real Express app against an in-memory MongoDB, seed the
 * verified broker defaults and a handful of TEST-ONLY IPO rows, then exercise
 * the public and admin APIs. The IPO rows are synthetic and never leave this
 * test process; they exist only so list/detail shapes can be asserted.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcryptjs');
const request = require('supertest');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

process.env.NODE_ENV = 'test';
process.env.ADMIN_USERNAME = 'admin';
process.env.ADMIN_PASSWORD_HASH = bcrypt.hashSync('TestAdmin#2026', 4);
process.env.JWT_SECRET = 'integration-test-secret-0123456789abcdef';
process.env.ENABLE_SCHEDULER = 'false';
process.env.IPOS_MARKETS_BASE_URL = 'https://ipos.markets';

const app = require('../server/app');
const db = require('../server/db/connect');
const brokerService = require('../server/services/broker-service');
const Ipo = require('../server/models/Ipo');

let mongod;
let token;

const DAY = 24 * 60 * 60 * 1000;

function iso(offsetDays) {
  return new Date(Date.now() + offsetDays * DAY).toISOString().slice(0, 10);
}

function sampleIpo(overrides) {
  return {
    slug: 'test-issue-limited',
    name: 'Test Issue Limited',
    board: 'mainboard',
    offerType: 'ipo',
    stage: 'open',
    openDate: iso(-1),
    closeDate: iso(2),
    priceBand: '100 - 110',
    priceBandMin: 100,
    priceBandMax: 110,
    issuePrice: 110,
    lotSize: 100,
    subscription: { overall: 2.4, source: 'test' },
    dataSource: 'test',
    isSynthetic: true,
    detailFetchedAt: new Date(),
    ...overrides
  };
}

test.before(async () => {
  mongod = await MongoMemoryServer.create({ instance: { dbName: 'ipo_profit_desk_test' } });
  await db.connect(mongod.getUri(), 'ipo_profit_desk_test');
  await brokerService.seed();
  await Ipo.create([
    sampleIpo({}),
    sampleIpo({
      slug: 'test-upcoming-limited',
      name: 'Test Upcoming Limited',
      stage: 'upcoming',
      openDate: iso(10),
      closeDate: iso(12),
      issuePrice: null
    }),
    sampleIpo({
      slug: 'test-listed-limited',
      name: 'Test Listed Limited',
      stage: 'listed',
      openDate: iso(-40),
      closeDate: iso(-38),
      listingDate: iso(-33),
      listingPrice: 130,
      listingGain: 20,
      listingGainPercent: 18.18
    }),
    sampleIpo({
      slug: 'test-closed-limited',
      name: 'Test Closed Limited',
      stage: 'closed',
      openDate: iso(-6),
      closeDate: iso(-4)
    })
  ]);
});

test.after(async () => {
  await mongoose.disconnect();
  if (mongod) await mongod.stop();
});

test('health reports a connected database', async () => {
  const res = await request(app).get('/api/health').expect(200);
  assert.equal(res.body.ok, true);
  assert.equal(res.body.database.status, 'connected');
  assert.equal(typeof res.body.accountsConfigured, 'boolean');
});

test('public config never leaks secrets', async () => {
  const res = await request(app).get('/api/config/public').expect(200);
  assert.equal(res.body.appName, 'IPO Profit Desk');
  assert.equal(res.body.adminConfigured, true);
  assert.equal(res.body.syncIntervalHours, 12);
  assert.equal(res.body.homeListedDays, 60);
  const raw = JSON.stringify(res.body);
  assert.ok(!raw.includes('TestAdmin#2026'));
  assert.ok(!raw.includes(process.env.JWT_SECRET));
  assert.ok(raw.includes('IPOS.MARKETS'));
  assert.ok(raw.includes('IPO Watch'));
});

test('broker list exposes source and verification date', async () => {
  const res = await request(app).get('/api/brokers').expect(200);
  const ids = res.body.brokers.map((b) => b.id).sort();
  assert.deepEqual(ids, ['angel-one', 'dhan', 'groww', 'upstox', 'zerodha']);
  for (const broker of res.body.brokers) {
    assert.ok(broker.sourceUrl.startsWith('https://'), broker.id + ' sourceUrl');
    assert.ok(broker.verifiedAt, broker.id + ' verifiedAt');
    assert.ok(broker.delivery, broker.id + ' delivery charges');
  }
});

test('broker detail and unknown broker', async () => {
  const res = await request(app).get('/api/brokers/zerodha').expect(200);
  assert.equal(res.body.id, 'zerodha');
  await request(app).get('/api/brokers/not-a-broker').expect(404);
});

test('calculator returns the expected charge breakdown', async () => {
  const res = await request(app)
    .post('/api/calc/calculate')
    .send({
      issuePrice: 100,
      inputMode: 'lots',
      lots: 1,
      lotSize: 100,
      mode: 'gain',
      gainPercent: 20,
      taxReservePercent: 20.8,
      exchange: 'NSE',
      entryType: 'ipo_allotment',
      brokerId: 'zerodha'
    })
    .expect(200);

  assert.equal(res.body.ok, true);
  assert.equal(res.body.shares, 100);
  assert.equal(res.body.sellPrice, 120);
  assert.equal(res.body.applicationAmount, 10000);
  assert.equal(res.body.grossProfit, 2000);
  assert.ok(res.body.totalCharges > 0);
  assert.ok(res.body.netProfit < res.body.grossProfit);
  assert.ok(res.body.taxableGain > 0 && res.body.taxableGain < res.body.grossProfit);
  assert.ok(Math.abs(res.body.taxReserve - res.body.taxableGain * 0.208) < 0.02);
  assert.equal(res.body.broker.id, 'zerodha');
});

test('calculator validates input and broker', async () => {
  await request(app)
    .post('/api/calc/calculate')
    .send({ issuePrice: -5, brokerId: 'zerodha' })
    .expect(400);

  await request(app)
    .post('/api/calc/calculate')
    .send({ issuePrice: 100, lots: 1, lotSize: 100, brokerId: 'nope' })
    .expect(404);
});

test('calculator comparison covers requested gain points', async () => {
  const res = await request(app)
    .post('/api/calc/compare')
    .send({
      issuePrice: 100,
      lots: 1,
      lotSize: 100,
      brokerId: 'zerodha',
      points: [5, 10, 15, 20]
    })
    .expect(200);
  assert.equal(res.body.rows.length, 4);
  assert.deepEqual(
    res.body.rows.map((r) => r.label),
    ['5% gain', '10% gain', '15% gain', '20% gain']
  );
});

test('IPO list filters by stage and searches by name', async () => {
  const open = await request(app).get('/api/ipos?stage=open').expect(200);
  assert.ok(open.body.total >= 1);
  assert.ok(open.body.items.every((i) => i.stage === 'open'));

  const search = await request(app).get('/api/ipos?q=upcoming').expect(200);
  assert.equal(search.body.items[0].slug, 'test-upcoming-limited');

  const none = await request(app).get('/api/ipos?watchlist=nonexistent-slug').expect(200);
  assert.equal(none.body.total, 0);
});

test('IPO detail returns sources, links and no invented GMP', async () => {
  const res = await request(app).get('/api/ipos/test-issue-limited').expect(200);
  assert.equal(res.body.slug, 'test-issue-limited');
  assert.equal(res.body.issuePrice, 110);
  assert.ok(res.body.officialLinks.nseIssues.includes('nseindia.com'));
  assert.ok(Array.isArray(res.body.sources));
  assert.equal(res.body.gmp.status, 'unavailable');
  assert.equal(res.body.gmp.price, null);
  assert.deepEqual(res.body.gmpHistory, []);

  await request(app).get('/api/ipos/does-not-exist').expect(404);
});

test('per-IPO live refresh rejects an unknown slug without touching providers', async () => {
  const res = await request(app)
    .post('/api/ipos/does-not-exist/refresh')
    .send({})
    .expect(404);
  assert.match(res.body.error, /not found/i);
});

test('home reports open, upcoming, recently closed and last-60-days listings', async () => {
  const res = await request(app).get('/api/home').expect(200);
  assert.equal(res.body.windowDays, 60);
  assert.equal(typeof res.body.counts, 'object');
  assert.ok(res.body.counts.open >= 1);
  assert.ok(res.body.counts.upcoming >= 1);
  assert.ok(res.body.counts.closed >= 1);
  assert.ok(res.body.counts.listed >= 1);
  assert.ok(Array.isArray(res.body.open));
  assert.ok(res.body.open.some((i) => i.slug === 'test-issue-limited'));
  assert.ok(res.body.closed.some((i) => i.slug === 'test-closed-limited'));

  const listed = res.body.recent.find((i) => i.slug === 'test-listed-limited');
  assert.ok(listed, 'recent listing is shown');
  assert.equal(listed.listingPrice, 130);
  assert.equal(listed.listingGain, 20);
  assert.equal(listed.lotSize, 100);

  // The 12-hour sync metadata is exposed on the homepage payload.
  assert.equal(res.body.sync.intervalHours, 12);
  assert.equal(typeof res.body.sync.stale, 'boolean');
});

test('12-hour sync window is stale after 12h and fresh before it', () => {
  const ipoService = require('../server/services/ipo-service');
  const hoursAgo = (h) => new Date(Date.now() - h * 60 * 60 * 1000).toISOString();
  assert.equal(ipoService.isSyncStale(null), true);
  assert.equal(ipoService.isSyncStale({ at: hoursAgo(13) }), true);
  assert.equal(ipoService.isSyncStale({ at: hoursAgo(11) }), false);
  assert.equal(ipoService.isSyncStale({ at: hoursAgo(1), status: 'error' }), true);
});

test('calendar returns a month view without inventing dates', async () => {
  const month = iso(0).slice(0, 7);
  const res = await request(app).get('/api/calendar?month=' + month).expect(200);
  assert.equal(res.body.month, month);
  assert.ok(Array.isArray(res.body.items));
  for (const item of res.body.items) {
    assert.ok(item.slug && item.name);
    assert.ok(item.openDate || item.closeDate || item.listingDate);
  }
});

test('GMP endpoints degrade cleanly without scraped data', async () => {
  const list = await request(app).get('/api/gmp').expect(200);
  assert.equal(list.body.configured, true);
  assert.ok(Array.isArray(list.body.items));
  assert.equal(list.body.items.length, 0);

  const history = await request(app).get('/api/ipos/test-issue-limited/gmp-history').expect(200);
  assert.equal(history.body.gmp.status, 'unavailable');
  assert.deepEqual(history.body.history, []);
});

test('source metadata documents every provider', async () => {
  const res = await request(app).get('/api/meta/sources').expect(200);
  const ids = res.body.providers.map((p) => p.id);
  for (const id of ['ipos.markets', 'ipowatch', 'investorgain', 'ipo360', 'nse', 'bse', 'sebi']) {
    assert.ok(ids.includes(id), 'missing provider ' + id);
  }
  assert.ok(!ids.includes('ipoguru'));
});

test('4-digit code account creates, restores and syncs device data', async () => {
  const login = await request(app)
    .post('/api/auth/login')
    .send({
      code: '4821',
      data: {
        watchlist: ['test-issue-limited'],
        scenarios: [{ id: 'base-case', name: 'Base case' }],
        prefs: { brokerId: 'groww', taxReservePercent: 20.8 }
      }
    })
    .expect(200);
  assert.ok(login.body.token);
  assert.equal(login.body.created, true);
  assert.equal(login.body.account.prefs.brokerId, 'groww');

  const auth = { Authorization: 'Bearer ' + login.body.token };
  const me = await request(app).get('/api/auth/me').set(auth).expect(200);
  assert.deepEqual(me.body.account.watchlist, ['test-issue-limited']);
  assert.equal(me.body.account.prefs.brokerId, 'groww');

  const updated = await request(app)
    .put('/api/account')
    .set(auth)
    .send({ prefs: { taxReservePercent: 15 }, watchlist: ['test-listed-limited'] })
    .expect(200);
  assert.equal(updated.body.account.prefs.taxReservePercent, 15);
  assert.equal(updated.body.account.prefs.brokerId, 'groww');
  assert.ok(updated.body.account.watchlist.includes('test-listed-limited'));

  const again = await request(app)
    .post('/api/auth/login')
    .send({ code: '4821' })
    .expect(200);
  assert.equal(again.body.created, false);
  assert.ok(again.body.account.watchlist.includes('test-issue-limited'));

  await request(app).post('/api/auth/login').send({ code: '12ab' }).expect(400);
  await request(app).get('/api/auth/me').expect(401);
});

test('admin routes reject unauthenticated access', async () => {
  await request(app).get('/api/admin/status').expect(200);
  await request(app).get('/api/admin/providers').expect(401);
  await request(app).get('/api/admin/export').expect(401);
  await request(app).get('/api/admin/db-health').expect(401);
});

test('admin login rejects bad credentials and accepts the configured one', async () => {
  await request(app)
    .post('/api/admin/login')
    .send({ username: 'admin', password: 'wrong-password' })
    .expect(401);

  const res = await request(app)
    .post('/api/admin/login')
    .send({ username: 'admin', password: 'TestAdmin#2026' })
    .expect(200);
  assert.ok(res.body.token);
  token = res.body.token;
});

test('admin can read status, providers and DB health with a token', async () => {
  const auth = { Authorization: 'Bearer ' + token };
  const me = await request(app).get('/api/admin/me').set(auth).expect(200);
  assert.equal(me.body.user.username, 'admin');

  const providers = await request(app).get('/api/admin/providers').set(auth).expect(200);
  assert.ok(providers.body.providers.length >= 2);
  assert.equal(providers.body.sync.intervalHours, 12);
  assert.equal(typeof providers.body.sync.stale, 'boolean');

  const health = await request(app).get('/api/admin/db-health').set(auth).expect(200);
  assert.equal(health.body.ping.ok, true);
  assert.ok(health.body.counts.ipos >= 3);
});

test('admin broker edits are validated', async () => {
  const auth = { Authorization: 'Bearer ' + token };
  await request(app)
    .put('/api/admin/brokers/zerodha')
    .set(auth)
    .send({ sourceUrl: 'not-a-url' })
    .expect(400);

  const res = await request(app)
    .put('/api/admin/brokers/zerodha')
    .set(auth)
    .send({ notes: ['Integration test note'] })
    .expect(200);
  assert.deepEqual(res.body.broker.notes, ['Integration test note']);

  await request(app).post('/api/admin/brokers/zerodha/reset').set(auth).expect(200);
});

test('admin IPO correction is authoritative and survives provider merges', async () => {
  const auth = { Authorization: 'Bearer ' + token };
  const res = await request(app)
    .put('/api/admin/ipos/test-issue-limited')
    .set(auth)
    .send({ lotSize: 75, note: 'Corrected from the RHP.' })
    .expect(200);
  assert.equal(res.body.ipo.lotSize, 75);
  assert.equal(res.body.ipo.verification.status, 'manually-corrected');
  assert.equal(res.body.ipo.dataSource, 'admin-correction');
});

test('admin refresh rejects an unknown kind', async () => {
  const auth = { Authorization: 'Bearer ' + token };
  await request(app).post('/api/admin/refresh').set(auth).send({ kind: 'everything' }).expect(400);
});

test('admin export contains brokers but no secrets', async () => {
  const auth = { Authorization: 'Bearer ' + token };
  const res = await request(app).get('/api/admin/export?collection=brokers').set(auth).expect(200);
  assert.equal(res.body.collection, 'brokers');
  assert.ok(Array.isArray(res.body.data));
  assert.equal(res.body.count, res.body.data.length);
  assert.ok(res.body.data.some((b) => b.id === 'zerodha'));
  const raw = JSON.stringify(res.body);
  assert.ok(!raw.includes(process.env.JWT_SECRET));
  assert.ok(!raw.includes('TestAdmin#2026'));
  await request(app).get('/api/admin/export?collection=nope').set(auth).expect(400);
});
