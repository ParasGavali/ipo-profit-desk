'use strict';

const Broker = require('../models/Broker');
const { brokers: defaults } = require('../config/broker-defaults');
const logger = require('../lib/logger');

async function seed() {
  let created = 0;
  for (const b of defaults) {
    const existing = await Broker.findOne({ id: b.id });
    if (existing) continue;
    await Broker.create(b);
    created += 1;
  }
  if (created) logger.info('Seeded broker configurations', { created });
  return created;
}

async function list({ includeInactive = false } = {}) {
  const filter = includeInactive ? {} : { active: true };
  const rows = await Broker.find(filter).sort({ name: 1 }).lean();
  return rows.map(shape);
}

async function get(id) {
  const row = await Broker.findOne({ id: String(id).toLowerCase() });
  return row ? shape(row) : null;
}

function shape(row) {
  return {
    id: row.id,
    name: row.name,
    sourceUrl: row.sourceUrl,
    verifiedAt: row.verifiedAt,
    notes: row.notes || [],
    delivery: row.delivery,
    active: row.active !== false,
    updatedAt: row.updatedAt
  };
}

/**
 * Validate and update a broker tariff. Only known fields are accepted.
 * Rates are decimal fractions. All amounts are INR.
 */
function validateDelivery(input) {
  const errors = [];
  if (!input || typeof input !== 'object') return { ok: false, errors: ['delivery config is required'] };
  const brokerage = input.brokerage || {};
  if (!['zero', 'flat', 'percent'].includes(brokerage.type)) {
    errors.push('brokerage.type must be zero, flat or percent');
  }
  if (brokerage.type === 'flat' && !(Number(brokerage.amount) >= 0)) {
    errors.push('flat brokerage needs amount >= 0');
  }
  if (brokerage.type === 'percent' && !(Number(brokerage.rate) >= 0)) {
    errors.push('percent brokerage needs rate >= 0');
  }
  const sides = ['buy', 'sell'];
  if (!input.stt || sides.some((s) => !(Number(input.stt[s]) >= 0))) errors.push('stt.buy and stt.sell are required');
  if (!input.exchange || typeof input.exchange !== 'object') errors.push('exchange rates are required');
  else sides.forEach((s) => {});
  if (!(Number(input.sebi) >= 0)) errors.push('sebi rate is required');
  if (!input.stampDuty || !(Number(input.stampDuty.buy) >= 0)) errors.push('stampDuty.buy is required');
  if (!input.dp || !(Number(input.dp.sell) >= 0)) errors.push('dp.sell is required (use 0 if free)');
  const gst = input.gst || {};
  if (!(Number(gst.rate) >= 0)) errors.push('gst.rate is required');

  // Sanity ceilings to catch typo-level mistakes (rates are fractions).
  const maxRate = 0.2;
  const checks = [
    ['stt.buy', input.stt && input.stt.buy],
    ['stt.sell', input.stt && input.stt.sell],
    ['sebi', input.sebi],
    ['stampDuty.buy', input.stampDuty && input.stampDuty.buy],
    ['gst.rate', gst.rate],
    ['exchange.NSE', input.exchange && input.exchange.NSE],
    ['exchange.BSE', input.exchange && input.exchange.BSE]
  ];
  for (const [name, value] of checks) {
    if (value != null && Number(value) > maxRate) errors.push(`${name} looks too large; rates must be decimal fractions (0.001 = 0.1%)`);
  }
  return { ok: errors.length === 0, errors };
}

async function update(id, patch, updatedBy = 'admin') {
  const allowed = ['name', 'sourceUrl', 'verifiedAt', 'notes', 'delivery', 'active'];
  const set = { updatedBy };
  for (const key of allowed) {
    if (patch[key] !== undefined) set[key] = patch[key];
  }
  if (set.delivery) {
    const check = validateDelivery(set.delivery);
    if (!check.ok) {
      const err = new Error('Invalid broker delivery configuration: ' + check.errors.join('; '));
      err.status = 400;
      throw err;
    }
  }
  const row = await Broker.findOneAndUpdate({ id }, { $set: set }, { returnDocument: 'after' });
  if (!row) {
    const err = new Error('Broker not found');
    err.status = 404;
    throw err;
  }
  return shape(row);
}

async function reset(id, updatedBy = 'admin') {
  const def = defaults.find((b) => b.id === id);
  if (!def) {
    const err = new Error('No default configuration for this broker');
    err.status = 404;
    throw err;
  }
  const { _id, createdAt, ...clean } = def;
  const row = await Broker.findOneAndUpdate(
    { id },
    { $set: { ...clean, updatedBy } },
    { returnDocument: 'after', upsert: true }
  );
  return shape(row);
}

module.exports = { seed, list, get, update, reset, validateDelivery, defaults };
