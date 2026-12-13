import '../calc-engine.js';
import api from '../api.js';
import store from '../store.js';
import {
  esc, icon, money, number, integer, pct, date, alertBox, toast, openModal, closeModal,
  gmpPill, times
} from '../ui.js';

export default async function calculatorView(root, params, isActive) {
  const prefs = store.prefs();
  const C = window.IPOCalc;
  if (!C) {
    root.innerHTML = alertBox('The calculation engine failed to load. Reload the page.', 'danger', 'warning');
    return;
  }

  let brokers = [];
  let ipos = [];
  let selected = null;
  let lastResult = null;
  let touched = false;

  root.innerHTML = `
    <div class="page-head">
      <div>
        <div class="eyebrow">Financial engine</div>
        <h1>IPO profit calculator</h1>
        <p class="sub">Model an IPO allotment or a listing-day purchase. Charges are calculated per side from published broker tariffs, then an estimated tax reserve is applied.</p>
      </div>
      <div class="head-actions">
        <span class="badge live"><span class="dot"></span>14 metrics · full audit trail</span>
      </div>
    </div>

    <div class="calc-layout">
      <form class="card pad" id="calcForm" novalidate>
        <div class="field">
          <label for="ipoSelect">Load an IPO (optional)</label>
          <select class="select" id="ipoSelect"><option value="">Manual entry</option></select>
          <div class="help" id="ipoHint">Selecting an IPO fills the issue price, lot size and GMP when the provider has them.</div>
        </div>

        <div class="row-2" style="display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-top:14px">
          <div class="field">
            <label for="issuePrice">Issue price (₹)</label>
            <input class="input" id="issuePrice" type="number" min="0.01" step="0.01" inputmode="decimal" value="100" required />
          </div>
          <div class="field">
            <label for="lotSize">Lot size (shares)</label>
            <input class="input" id="lotSize" type="number" min="1" step="1" inputmode="numeric" value="${Number(prefs.defaultLotSize) || 100}" required />
          </div>
        </div>

        <div class="field" style="margin-top:14px">
          <label>Quantity</label>
          <div class="seg wide" id="inputMode">
            <button type="button" data-mode="lots" class="on">Lots</button>
            <button type="button" data-mode="quantity">Shares</button>
          </div>
        </div>
        <div class="row-2" style="display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-top:12px">
          <div class="field" id="lotsField">
            <label for="lots">Number of lots</label>
            <input class="input" id="lots" type="number" min="1" step="1" inputmode="numeric" value="1" />
          </div>
          <div class="field" id="qtyField" style="display:none">
            <label for="quantity">Number of shares</label>
            <input class="input" id="quantity" type="number" min="1" step="1" inputmode="numeric" value="100" />
          </div>
          <div class="field">
            <label for="entryType">Entry type</label>
            <select class="select" id="entryType">
              <option value="ipo_allotment" ${prefs.entryType === 'ipo_allotment' ? 'selected' : ''}>IPO allotment</option>
              <option value="market_buy" ${prefs.entryType === 'market_buy' ? 'selected' : ''}>Buy on listing day</option>
            </select>
          </div>
        </div>

        <div class="row-2" style="display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-top:12px">
          <div class="field">
            <label for="broker">Broker</label>
            <select class="select" id="broker"><option value="">Loading brokers…</option></select>
          </div>
          <div class="field">
            <label for="exchange">Exchange</label>
            <select class="select" id="exchange">
              <option value="NSE" ${prefs.exchange === 'NSE' ? 'selected' : ''}>NSE</option>
              <option value="BSE" ${prefs.exchange === 'BSE' ? 'selected' : ''}>BSE</option>
            </select>
          </div>
        </div>
        <div class="help" id="brokerHint" style="margin-top:6px">Charges are estimates based on the broker's published tariff.</div>

        <hr />

        <div class="field">
          <label>Scenario mode</label>
          <div class="seg wide" id="modeTabs">
            <button type="button" data-mode="gain" class="on">Expected gain %</button>
            <button type="button" data-mode="gmp">GMP</button>
            <button type="button" data-mode="target">Target price</button>
          </div>
        </div>

        <div id="gainFields" style="margin-top:12px">
          <div class="field">
            <label for="gainPercent">Expected listing gain (%)</label>
            <div class="input-group">
              <input class="input" id="gainPercent" type="number" step="0.1" inputmode="decimal" value="10" />
              <span class="suffix">%</span>
            </div>
            <div class="help">Positive or negative. This is your assumption, not a prediction.</div>
          </div>
        </div>

        <div id="gmpFields" style="margin-top:12px;display:none">
          <div class="field">
            <label for="gmpPerShare">GMP per share (₹)</label>
            <div class="input-group">
              <input class="input" id="gmpPerShare" type="number" step="0.01" inputmode="decimal" value="0" />
              <span class="suffix">₹</span>
            </div>
            <div class="help" id="gmpHint">Unofficial GMP from the selected IPO, if available. You can override it.</div>
          </div>
        </div>

        <div id="targetFields" style="margin-top:12px;display:none">
          <div class="field">
            <label for="targetPrice">Target selling price (₹)</label>
            <input class="input" id="targetPrice" type="number" min="0.01" step="0.01" inputmode="decimal" value="120" />
          </div>
        </div>

        <div class="field" style="margin-top:14px">
          <label for="taxReserve">Tax reserve (%)</label>
          <div class="input-group">
            <input class="input" id="taxReserve" type="number" min="0" max="60" step="0.1" inputmode="decimal" value="${Number(prefs.taxReservePercent) || 20.8}" />
            <span class="suffix">% of estimated taxable gain</span>
          </div>
          <div class="help">Default 20.8% (STCG 20% + 4% cess on listed equity held under 12 months). This is a reserve estimate, not a final tax liability.</div>
        </div>

        <div class="row" style="margin-top:18px">
          <button class="btn primary" type="submit" id="calcBtn">${icon('calc')} Calculate</button>
          <button class="btn" type="button" id="saveScenario">${icon('star')} Save</button>
          <button class="btn ghost" type="button" id="resetCalc">Reset</button>
        </div>
        <div id="formErrors" style="margin-top:12px"></div>
        <div class="alert info" style="margin-top:14px">
          ${icon('info')}
          <div id="entryNote">An IPO allotment is not a market purchase: buy-side STT, stamp duty and exchange charges are zero. Sell-side delivery charges apply when you sell.</div>
        </div>
      </form>

      <div style="min-width:0">
        <div id="resultArea">
          <div class="card pad"><div class="empty" style="padding:30px 10px"><p>Enter your inputs to see the full profit breakdown.</p></div></div>
        </div>
        <div id="compareArea" style="margin-top:16px"></div>
        <div id="savedArea" style="margin-top:16px"></div>
      </div>
    </div>`;

  const $ = (id) => document.getElementById(id);

  // Load brokers and IPOs in parallel.
  try {
    const [bRes, ipoRes] = await Promise.all([
      api.brokers(),
      api.ipos({ limit: 200, stage: 'all' }).catch(() => ({ items: [] }))
    ]);
    if (!isActive()) return;
    brokers = bRes.brokers || [];
    ipos = ipoRes.items || [];
  } catch (err) {
    toast(err.message, 'error');
  }
  if (!isActive()) return;

  const brokerSel = $('broker');
  brokerSel.innerHTML = brokers.map((b) => `<option value="${esc(b.id)}">${esc(b.name)}</option>`).join('') || '<option value="">No brokers available</option>';
  // Groww is the house default; keep a saved choice when it is still offered.
  if (brokers.some((b) => b.id === prefs.brokerId)) {
    brokerSel.value = prefs.brokerId;
  } else if (brokers.some((b) => b.id === 'groww')) {
    brokerSel.value = 'groww';
  }
  updateBrokerHint();

  const ipoSel = $('ipoSelect');
  const preferred = params.ipo || prefs.lastIpo;
  const grouped = [
    ['Open now', ipos.filter((i) => i.stage === 'open')],
    ['Upcoming', ipos.filter((i) => i.stage === 'upcoming')],
    ['Recently listed', ipos.filter((i) => i.stage === 'listed').slice(0, 30)]
  ];
  ipoSel.innerHTML = '<option value="">Manual entry</option>' + grouped
    .filter(([, list]) => list.length)
    .map(([label, list]) => `<optgroup label="${esc(label)}">${list.map((i) => `<option value="${esc(i.slug)}">${esc(i.name)}</option>`).join('')}</optgroup>`)
    .join('');

  if (preferred && ipos.some((i) => i.slug === preferred)) {
    ipoSel.value = preferred;
    applyIpo(ipos.find((i) => i.slug === preferred));
  } else if (params.ipo) {
    loadIpoBySlug(params.ipo);
  }

  function updateBrokerHint() {
    const b = brokers.find((x) => x.id === brokerSel.value);
    const hint = $('brokerHint');
    if (!hint) return;
    if (!b) { hint.textContent = 'No broker selected.'; return; }
    hint.innerHTML = `${esc(b.name)} · tariff verified ${esc(b.verifiedAt || 'date not recorded')} · <a href="${esc(b.sourceUrl)}" target="_blank" rel="noopener">official charges page</a>`;
  }

  function applyIpo(ipo) {
    if (!ipo) { selected = null; return; }
    selected = ipo;
    const price = ipo.issuePrice != null ? ipo.issuePrice : ipo.priceBandMax;
    if (price != null) $('issuePrice').value = price;
    // Lot sizes are scraped where available, but never invented. If no source
    // publishes one, ask the user to enter it from the offer document.
    const hasLot = ipo.lotSize != null && ipo.lotSize >= 1;
    $('lotSize').value = hasLot ? ipo.lotSize : '';
    $('lotSize').placeholder = hasLot ? '' : 'Enter from offer document';
    if (ipo.gmp && ipo.gmp.price != null) {
      $('gmpPerShare').value = ipo.gmp.price;
      const hint = $('gmpHint');
      if (hint) hint.innerHTML = `Unofficial GMP ${money(ipo.gmp.price)}${ipo.gmp.percent != null ? ' (' + pct(ipo.gmp.percent, { signed: true }) + ')' : ''} from ${esc(ipo.gmp.source || 'IPO Watch, InvestorGain and IPO360')}${ipo.gmp.updatedAt ? ' · ' + esc(date(ipo.gmp.updatedAt)) : ''}. You can override it.`;
    }
    const hint = $('ipoHint');
    if (hint) {
      const parts = [];
      if (ipo.issuePrice == null && ipo.priceBandMax != null) {
        parts.push(`Price band ${esc(ipo.priceBand || '')} used at the upper end. Confirm the final issue price.`);
      }
      if (!hasLot) {
        parts.push('<b>Lot size is not published by the available sources.</b> Enter the lot size from the offer document before calculating.');
      }
      parts.push(`Loaded ${esc(ipo.name)}. <a href="#/ipo/${encodeURIComponent(ipo.slug)}">View issue details</a>`);
      hint.innerHTML = parts.join(' ');
    }
    store.savePrefs({ lastIpo: ipo.slug });
    touched = hasLot;
    if (!hasLot) {
      lastResult = null;
      $('formErrors').innerHTML = '';
      $('resultArea').innerHTML = '<div class="card pad"><div class="empty" style="padding:30px 10px"><p>Enter the lot size from the offer document to calculate this IPO.</p></div></div>';
      $('compareArea').innerHTML = '';
      return;
    }
    run();
  }

  async function loadIpoBySlug(slug) {
    try {
      const full = await api.ipo(slug, false);
      if (!isActive()) return;
      ipos.push(full);
      ipoSel.insertAdjacentHTML('beforeend', `<option value="${esc(full.slug)}">${esc(full.name)}</option>`);
      ipoSel.value = slug;
      applyIpo(full);
    } catch {
      /* manual entry remains available */
    }
  }

  function currentBroker() {
    return brokers.find((b) => b.id === brokerSel.value) || null;
  }

  function getInput() {
    const inputMode = document.querySelector('#inputMode button.on').dataset.mode;
    const mode = document.querySelector('#modeTabs button.on').dataset.mode;
    return {
      issuePrice: parseFloat($('issuePrice').value),
      inputMode,
      lots: inputMode === 'lots' ? parseFloat($('lots').value) : undefined,
      quantity: inputMode === 'quantity' ? parseFloat($('quantity').value) : undefined,
      lotSize: parseFloat($('lotSize').value),
      mode,
      gainPercent: mode === 'gain' ? parseFloat($('gainPercent').value) : undefined,
      gmpPerShare: mode === 'gmp' ? parseFloat($('gmpPerShare').value) : undefined,
      targetPrice: mode === 'target' ? parseFloat($('targetPrice').value) : undefined,
      taxReservePercent: parseFloat($('taxReserve').value),
      exchange: $('exchange').value,
      entryType: $('entryType').value,
      brokerId: brokerSel.value
    };
  }

  function persistPrefs() {
    store.savePrefs({
      brokerId: brokerSel.value,
      taxReservePercent: parseFloat($('taxReserve').value) || 20.8,
      exchange: $('exchange').value,
      entryType: $('entryType').value,
      defaultLotSize: parseInt($('lotSize').value, 10) || 1
    });
  }

  function run() {
    const broker = currentBroker();
    const input = getInput();
    const errors = $('formErrors');

    if (!broker) {
      errors.innerHTML = alertBox('Select a broker to calculate charges.', 'warn', 'warning');
      return;
    }
    const result = C.calculate(input, broker);
    if (!result.ok) {
      lastResult = null;
      if (touched) {
        errors.innerHTML = alertBox(result.errors.map(esc).join('<br/>'), 'warn', 'warning');
      } else {
        errors.innerHTML = '';
      }
      return;
    }
    errors.innerHTML = '';
    lastResult = { input, result, broker };
    renderResult(result, input, broker);
    renderCompare(input, broker);
  }

  function renderResult(r, input, broker) {
    const area = $('resultArea');
    const profitClass = r.netProfit >= 0 ? 'profit' : 'loss';
    area.innerHTML = `
      <div class="card pad">
        <div class="row" style="justify-content:space-between;align-items:flex-start">
          <div>
            <div class="eyebrow" style="color:var(--muted);font-size:10.5px;text-transform:uppercase;letter-spacing:.08em">Net profit after charges & tax reserve</div>
            <div class="${profitClass}" style="font-size:clamp(30px,5vw,42px);font-weight:750;letter-spacing:-.03em;font-variant-numeric:tabular-nums;margin-top:4px">${money(r.netProfit)}</div>
            <div class="row" style="margin-top:4px">
              <span class="${profitClass}" style="font-weight:650">${pct(r.netROI, { signed: true })} net ROI</span>
              <span class="badge">${esc(broker.name)}</span>
              <span class="badge muted">${input.exchange}</span>
              <span class="badge ${input.entryType === 'ipo_allotment' ? 'live' : 'upcoming'}">${input.entryType === 'ipo_allotment' ? 'IPO allotment' : 'Market buy'}</span>
            </div>
          </div>
          <div style="text-align:right">
            <div class="faint" style="font-size:10.5px">Sell price used</div>
            <div style="font-size:19px;font-weight:700">${money(r.sellPrice)}</div>
            <div class="faint" style="font-size:10.5px">${integer(r.shares)} shares · ${number(r.lots, 0)} lot${r.lots === 1 ? '' : 's'}</div>
          </div>
        </div>

        <div class="metric-grid" style="margin-top:18px">
          ${metric('Shares applied', integer(r.shares), `${number(r.lots, 0)} lot${r.lots === 1 ? '' : 's'} × ${integer(input.lotSize)}`)}
          ${metric('Expected sell price', money(r.sellPrice), input.mode === 'gmp' ? 'issue price + GMP' : input.mode === 'target' ? 'your target price' : pct(input.gainPercent, { signed: true }) + ' assumption')}
          ${metric('Investment', money(r.applicationAmount), `${integer(r.shares)} × ${money(r.issuePrice)}`)}
          ${metric('Sale value', money(r.saleValue), `${integer(r.shares)} × ${money(r.sellPrice)}`)}
          ${metric('Gross profit', money(r.grossProfit), pct(r.grossROI, { signed: true }) + ' gross ROI', r.grossProfit >= 0)}
          ${metric('Total charges', money(r.totalCharges), 'buy + sell sides')}
          ${metric('Brokerage', money(r.brokerage), 'delivery, both sides')}
          ${metric('Statutory charges', money(r.statutoryCharges), 'STT, exchange, SEBI, IPFT, stamp')}
          ${metric('GST', money(r.gst), '18% on eligible charges')}
          ${metric('DP / depository', money(r.dpCharges), 'sell side only')}
          ${metric('Net before tax', money(r.netBeforeTax), 'gross − charges')}
          ${metric('Taxable gain (est.)', money(r.taxableGain), 'for reserve calculation')}
          ${metric('Tax reserve', money(r.taxReserve), pct(r.taxReservePercent, { digits: 1 }) + ' reserve')}
          ${metric('Net profit', money(r.netProfit), pct(r.netROI, { signed: true }) + ' net ROI', r.netProfit >= 0, true)}
        </div>

        <details class="breakdown" open>
          <summary>${icon('chevron')} Detailed charge breakdown & rounding</summary>
          <div class="grid cols-2" style="margin-top:12px">
            ${sideTable('Buy side', r.buy)}
            ${sideTable('Sell side', r.sell)}
          </div>
          <table class="charge-table" style="margin-top:14px">
            <tbody>
              <tr><td>Application amount</td><td class="right">${money(r.applicationAmount)}</td></tr>
              <tr><td>Deductible expenses added to cost basis</td><td class="right">${money(r.sell.deductible + (input.entryType === 'market_buy' ? r.buy.deductible : 0))}</td></tr>
              <tr><td>Estimated taxable gain</td><td class="right">${money(r.taxableGain)}</td></tr>
              <tr><td>Tax reserve at ${pct(r.taxReservePercent, { digits: 1 })}</td><td class="right">${money(r.taxReserve)}</td></tr>
              <tr class="total"><td>Net profit</td><td class="right ${profitClass}">${money(r.netProfit)}</td></tr>
            </tbody>
          </table>
        </details>

        <div class="alert warn" style="margin-top:14px">
          ${icon('warning')}
          <div><b>This is an estimate.</b> ${esc(r.disclaimer)}</div>
        </div>

        <div class="row" style="margin-top:12px">
          <span class="faint" style="font-size:10.5px">Charges source: <a href="${esc(broker.sourceUrl)}" target="_blank" rel="noopener">${esc(broker.name)} official tariff</a> · verified ${esc(broker.verifiedAt || 'not recorded')}. Values rounded half-up to 2 decimals.</span>
        </div>
      </div>`;
  }

  function metric(k, v, d, positive, hero) {
    const cls = positive === undefined ? '' : positive ? 'profit' : 'loss';
    return `<div class="metric${hero ? ' hero-metric' : ''}"><div class="k">${esc(k)}</div><div class="v ${cls}">${v}</div><div class="faint" style="font-size:10px">${d}</div></div>`;
  }

  function sideTable(label, side) {
    const rows = side.lines.filter((l) => l.amount !== 0 || ['brokerage', 'stt', 'dp', 'gst'].includes(l.key));
    return `
      <div>
        <div class="row" style="justify-content:space-between">
          <b style="font-size:12.5px">${esc(label)}</b>
          <span class="badge ${side.total === 0 ? 'live' : ''}">${side.waived ? 'Waived on allotment' : money(side.total)}</span>
        </div>
        <table class="charge-table">
          <thead><tr><th>Charge</th><th class="right">Amount</th></tr></thead>
          <tbody>
            ${rows.map((l) => `<tr>
              <td>${esc(l.label)}${l.note ? `<span class="exp">${esc(l.note)}</span>` : `<span class="exp">${esc(l.explanation)}</span>`}</td>
              <td class="right">${money(l.amount)}</td>
            </tr>`).join('')}
            <tr class="total"><td>Total ${esc(label.toLowerCase())}</td><td class="right">${money(side.total)}</td></tr>
          </tbody>
        </table>
      </div>`;
  }

  function renderCompare(input, broker) {
    const customGain = parseFloat($('customGain') ? $('customGain').value : '') || null;
    const gmp = input.gmpPerShare != null ? input.gmpPerShare : (selected && selected.gmp && selected.gmp.price != null ? selected.gmp.price : null);
    const compare = C.compare(input, broker, { points: [5, 10, 15, 20], customGain, gmpPerShare: gmp });
    const area = $('compareArea');
    area.innerHTML = `
      <div class="card pad">
        <div class="row" style="justify-content:space-between">
          <h3 style="font-size:14px">${icon('chart')} Outcome comparison</h3>
          <div class="row" style="gap:6px">
            <input class="input" id="customGain" type="number" step="0.1" placeholder="Custom %" style="width:110px;min-height:32px;padding:5px 9px;font-size:12px" aria-label="Custom gain percent" />
          </div>
        </div>
        ${compare.ok && compare.rows.length ? `
        <div class="table-wrap" style="margin-top:12px;box-shadow:none">
          <table class="data" style="min-width:520px">
            <thead><tr><th>Scenario</th><th class="right">Sell price</th><th class="right">Gross</th><th class="right">Charges</th><th class="right">Tax reserve</th><th class="right">Net</th><th class="right">Net ROI</th></tr></thead>
            <tbody>
              ${compare.rows.map((row) => `<tr>
                <td class="name">${esc(row.label)}</td>
                <td class="right">${money(row.sellPrice)}</td>
                <td class="right">${money(row.grossProfit)}</td>
                <td class="right">${money(row.totalCharges)}</td>
                <td class="right">${money(row.taxReserve)}</td>
                <td class="right ${row.netProfit >= 0 ? 'profit' : 'loss'}">${money(row.netProfit)}</td>
                <td class="right ${row.netROI >= 0 ? 'profit' : 'loss'}">${pct(row.netROI, { signed: true })}</td>
              </tr>`).join('')}
            </tbody>
          </table>
        </div>` : '<p class="faint" style="margin-top:10px;font-size:12px">Enter valid inputs to compare outcomes.</p>'}
        <p class="faint" style="font-size:10.5px;margin-top:10px">Each row uses the same quantity and broker. The GMP row appears only when a GMP value is available or entered.</p>
      </div>`;
    const cg = $('customGain');
    if (cg && customGain != null) cg.value = customGain;
    if (cg) cg.addEventListener('input', () => {
      clearTimeout(cg._t);
      cg._t = setTimeout(() => {
        const brokerNow = currentBroker();
        if (brokerNow) renderCompare(getInput(), brokerNow);
      }, 250);
    });
  }

  function renderSaved() {
    const rows = store.scenarios();
    const area = $('savedArea');
    if (!area) return;
    area.innerHTML = `
      <div class="card pad">
        <div class="row" style="justify-content:space-between">
          <h3 style="font-size:14px">${icon('star')} Saved scenarios</h3>
          ${rows.length ? '<button class="link-btn danger" id="clearSaved" type="button">Clear all</button>' : ''}
        </div>
        ${rows.length ? `
          <div class="table-wrap" style="margin-top:10px;box-shadow:none">
            <table class="data" style="min-width:620px">
              <thead><tr><th>Name</th><th class="right">Invested</th><th class="right">Charges</th><th class="right">Tax reserve</th><th class="right">Net</th><th class="right">Net ROI</th><th></th></tr></thead>
              <tbody>
                ${rows.map((s) => `<tr>
                  <td><div class="name">${esc(s.name)}</div><div class="faint" style="font-size:10px">${esc(date(s.createdAt))} · ${esc(s.brokerName || '')}</div></td>
                  <td class="right">${money(s.summary && s.summary.investment)}</td>
                  <td class="right">${money(s.summary && s.summary.totalCharges)}</td>
                  <td class="right">${money(s.summary && s.summary.taxReserve)}</td>
                  <td class="right ${s.summary && s.summary.netProfit >= 0 ? 'profit' : 'loss'}">${money(s.summary && s.summary.netProfit)}</td>
                  <td class="right ${s.summary && s.summary.netROI >= 0 ? 'profit' : 'loss'}">${pct(s.summary && s.summary.netROI, { signed: true })}</td>
                  <td class="right" style="white-space:nowrap">
                    <button class="link-btn" data-load="${esc(s.id)}" type="button">Load</button>
                    <button class="link-btn danger" data-del="${esc(s.id)}" type="button">Delete</button>
                  </td>
                </tr>`).join('')}
              </tbody>
            </table>
          </div>` : '<p class="faint" style="font-size:12px;margin-top:8px">Save a calculation to compare it with other assumptions later. Scenarios stay in this browser only.</p>'}
      </div>`;

    const clear = $('clearSaved');
    if (clear) clear.addEventListener('click', () => {
      if (confirm('Delete all saved scenarios on this device?')) {
        store.clearScenarios();
        renderSaved();
        toast('Saved scenarios cleared.', 'success');
      }
    });
    area.querySelectorAll('[data-del]').forEach((btn) => btn.addEventListener('click', () => {
      store.deleteScenario(btn.dataset.del);
      renderSaved();
    }));
    area.querySelectorAll('[data-load]').forEach((btn) => btn.addEventListener('click', () => {
      const s = store.scenarios().find((x) => x.id === btn.dataset.load);
      if (!s) return;
      const input = s.input || {};
      $('issuePrice').value = input.issuePrice;
      $('lotSize').value = input.lotSize;
      $('taxReserve').value = input.taxReservePercent;
      $('exchange').value = input.exchange || 'NSE';
      $('entryType').value = input.entryType || 'ipo_allotment';
      brokerSel.value = s.brokerId || brokerSel.value;
      selectSeg('#inputMode', input.inputMode || 'lots');
      selectSeg('#modeTabs', input.mode || 'gain');
      if (input.inputMode === 'quantity') $('quantity').value = input.quantity || input.shares;
      else $('lots').value = input.lots || 1;
      if (input.mode === 'gain') $('gainPercent').value = input.gainPercent;
      if (input.mode === 'gmp') $('gmpPerShare').value = input.gmpPerShare;
      if (input.mode === 'target') $('targetPrice').value = input.targetPrice;
      syncVisibility();
      touched = true;
      run();
      toast('Scenario loaded into the calculator.', 'success');
    }));
  }

  function selectSeg(sel, mode) {
    document.querySelectorAll(sel + ' button').forEach((b) => b.classList.toggle('on', b.dataset.mode === mode));
  }

  function syncVisibility() {
    const inputMode = document.querySelector('#inputMode button.on').dataset.mode;
    $('lotsField').style.display = inputMode === 'lots' ? '' : 'none';
    $('qtyField').style.display = inputMode === 'quantity' ? '' : 'none';
    const mode = document.querySelector('#modeTabs button.on').dataset.mode;
    $('gainFields').style.display = mode === 'gain' ? '' : 'none';
    $('gmpFields').style.display = mode === 'gmp' ? '' : 'none';
    $('targetFields').style.display = mode === 'target' ? '' : 'none';
    const note = $('entryNote');
    if (note) {
      note.textContent = $('entryType').value === 'ipo_allotment'
        ? 'An IPO allotment is not a market purchase: buy-side STT, stamp duty and exchange charges are zero. Sell-side delivery charges apply when you sell.'
        : 'Market-buy mode includes buy-side delivery brokerage, STT, exchange, SEBI, IPFT, stamp duty and GST, just like a normal purchase on the exchange.';
    }
  }

  // Events
  $('inputMode').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-mode]');
    if (!b) return;
    selectSeg('#inputMode', b.dataset.mode);
    if (b.dataset.mode === 'quantity') {
      const lots = parseFloat($('lots').value) || 1;
      const lot = parseFloat($('lotSize').value) || 1;
      $('quantity').value = lots * lot;
    }
    syncVisibility();
    touched = true;
    run();
  });

  $('modeTabs').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-mode]');
    if (!b) return;
    selectSeg('#modeTabs', b.dataset.mode);
    syncVisibility();
    touched = true;
    run();
  });

  ipoSel.addEventListener('change', () => {
    const slug = ipoSel.value;
    if (!slug) {
      selected = null;
      $('ipoHint').textContent = 'Manual entry. Fill the issue price and lot size from the offer document.';
      return;
    }
    const found = ipos.find((i) => i.slug === slug);
    if (found) applyIpo(found);
  });

  brokerSel.addEventListener('change', () => { updateBrokerHint(); persistPrefs(); run(); });
  $('exchange').addEventListener('change', () => { persistPrefs(); run(); });
  $('entryType').addEventListener('change', () => { syncVisibility(); persistPrefs(); run(); });

  const form = $('calcForm');
  form.addEventListener('submit', (e) => { e.preventDefault(); touched = true; persistPrefs(); run(); });
  form.addEventListener('input', () => {
    touched = true;
    clearTimeout(form._t);
    form._t = setTimeout(() => { if (isActive()) { run(); } }, 220);
  });

  $('resetCalc').addEventListener('click', () => {
    if (!confirm('Reset the calculator inputs?')) return;
    $('issuePrice').value = 100;
    $('lotSize').value = 100;
    $('lots').value = 1;
    $('quantity').value = 100;
    $('gainPercent').value = 10;
    $('gmpPerShare').value = 0;
    $('targetPrice').value = 120;
    $('taxReserve').value = 20.8;
    selectSeg('#inputMode', 'lots');
    selectSeg('#modeTabs', 'gain');
    ipoSel.value = '';
    selected = null;
    touched = false;
    syncVisibility();
    $('resultArea').innerHTML = '<div class="card pad"><div class="empty" style="padding:30px 10px"><p>Enter your inputs to see the full profit breakdown.</p></div></div>';
    $('compareArea').innerHTML = '';
    $('formErrors').innerHTML = '';
  });

  $('saveScenario').addEventListener('click', () => {
    if (!lastResult) { touched = true; run(); }
    if (!lastResult) { toast('Fix the input errors before saving.', 'error'); return; }
    const r = lastResult.result;
    const defaultName = `${selected ? selected.name : 'Manual'} · ${lastResult.broker.name} · ${integer(r.shares)} sh`;
    openModal(`
      <div class="field">
        <label for="scanName">Scenario name</label>
        <input class="input" id="scanName" maxlength="80" value="${esc(defaultName)}" />
      </div>
      <div class="grid cols-2" style="margin-top:12px">
        <div class="metric"><div class="k">Net profit</div><div class="v ${r.netProfit >= 0 ? 'profit' : 'loss'}">${money(r.netProfit)}</div></div>
        <div class="metric"><div class="k">Net ROI</div><div class="v ${r.netROI >= 0 ? 'profit' : 'loss'}">${pct(r.netROI, { signed: true })}</div></div>
      </div>
      <div class="row" style="margin-top:16px">
        <button class="btn primary" id="scanSave" type="button">${icon('star')} Save scenario</button>
        <button class="btn ghost" type="button" data-close>Cancel</button>
      </div>`);
    document.querySelector('#modalRoot .modal-head h2').textContent = 'Save scenario';
    const saveBtn = document.getElementById('scanSave');
    saveBtn.addEventListener('click', () => {
      const name = (document.getElementById('scanName').value || defaultName).trim().slice(0, 80);
      store.saveScenario({
        name,
        brokerId: lastResult.broker.id,
        brokerName: lastResult.broker.name,
        input: lastResult.input,
        summary: {
          investment: r.applicationAmount,
          saleValue: r.saleValue,
          grossProfit: r.grossProfit,
          totalCharges: r.totalCharges,
          taxReserve: r.taxReserve,
          netProfit: r.netProfit,
          netROI: r.netROI,
          sellPrice: r.sellPrice,
          shares: r.shares
        }
      });
      closeModal();
      renderSaved();
      toast('Scenario saved on this device.', 'success');
    });
  });

  syncVisibility();
  renderSaved();
  run();
}
