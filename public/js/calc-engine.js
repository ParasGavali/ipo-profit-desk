/*
 * IPO Profit Desk - shared financial calculation engine.
 * Runs unchanged in the browser (window.IPOCalc) and Node (module.exports).
 *
 * Design rules
 *  - All rates are decimal fractions (0.001 = 0.1%).
 *  - Money is calculated at full precision and rounded half-up to 2 decimals
 *    only when a value is emitted. This keeps intermediate maths stable.
 *  - An IPO application/allotment is NOT a secondary-market purchase:
 *    buy-side STT, stamp duty and exchange charges are therefore zero by default.
 *    A market-buy mode is provided for users modelling a purchase on listing day.
 *  - STT is never deductible from capital gains; GST, brokerage, exchange,
 *    SEBI, IPFT and DP charges are treated as eligible transfer expenses for
 *    the estimated taxable-gain calculation. The tax number is a reserve, not
 *    a final tax liability.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.IPOCalc = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var EPS = 1e-9;

  function round2(n) {
    if (!isFinite(n)) return 0;
    return Math.round((n + (n >= 0 ? EPS : -EPS)) * 100) / 100;
  }

  function round4(n) {
    if (!isFinite(n)) return 0;
    return Math.round((n + (n >= 0 ? 1e-12 : -1e-12)) * 10000) / 10000;
  }

  function clamp(n, min, max) {
    if (typeof min === 'number' && n < min) return min;
    if (typeof max === 'number' && n > max) return max;
    return n;
  }

  function num(v, fallback) {
    var n = typeof v === 'number' ? v : parseFloat(v);
    return isFinite(n) ? n : fallback;
  }

  function isInt(v) {
    return typeof v === 'number' && isFinite(v) && Math.floor(v) === v;
  }

  function brokerageFor(turnover, cfg) {
    if (!cfg || cfg.type === 'zero') return 0;
    if (cfg.type === 'flat') return round2(clamp(num(cfg.amount, 0), cfg.min, cfg.max));
    if (cfg.type === 'percent') {
      var raw = turnover * num(cfg.rate, 0);
      return round2(clamp(raw, cfg.min, cfg.max));
    }
    return 0;
  }

  function getExchangeRate(map, exchange) {
    if (!map) return 0;
    return num(map[exchange], 0);
  }

  /**
   * Build the charge lines for one side of a delivery trade.
   * side: 'buy' | 'sell'
   */
  function sideCharges(side, turnover, broker, exchange, opts) {
    opts = opts || {};
    var d = broker.delivery || {};
    var gstCfg = d.gst || {};
    var buy = side === 'buy';
    var waived = !!opts.waived;

    var brokerage = waived ? 0 : brokerageFor(turnover, d.brokerage);
    var sttRate = buy ? num(d.stt && d.stt.buy, 0) : num(d.stt && d.stt.sell, 0);
    var stt = waived ? 0 : turnover * sttRate;
    var exchRate = getExchangeRate(d.exchange, exchange);
    var exchangeCharge = waived ? 0 : turnover * exchRate;
    var sebiRate = num(d.sebi, 0);
    var sebi = waived ? 0 : turnover * sebiRate;
    var ipftRate = getExchangeRate(d.ipft, exchange);
    var ipft = waived ? 0 : turnover * ipftRate;
    var stampRate = buy ? num(d.stampDuty && d.stampDuty.buy, 0) : num(d.stampDuty && d.stampDuty.sell, 0);
    var stamp = waived ? 0 : turnover * stampRate;

    // DP is charged once per scrip on a delivery sell, never on an IPO application.
    var dpCfg = d.dp || {};
    var dpBase = 0;
    var dpGst = 0;
    if (!buy && !waived && dpCfg.sell != null && dpCfg.sell !== 0) {
      dpBase = num(dpCfg.sell, 0);
      if (dpCfg.gstIncluded) {
        // amount already includes GST - do not add GST again
        dpGst = 0;
      } else if (gstCfg.onDp !== false) {
        dpGst = dpBase * num(gstCfg.rate, 0);
      }
    }

    var gstRate = num(gstCfg.rate, 0);
    var gstBase = 0;
    if (!waived) {
      if (gstCfg.onBrokerage !== false) gstBase += brokerage;
      if (gstCfg.onExchange !== false) gstBase += exchangeCharge;
      if (gstCfg.onSebi !== false) gstBase += sebi;
      if (gstCfg.onIpft !== false) gstBase += ipft;
      if (gstCfg.onStamp === true) gstBase += stamp;
      if (!buy && gstCfg.onDp !== false && !(dpCfg.gstIncluded)) gstBase += dpBase;
    }
    var gst = gstBase * gstRate;

    var lines = [
      line('brokerage', 'Brokerage', brokerage, brokerage, turnover, buy ? 'Buy-side delivery brokerage.' : 'Sell-side delivery brokerage.', waived ? 'Not charged on IPO allotment' : ''),
      line('stt', 'STT', stt, stt, turnover, 'Securities Transaction Tax at ' + pct(sttRate) + ' of ' + side + ' turnover.', waived ? 'No exchange purchase, so no STT on allotment' : ''),
      line('exchange', 'Exchange transaction charge', exchangeCharge, exchangeCharge, turnover, exchange + ' at ' + pct(exchRate) + ' of turnover.', ''),
      line('sebi', 'SEBI turnover fee', sebi, sebi, turnover, 'SEBI fee at ' + pct(sebiRate) + ' of turnover.', ''),
      line('ipft', 'Investor Protection Fund (IPFT)', ipft, ipft, turnover, exchange + ' IPFT at ' + pct(ipftRate) + ' of turnover.', ''),
      line('stampDuty', 'Stamp duty', stamp, stamp, turnover, 'Stamp duty at ' + pct(stampRate) + ' on the buy side only.', waived ? 'Not applicable to an IPO allotment' : ''),
      line('dp', 'DP / depository charge', round2(dpBase), round2(dpBase), 1, 'Per-scrip CDSL/DP charge on a delivery sell.', buy ? 'Sell side only' : ''),
      line('gst', 'GST', round2(gst + dpGst), round2(gst + dpGst), 0, '18% GST on brokerage, exchange, SEBI, IPFT and applicable DP charges.', '')
    ];

    var total = 0;
    lines.forEach(function (l) { total += l.amount; });
    total = round2(total);

    return {
      side: side,
      turnover: round2(turnover),
      waived: waived,
      brokerage: round2(brokerage),
      stt: round2(stt),
      exchange: round2(exchangeCharge),
      sebi: round2(sebi),
      ipft: round2(ipft),
      stampDuty: round2(stamp),
      dp: round2(dpBase),
      dpBase: round2(dpBase),
      gst: round2(gst + dpGst),
      total: total,
      lines: lines,
      // deductible for capital-gain estimation (STT excluded; DP base and GST included)
      deductible: round2(brokerage + exchangeCharge + sebi + ipft + gst + dpBase + dpGst)
    };
  }

  function line(key, label, amount, baseAmount, turnover, explanation, note) {
    return {
      key: key,
      label: label,
      amount: round2(amount),
      base: round2(baseAmount),
      turnover: round2(turnover),
      explanation: explanation,
      note: note || ''
    };
  }

  function pct(rate) {
    var v = rate * 100;
    if (v !== 0 && Math.abs(v) < 0.0001) return v.toExponential(4) + '%';
    return (Math.round(v * 1000000) / 1000000) + '%';
  }

  function validate(input, broker) {
    var errors = [];
    var i = input || {};
    if (!(num(i.issuePrice, 0) > 0)) errors.push('Issue price must be greater than zero.');
    if (!broker || !broker.delivery) errors.push('A valid broker configuration is required.');

    var lotSize = num(i.lotSize, 1);
    if (lotSize < 1 || !isInt(lotSize)) errors.push('Lot size must be a whole number of at least 1.');

    var entryType = i.entryType === 'market_buy' ? 'market_buy' : 'ipo_allotment';
    var shares;
    if (i.inputMode === 'lots') {
      var lots = num(i.lots, NaN);
      if (!isInt(lots) || lots < 1) errors.push('Number of lots must be a whole number of at least 1.');
      else shares = lots * lotSize;
    } else {
      shares = num(i.quantity, NaN);
      if (!isInt(shares) || shares < 1) errors.push('Quantity must be a whole number of at least 1.');
      else if (entryType === 'ipo_allotment' && lotSize > 1 && shares % lotSize !== 0) {
        errors.push('An IPO application quantity must be a multiple of the lot size (' + lotSize + ').');
      }
    }
    if (shares > 10000000) errors.push('Quantity is too large for this calculator (max 1,00,00,000 shares).');

    var mode = i.mode || 'gain';
    if (['gain', 'gmp', 'target'].indexOf(mode) === -1) errors.push('Unknown calculation mode.');
    if (mode === 'gain') {
      var gain = num(i.gainPercent, NaN);
      if (!isFinite(gain) || gain < -99 || gain > 1000) errors.push('Expected listing gain must be between -99% and 1000%.');
    }
    if (mode === 'gmp') {
      if (!isFinite(num(i.gmpPerShare, NaN))) errors.push('GMP per share is required for GMP mode.');
    }
    if (mode === 'target') {
      if (!(num(i.targetPrice, 0) > 0)) errors.push('Target selling price must be greater than zero.');
    }

    var tax = num(i.taxReservePercent, 20.8);
    if (tax < 0 || tax > 60) errors.push('Tax reserve must be between 0% and 60%.');

    var exchange = i.exchange === 'BSE' ? 'BSE' : 'NSE';
    return {
      ok: errors.length === 0,
      errors: errors,
      value: { shares: shares, lotSize: lotSize, entryType: entryType, mode: mode, exchange: exchange, tax: tax }
    };
  }

  function calculate(input, broker) {
    var v = validate(input, broker);
    if (!v.ok) return { ok: false, errors: v.errors };
    var val = v.value;
    var i = input;

    var issuePrice = num(i.issuePrice, 0);
    var sellPrice;
    if (val.mode === 'gain') sellPrice = issuePrice * (1 + num(i.gainPercent, 0) / 100);
    else if (val.mode === 'gmp') sellPrice = issuePrice + num(i.gmpPerShare, 0);
    else sellPrice = num(i.targetPrice, 0);
    sellPrice = round4(sellPrice);
    if (sellPrice <= 0) return { ok: false, errors: ['The calculated selling price is zero or negative. Adjust the inputs.'] };

    var shares = val.shares;
    var lots = shares / val.lotSize;
    var applicationAmount = round2(issuePrice * shares);
    var saleValue = round2(sellPrice * shares);
    var grossProfit = round2(saleValue - applicationAmount);
    var grossROI = applicationAmount > 0 ? (grossProfit / applicationAmount) * 100 : 0;

    var buy = sideCharges('buy', applicationAmount, broker, val.exchange, {
      waived: val.entryType === 'ipo_allotment'
    });
    var sell = sideCharges('sell', saleValue, broker, val.exchange, {});

    var totalCharges = round2(buy.total + sell.total);
    var netBeforeTax = round2(grossProfit - totalCharges);
    var costBasis = round2(applicationAmount + (val.entryType === 'market_buy' ? buy.deductible : 0));
    var taxableGain = Math.max(0, round2(saleValue - costBasis - sell.deductible));
    var taxReserve = round2(taxableGain * (val.tax / 100));
    var netProfit = round2(grossProfit - totalCharges - taxReserve);
    var netROI = applicationAmount > 0 ? (netProfit / applicationAmount) * 100 : 0;

    var statutory = round2(
      buy.stt + buy.exchange + buy.sebi + buy.ipft + buy.stampDuty +
      sell.stt + sell.exchange + sell.sebi + sell.ipft + sell.stampDuty
    );
    var brokerage = round2(buy.brokerage + sell.brokerage);
    var gst = round2(buy.gst + sell.gst);
    var dp = round2(buy.dp + sell.dp);

    return {
      ok: true,
      input: {
        issuePrice: issuePrice,
        lotSize: val.lotSize,
        lots: lots,
        shares: shares,
        mode: val.mode,
        entryType: val.entryType,
        exchange: val.exchange,
        taxReservePercent: val.tax,
        gainPercent: val.mode === 'gain' ? num(i.gainPercent, 0) : null,
        gmpPerShare: val.mode === 'gmp' ? num(i.gmpPerShare, 0) : null
      },
      broker: { id: broker.id, name: broker.name, sourceUrl: broker.sourceUrl, verifiedAt: broker.verifiedAt },
      shares: shares,
      lots: lots,
      issuePrice: issuePrice,
      sellPrice: round2(sellPrice),
      applicationAmount: applicationAmount,
      saleValue: saleValue,
      grossProfit: grossProfit,
      grossROI: round2(grossROI),
      buy: buy,
      sell: sell,
      buyCharges: buy.total,
      sellCharges: sell.total,
      totalCharges: totalCharges,
      brokerage: brokerage,
      statutoryCharges: statutory,
      gst: gst,
      dpCharges: dp,
      netBeforeTax: netBeforeTax,
      costBasis: costBasis,
      taxableGain: taxableGain,
      taxReserve: taxReserve,
      taxReservePercent: val.tax,
      netProfit: netProfit,
      netROI: round2(netROI),
      isProfit: netProfit >= 0,
      disclaimer: 'Estimated figures only. GMP is unofficial and speculative. The tax reserve is not a final tax liability; actual tax depends on your income, holding period and applicable law. Broker contract notes may round individual charges differently.'
    };
  }

  function compare(input, broker, options) {
    options = options || {};
    var points = options.points || [5, 10, 15, 20];
    var rows = [];
    var base = Object.assign({}, input);
    points.forEach(function (g) {
      var r = calculate(Object.assign({}, base, { mode: 'gain', gainPercent: g }), broker);
      if (r.ok) rows.push(scenarioRow(g + '% gain', r));
    });
    if (options.customGain != null && isFinite(num(options.customGain, NaN))) {
      var c = calculate(Object.assign({}, base, { mode: 'gain', gainPercent: num(options.customGain, 0) }), broker);
      if (c.ok) rows.push(scenarioRow('Custom ' + num(options.customGain, 0) + '%', c));
    }
    if (options.gmpPerShare != null && isFinite(num(options.gmpPerShare, NaN))) {
      var g = calculate(Object.assign({}, base, { mode: 'gmp', gmpPerShare: num(options.gmpPerShare, 0) }), broker);
      if (g.ok) rows.push(scenarioRow('GMP ' + num(options.gmpPerShare, 0), g));
    }
    return { ok: true, rows: rows };
  }

  function scenarioRow(label, r) {
    return {
      label: label,
      sellPrice: r.sellPrice,
      grossProfit: r.grossProfit,
      totalCharges: r.totalCharges,
      taxReserve: r.taxReserve,
      netProfit: r.netProfit,
      netROI: r.netROI
    };
  }

  return {
    calculate: calculate,
    compare: compare,
    validate: validate,
    brokerageFor: brokerageFor,
    round2: round2,
    round4: round4
  };
});
