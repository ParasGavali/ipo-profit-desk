import api from '../api.js';
import { esc, icon, money, number, pct, date, dateTime, timeAgo, alertBox, emptyState, toast, stageBadge, boardLabel } from '../ui.js';

export default async function gmpView(root, params, isActive) {
  root.innerHTML = `
    <div class="page-head">
      <div>
        <div class="eyebrow">Grey market premium</div>
        <h1>GMP tracker</h1>
        <p class="sub">Unofficial grey-market premium merged from IPO Watch, InvestorGain and IPO360. GMP is speculative, unregulated and not a listing guarantee. History is recorded only when a source reports a value.</p>
      </div>
      <div class="head-actions">
        <a class="btn" href="#/calculator">${icon('calc')} Test it in the calculator</a>
      </div>
    </div>
    <div id="gmpAlert"></div>
    <div class="grid cols-4" id="gmpStats" style="margin-top:14px">
      <div class="skeleton" style="height:96px"></div><div class="skeleton" style="height:96px"></div><div class="skeleton" style="height:96px"></div><div class="skeleton" style="height:96px"></div>
    </div>
    <div id="gmpBody" style="margin-top:18px">
      <div class="skeleton" style="height:320px"></div>
    </div>`;

  try {
    const data = await api.gmp();
    if (!isActive()) return;

    const alert = document.getElementById('gmpAlert');
    if (alert) {
      alert.innerHTML = alertBox('<b>Unofficial data.</b> GMP reflects an unregulated grey market and can move sharply or disappear. Never treat it as a guaranteed listing price. Merged from <a href="https://ipowatch.in/ipo-grey-market-premium-latest-ipo-gmp/" target="_blank" rel="noopener">IPO Watch</a>, <a href="https://www.investorgain.com/report/ipo-gmp-live/331/" target="_blank" rel="noopener">InvestorGain</a> and <a href="https://www.ipo360.in/gmp" target="_blank" rel="noopener">IPO360</a>.', 'warn', 'warning');
    }

    const items = data.items || [];
    const statsEl = document.getElementById('gmpStats');
    const withGmp = items.filter((i) => i.gmp && i.gmp.price != null);
    const avg = withGmp.length ? withGmp.reduce((s, i) => s + (i.gmp.percent || 0), 0) / withGmp.length : null;
    const best = withGmp.slice().sort((a, b) => (b.gmp.percent || 0) - (a.gmp.percent || 0))[0];
    const worst = withGmp.slice().sort((a, b) => (a.gmp.percent || 0) - (b.gmp.percent || 0))[0];

    if (statsEl) {
      statsEl.innerHTML = `
        <div class="stat-card"><div class="k">${icon('chart')} Issues with GMP</div><div class="v">${number(withGmp.length, 0)}</div><div class="d">3 public sources merged</div></div>
        <div class="stat-card"><div class="k">${icon('trend')} Average GMP %</div><div class="v ${avg != null && avg >= 0 ? 'profit' : avg != null ? 'loss' : ''}">${avg != null ? pct(avg, { signed: true }) : '—'}</div><div class="d">equal-weighted across issues</div></div>
        <div class="stat-card"><div class="k">${icon('coins')} Top premium</div><div class="v profit" style="font-size:19px">${best ? esc(short(best.name)) : '—'}</div><div class="d">${best ? pct(best.gmp.percent, { signed: true }) : 'no observations'}</div></div>
        <div class="stat-card"><div class="k">${icon('warning')} Weakest</div><div class="v loss" style="font-size:19px">${worst ? esc(short(worst.name)) : '—'}</div><div class="d">${worst ? pct(worst.gmp.percent, { signed: true }) : 'no observations'}</div></div>`;
    }

    const body = document.getElementById('gmpBody');
    if (!body) return;

    if (!items.length) {
      body.innerHTML = emptyState(
        'No GMP observations yet',
        'The three public sources have not returned GMP rows yet, or a sync has not completed. Nothing is fabricated to fill the table. Use the admin panel to run a full sync.'
      );
      return;
    }

    body.innerHTML = `
      <div class="table-wrap">
        <table class="data">
          <thead><tr>
            <th>IPO</th><th>Board</th><th>Stage</th><th class="right">Issue price</th>
            <th class="right">GMP</th><th class="right">GMP %</th><th class="right">Est. listing</th>
            <th>Updated</th><th>Source</th>
          </tr></thead>
          <tbody>
            ${items.map((i) => `
              <tr class="clickable" data-slug="${esc(i.slug)}" tabindex="0">
                <td><div class="name">${esc(i.name)}</div><div class="faint" style="font-size:10.5px">${esc(i.symbol || '')}</div></td>
                <td>${esc(boardLabel(i.board))}</td>
                <td>${stageBadge(i.stage)}</td>
                <td class="right">${i.issuePrice != null ? money(i.issuePrice) : i.priceBand ? esc(i.priceBand) : '—'}</td>
                <td class="right ${i.gmp.price >= 0 ? 'profit' : 'loss'}">${money(i.gmp.price)}</td>
                <td class="right ${i.gmp.percent >= 0 ? 'profit' : 'loss'}">${pct(i.gmp.percent, { signed: true })}</td>
                <td class="right">${money(i.gmp.estimatedListingPrice)}</td>
                <td><span style="font-size:11.5px">${esc(i.gmp.updatedAt ? timeAgo(i.gmp.updatedAt) : '—')}</span>${i.gmp.updatedAt ? `<div class="faint" style="font-size:10px">${esc(dateTime(i.gmp.updatedAt))}</div>` : ''}</td>
                <td>${i.gmp.sourceUrl ? `<a class="badge" href="${esc(i.gmp.sourceUrl)}" target="_blank" rel="noopener">${esc(i.gmp.source || 'Source')} ${icon('external', 'icon')}</a>` : `<span class="faint">${esc(i.gmp.source || '—')}</span>`}</td>
              </tr>`).join('')}
          </tbody>
        </table>
      </div>
      <div class="alert info" style="margin-top:14px">
        ${icon('info')}
        <div>GMP percentages use the observed GMP and the issue price where available. A dash means the provider did not report a value — it is never treated as zero.
        GMP history is stored per observation; visit an IPO detail page to see its recorded history chart.</div>
      </div>`;
  } catch (err) {
    if (!isActive()) return;
    const body = document.getElementById('gmpBody');
    if (body) body.innerHTML = alertBox(`<b>Could not load GMP.</b> ${esc(err.message)}`, 'danger', 'warning');
    toast(err.message, 'error');
  }
}

function short(name) {
  return String(name || '').replace(/\b(limited|ltd)\b/gi, '').trim().slice(0, 22);
}
