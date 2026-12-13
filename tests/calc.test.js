'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const calc = require('../public/js/calc-engine.js');
const { brokers } = require('../server/config/broker-defaults.js');

const byId = id => brokers.find(b => b.id === id);

function base(overrides = {}) {
  return Object.assign({
    issuePrice: 100,
    inputMode: 'lots',
    lots: 1,
    lotSize: 100,
    mode: 'gain',
    gainPercent: 20,
    taxReservePercent: 20.8,
    exchange: 'NSE',
    entryType: 'ipo_allotment'
  }, overrides);
}

test('Zerodha IPO 1 lot at 100, listing at 120 - exact breakdown', () => {
  const r = calc.calculate(base(), byId('zerodha'));
  assert.equal(r.ok, true, r.errors && r.errors.join(', '));
  assert.equal(r.shares, 100);
  assert.equal(r.applicationAmount, 10000);
  assert.equal(r.sellPrice, 120);
  assert.equal(r.saleValue, 12000);
  assert.equal(r.grossProfit, 2000);
  assert.equal(r.buyCharges, 0);
  assert.equal(r.sell.brokerage, 0);
  assert.equal(r.sell.stt, 12);
  assert.equal(r.sell.exchange, 0.37);
  assert.equal(r.sell.sebi, 0.01);
  assert.equal(r.sell.dp, 15.34);
  assert.equal(r.sell.gst, 0.07);
  assert.equal(r.sell.total, 27.79);
  assert.equal(r.totalCharges, 27.79);
  assert.equal(r.taxableGain, 1984.21);
  assert.equal(r.taxReserve, 412.72);
  assert.equal(r.netProfit, 1559.49);
  assert.equal(r.netROI, 15.59);
});

test('Groww minimum brokerage and maximum cap are applied', () => {
  const groww = byId('groww');
  const small = calc.calculate(base({ issuePrice: 10, lotSize: 10, lots: 1, gainPercent: 0 }), groww);
  assert.equal(small.ok, true);
  // 10 shares x 10 = 100 turnover -> brokerage floor 5
  assert.equal(small.sell.brokerage, 5);

  const large = calc.calculate(base({ issuePrice: 1000, lotSize: 100, lots: 1, gainPercent: 0 }), groww);
  assert.equal(large.ok, true);
  // 100,000 turnover x 0.1% = 100, capped at 20
  assert.equal(large.sell.brokerage, 20);
});

test('Upstox flat delivery brokerage is charged once on the sell leg', () => {
  const r = calc.calculate(base({ issuePrice: 50, lotSize: 100, lots: 2, gainPercent: 10 }), byId('upstox'));
  assert.equal(r.ok, true);
  assert.equal(r.buy.brokerage, 0);
  assert.equal(r.sell.brokerage, 20);
  assert.equal(r.buyCharges, 0);
});

test('IPO allotment waives buy-side STT, stamp duty and exchange charges', () => {
  const r = calc.calculate(base(), byId('dhan'));
  assert.equal(r.ok, true);
  assert.equal(r.buy.total, 0);
  assert.equal(r.buy.stt, 0);
  assert.equal(r.buy.stampDuty, 0);
  assert.equal(r.buy.exchange, 0);
});

test('Market-buy mode adds buy-side delivery charges', () => {
  const r = calc.calculate(base({
    entryType: 'market_buy',
    issuePrice: 100,
    gainPercent: 10,
    inputMode: 'quantity',
    quantity: 100,
    lotSize: 1
  }), byId('groww'));
  assert.equal(r.ok, true);
  assert.equal(r.buy.brokerage, 10);
  assert.equal(r.buy.stt, 10);
  assert.equal(r.buy.stampDuty, 1.5);
  assert.equal(r.buy.exchange, 0.31);
  assert.equal(r.buy.sebi, 0.01);
  assert.equal(r.buy.gst, 1.86);
  assert.equal(r.buy.total, 23.68);
  assert.ok(r.totalCharges > r.sellCharges);
});

test('GMP mode derives the sell price from issue price plus GMP', () => {
  const r = calc.calculate(base({ mode: 'gmp', gmpPerShare: 15 }), byId('zerodha'));
  assert.equal(r.ok, true);
  assert.equal(r.sellPrice, 115);
  assert.equal(r.saleValue, 11500);
  assert.equal(r.grossProfit, 1500);
});

test('Target-price mode uses the manual selling price', () => {
  const r = calc.calculate(base({ mode: 'target', targetPrice: 137.5 }), byId('zerodha'));
  assert.equal(r.ok, true);
  assert.equal(r.sellPrice, 137.5);
  assert.equal(r.saleValue, 13750);
});

test('Loss scenario produces zero tax reserve and negative net profit', () => {
  const r = calc.calculate(base({ gainPercent: -25 }), byId('zerodha'));
  assert.equal(r.ok, true);
  assert.equal(r.grossProfit, -2500);
  assert.equal(r.taxableGain, 0);
  assert.equal(r.taxReserve, 0);
  assert.ok(r.netProfit < 0);
  assert.ok(r.netROI < 0);
});

test('Tax reserve percentage is configurable and zero is honoured', () => {
  const noTax = calc.calculate(base({ taxReservePercent: 0 }), byId('zerodha'));
  const thirty = calc.calculate(base({ taxReservePercent: 30 }), byId('zerodha'));
  assert.equal(noTax.taxReserve, 0);
  assert.ok(thirty.taxReserve > noTax.taxReserve);
  assert.equal(thirty.taxReserve, 595.26);
});

test('Lot-size validation rejects a quantity that is not a multiple of lot size', () => {
  const r = calc.calculate(base({ inputMode: 'quantity', quantity: 150, lotSize: 100 }), byId('zerodha'));
  assert.equal(r.ok, false);
  assert.match(r.errors.join(' '), /multiple of the lot size/);
});

test('Quantity is accepted in market-buy mode without a lot constraint', () => {
  const r = calc.calculate(base({
    entryType: 'market_buy', inputMode: 'quantity', quantity: 150, lotSize: 100
  }), byId('zerodha'));
  assert.equal(r.ok, true);
  assert.equal(r.shares, 150);
});

test('Scenarios include 5, 10, 15, 20, custom and GMP', () => {
  const c = calc.compare(base(), byId('zerodha'), { customGain: 12.5, gmpPerShare: 18 });
  assert.equal(c.ok, true);
  assert.deepEqual(c.rows.map(r => r.label), ['5% gain', '10% gain', '15% gain', '20% gain', 'Custom 12.5%', 'GMP 18']);
  c.rows.forEach(row => {
    assert.ok(row.netProfit < row.grossProfit);
  });
});

test('Brokerage helper clamps percent rules correctly', () => {
  const cfg = { type: 'percent', rate: 0.001, min: 5, max: 20 };
  assert.equal(calc.brokerageFor(1000, cfg), 5);
  assert.equal(calc.brokerageFor(12000, cfg), 12);
  assert.equal(calc.brokerageFor(999999, cfg), 20);
});

test('Invalid inputs are rejected with useful messages', () => {
  assert.equal(calc.calculate(base({ issuePrice: 0 }), byId('zerodha')).ok, false);
  assert.equal(calc.calculate(base({ lots: 0 }), byId('zerodha')).ok, false);
  assert.equal(calc.calculate(base({ taxReservePercent: 99 }), byId('zerodha')).ok, false);
  assert.equal(calc.calculate(base({ mode: 'gmp', gmpPerShare: null }), byId('zerodha')).ok, false);
  assert.equal(calc.calculate(base(), null).ok, false);
});
