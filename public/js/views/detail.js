import api from '../api.js';
import store from '../store.js';
import {
  esc, icon, money, number, pct, date, dateTime, timeAgo, times, gmpChart,
  alertBox, toast, boardLabel, stageBadge, gmpPill, sourceChip, freshness, initials, emptyState
} from '../ui.js';

export default async function detailView(root, params, isActive) {
  const slug = params.slug;
  if (!slug) { location.hash = '#/ipos'; return; }

  root.innerHTML = `
    <div class="row" style="margin-bottom:14px"><a class="btn sm ghost" href="#/ipos">${icon('arrow')} All IPOs</a></div>
    <div class="skeleton" style="height:120px;border-radius:22px"></div>
    <div class="grid cols-3" style="margin-top:16px">
      <div class="skeleton sk-card"></div><div class="skeleton sk-card"></div><div class="skeleton sk-card"></div>
    </div>`;

  let ipo;
  try {
    ipo = await api.ipo(slug, false);
  } catch (err) {
    if (!isActive()) return;
    root.innerHTML = `<div class="row" style="margin-bottom:14px"><a class="btn sm ghost" href="#/ipos">${icon('arrow')} All IPOs</a></div>` +
      alertBox(`<b>Could not load this IPO.</b> ${esc(err.message)}`, 'danger', 'warning');
    toast(err.message, 'error');
    return;
  }
  if (!isActive()) return;

  const watched = store.isWatched(slug);
  const listingGain = ipo.listingGain != null
    ? ipo.listingGain
    : ipo.listingPrice != null && ipo.issuePrice != null
      ? Math.round((ipo.listingPrice - ipo.issuePrice) * 100) / 100
      : null;
  const facts = [
    ['Issue price', ipo.issuePrice != null ? money(ipo.issuePrice) : ipo.priceBand ? esc(ipo.priceBand) : 'Not published', ipo.priceBand ? esc(ipo.priceBand) : ''],
    ...(ipo.listingPrice != null ? [['Listing price', money(ipo.listingPrice), listingGain != null ? 'gain ' + money(listingGain) : 'published listing price']] : []),
    ['Lot size', ipo.lotSize != null ? number(ipo.lotSize, 0) : 'Enter manually', ipo.lotSize != null ? 'shares per lot' : 'not in provider data'],
    ['Issue size', ipo.issueSizeCr != null ? `₹${number(ipo.issueSizeCr, 2)} Cr` : '—', ''],
    ['Subscription', ipo.subscription && ipo.subscription.overall != null ? times(ipo.subscription.overall) : '—', ipo.subscription && ipo.subscription.asOf ? 'as of ' + timeAgo(ipo.subscription.asOf) : ''],
    ['Bidding', `${date(ipo.openDate)} → ${date(ipo.closeDate)}`, ipo.stage === 'open' ? 'closes ' + timeAgo(ipo.closeDate + 'T23:59:59') : ''],
    ['Listing', ipo.listingDate ? date(ipo.listingDate) : '—', ipo.listingGainPercent != null ? 'gain ' + pct(ipo.listingGainPercent, { signed: true }) : ''],
    ['GMP', ipo.gmp && ipo.gmp.price != null ? money(ipo.gmp.price) : 'Unavailable', ipo.gmp && ipo.gmp.updatedAt ? timeAgo(ipo.gmp.updatedAt) : 'unofficial'],
    ['Board', boardLabel(ipo.board), esc(ipo.offerType ? ipo.offerType.toUpperCase() : 'IPO')]
  ];

  root.innerHTML = `
    <div class="row" style="margin-bottom:14px">
      <a class="btn sm ghost" href="#/ipos">${icon('arrow')} All IPOs</a>
      <span class="spacer"></span>
      ${ipo.dataSource === 'admin-correction' ? '<span class="badge gold">Manually corrected</span>' : ''}
      <span class="badge muted">${esc(ipo.dataSource || 'source')}</span>
    </div>

    <div class="detail-head">
      <div class="detail-title">
        <div class="logo" aria-hidden="true">${esc(initials(ipo.name))}</div>
        <div>
          <h1>${esc(ipo.name)}</h1>
          <div class="sub">
            ${stageBadge(ipo.stage)}
            <span class="badge">${esc(boardLabel(ipo.board))}</span>
            ${ipo.symbol ? `<span class="badge muted">NSE ${esc(ipo.symbol)}</span>` : ''}
            ${ipo.isin ? `<span class="badge muted">ISIN ${esc(ipo.isin)}</span>` : ''}
            ${ipo.verification ? `<span class="badge ${ipo.verification.status === 'cross-checked' ? 'live' : 'muted'}">${esc(verificationLabel(ipo.verification.status))}</span>` : ''}
          </div>
        </div>
      </div>
      <div class="head-actions">
        <button class="btn" id="watchBtn" type="button">${icon('star')} ${watched ? 'Watching' : 'Watch'}</button>
        <a class="btn primary" href="#/calculator?ipo=${encodeURIComponent(ipo.slug)}">${icon('calc')} Calculate</a>
        <button class="btn ghost" id="refreshIpo" type="button" title="Refresh this IPO now — GMP, subscription, listing price and gain">${icon('refresh')}</button>
      </div>
    </div>

    <div class="facts" style="margin-top:20px">
      ${facts.map(([k, v, d]) => `<div><div class="k">${esc(k)}</div><div class="v">${v}${d ? `<br/><small>${d}</small>` : ''}</div></div>`).join('')}
    </div>

    <div class="detail-grid" style="margin-top:16px">
      <div style="display:flex;flex-direction:column;gap:16px;min-width:0">
        <section class="panel">
          <h3>${icon('info')} Issue overview</h3>
          <dl class="kv">
            <dt>Board / segment</dt><dd>${esc(boardLabel(ipo.board))} · ${esc(ipo.offerType ? ipo.offerType.toUpperCase() : 'IPO')}</dd>
            <dt>Price band</dt><dd>${ipo.priceBand ? esc(ipo.priceBand) : ipo.issuePrice != null ? money(ipo.issuePrice) : '—'}</dd>
            <dt>Issue price</dt><dd>${money(ipo.issuePrice)}</dd>
            <dt>Lot size</dt><dd>${ipo.lotSize != null ? number(ipo.lotSize, 0) + ' shares' : 'Not published by provider'}</dd>
            <dt>Issue size</dt><dd>${ipo.issueSizeCr != null ? `₹${number(ipo.issueSizeCr, 2)} Cr` : ipo.issueSizeDesc ? esc(ipo.issueSizeDesc) : '—'}</dd>
            <dt>Face value</dt><dd>${ipo.faceValue != null ? money(ipo.faceValue) : '—'}</dd>
            <dt>Registrar</dt><dd>${esc(ipo.registrar || '—')}</dd>
            <dt>Lead managers</dt><dd style="max-width:60%;text-align:right">${esc(ipo.leadManagers || '—')}</dd>
            <dt>Allotment date</dt><dd>${date(ipo.allotmentDate)}</dd>
            <dt>Sector</dt><dd>${esc(ipo.sector || '—')}</dd>
          </dl>
          ${ipo.sector ? `<div class="row" style="margin-top:12px"><span class="badge">${esc(ipo.sector)}</span></div>` : ''}
        </section>

        <section class="panel" id="subPanel">
          ${subscriptionHTML(ipo)}
        </section>

        <section class="panel">
          <h3>${icon('trend')} Listing performance</h3>
          <dl class="kv">
            <dt>Issue price</dt><dd>${money(ipo.issuePrice)}</dd>
            <dt>Listing date</dt><dd>${date(ipo.listingDate)}</dd>
            <dt>Listing price</dt><dd>${ipo.listingPrice != null ? money(ipo.listingPrice) : 'Not published'}</dd>
            <dt>Listing gain</dt><dd class="${listingGain != null && listingGain < 0 ? 'loss' : 'profit'}">${listingGain != null ? money(listingGain) : '—'}${ipo.listingGainPercent != null ? ' · ' + pct(ipo.listingGainPercent, { signed: true }) : ''}</dd>
            <dt>Current market price</dt><dd>${money(ipo.cmp)}</dd>
            <dt>CMP gain vs issue</dt><dd class="${ipo.cmpGainPercent >= 0 ? 'profit' : 'loss'}">${pct(ipo.cmpGainPercent, { signed: true })}</dd>
          </dl>
          <p class="faint" style="font-size:11px;margin-top:10px">Listing prices and gains are public post-listing observations from IPO Watch and IPO360. They are not live quotes and should not be used as a price target.</p>
        </section>
      </div>

      <div style="display:flex;flex-direction:column;gap:16px;min-width:0">
        <section class="panel">
          <h3>${icon('coins')} Grey market premium</h3>
          ${gmpHTML(ipo)}
        </section>

        <section class="panel">
          <h3>${icon('shield')} Verification</h3>
          <div class="alert ${ipo.verification && ipo.verification.status === 'cross-checked' ? 'info' : 'warn'}" style="margin-bottom:12px">
            ${icon(ipo.verification && ipo.verification.status === 'cross-checked' ? 'shield' : 'warning')}
            <div>
              <b>${esc(verificationLabel(ipo.verification && ipo.verification.status))}</b><br/>
              ${esc((ipo.verification && ipo.verification.notes) || 'Verify all figures on official sources.')}
            </div>
          </div>
          ${(ipo.dataWarnings && ipo.dataWarnings.length)
            ? `<div class="alert warn" style="margin-bottom:12px">
                ${icon('warning')}
                <div>
                  <b>Data-quality note</b>
                  <ul style="margin:6px 0 0 18px">
                    ${ipo.dataWarnings.map((w) => `<li>${esc(w)}</li>`).join('')}
                  </ul>
                </div>
              </div>`
            : ''}
          <div class="doc-list">
            ${ipo.officialLinks && ipo.officialLinks.nseQuote ? docLink('NSE quote page', ipo.officialLinks.nseQuote) : ''}
            ${ipo.officialLinks && ipo.officialLinks.nseIssues ? docLink('NSE IPO calendar', ipo.officialLinks.nseIssues) : ''}
            ${ipo.officialLinks && ipo.officialLinks.bseIssues ? docLink('BSE public issues', ipo.officialLinks.bseIssues) : ''}
            ${ipo.documents && ipo.documents.sebi ? docLink('SEBI filing', ipo.documents.sebi) : ''}
            ${ipo.documents && ipo.documents.rhp ? docLink('Red Herring Prospectus', ipo.documents.rhp) : ''}
            ${ipo.documents && ipo.documents.prospectus ? docLink('Prospectus', ipo.documents.prospectus) : ''}
          </div>
          <div class="row" style="gap:6px;margin-top:12px">
            ${(ipo.sources || []).map((s) => sourceChip(s.name, s.url, s.official)).join('')}
          </div>
        </section>

        <section class="panel">
          <h3>${icon('clock')} Data freshness</h3>
          <div class="kv">
            <dt>Source updated</dt><dd>${esc(dateTime(ipo.sourceUpdatedAt))}</dd>
            <dt>Detail fetched</dt><dd>${esc(dateTime(ipo.detailFetchedAt))}</dd>
            <dt>Subscription as of</dt><dd>${esc(dateTime(ipo.subscription && ipo.subscription.asOf))}</dd>
            <dt>GMP updated</dt><dd>${esc(ipo.gmp && ipo.gmp.updatedAt ? dateTime(ipo.gmp.updatedAt) : 'Not available')}</dd>
          </div>
        </section>
      </div>
    </div>

    <div class="alert info" style="margin-top:18px">
      ${icon('info')}
      <div><b>Not investment advice.</b> Issue details, subscription and listing data are cached from public sources. GMP is unofficial and speculative. Tax figures in the calculator are a reserve estimate, not a final liability. Confirm every detail with NSE, BSE, SEBI and your broker before applying.</div>
    </div>`;

  const watchBtn = document.getElementById('watchBtn');
  if (watchBtn) watchBtn.addEventListener('click', () => {
    const now = store.toggleWatch(ipo.slug);
    watchBtn.innerHTML = `${icon('star')} ${now ? 'Watching' : 'Watch'}`;
    watchBtn.classList.toggle('profit', now);
    toast(now ? 'Added to your watchlist on this device.' : 'Removed from your watchlist.', 'success');
  });
  if (watched && watchBtn) watchBtn.classList.add('profit');

  const refreshBtn = document.getElementById('refreshIpo');
  if (refreshBtn) refreshBtn.addEventListener('click', async () => {
    refreshBtn.disabled = true;
    refreshBtn.innerHTML = icon('refresh') + ' …';
    try {
      // Force a live pull for this issue only: GMP, subscription, listing
      // price and gain, plus the official issue detail. This is independent
      // of the 12-hour background sync.
      const res = await api.refreshIpo(slug);
      if (!isActive()) return;
      const parts = [];
      if (res.refreshed && res.refreshed.listing) parts.push('listing');
      if (res.refreshed && res.refreshed.gmp) parts.push('GMP');
      if (res.refreshed && res.refreshed.subscription) parts.push('subscription');
      if (res.refreshed && res.refreshed.detail) parts.push('issue details');
      if (parts.length) {
        toast('Live update: ' + parts.join(', ') + ' refreshed.', 'success');
      } else {
        toast('No newer source data was available for this IPO.', 'info');
      }
      if (res.errors && res.errors.length) {
        toast('Some sources were unavailable; showing the latest verified values.', 'info', 5200);
      }
      detailView(root, params, isActive);
    } catch (err) {
      toast(err.message, 'error');
      refreshBtn.disabled = false;
      refreshBtn.innerHTML = icon('refresh');
    }
  });

  const subRefresh = document.getElementById('subRefresh');
  if (subRefresh) subRefresh.addEventListener('click', async () => {
    subRefresh.disabled = true;
    subRefresh.innerHTML = icon('refresh') + ' Refreshing…';
    try {
      const sub = await api.subscription(slug, true);
      if (!isActive()) return;
      const panel = document.getElementById('subPanel');
      if (panel) panel.innerHTML = subscriptionHTML({ ...ipo, subscription: subToIpoSub(sub) });
      toast('Subscription refreshed.', 'success');
      detailView(root, params, isActive);
    } catch (err) {
      toast(err.message, 'error');
      subRefresh.disabled = false;
      subRefresh.innerHTML = icon('refresh') + ' Refresh';
    }
  });
}

function subToIpoSub(sub) {
  return {
    overall: sub.overall,
    qib: sub.qib,
    nii: sub.nii,
    retail: sub.retail,
    employee: sub.employee,
    asOf: sub.asOf,
    final: sub.final,
    source: sub.source
  };
}

function verificationLabel(status) {
  return {
    'cross-checked': 'Cross-checked sources',
    'source-linked': 'Source-linked',
    'manually-corrected': 'Manually corrected',
    unverified: 'Unverified'
  }[status] || 'Unverified';
}

function docLink(label, url) {
  return `<a class="doc-link" href="${esc(url)}" target="_blank" rel="noopener"><span style="color:var(--fg);font-size:12.5px">${esc(label)}</span><span>Open ${icon('external')}</span></a>`;
}

function subscriptionHTML(ipo) {
  const s = ipo.subscription || {};
  const rows = [
    ['QIB', s.qib],
    ['NII', s.nii],
    ['Retail', s.retail],
    ['Employee', s.employee]
  ];
  const max = Math.max(1, ...rows.map(([, v]) => (typeof v === 'number' ? v : 0)));
  return `
    <div class="row" style="justify-content:space-between">
      <h3>${icon('users')} Subscription</h3>
      <button class="btn sm ghost" id="subRefresh" type="button">${icon('refresh')} Refresh</button>
    </div>
    <div class="row" style="margin:10px 0 16px">
      <span class="v" style="font-size:30px;font-weight:750;font-variant-numeric:tabular-nums">${times(s.overall)}</span>
      <span class="badge ${s.final ? 'live' : 'open'}">${s.final ? 'Final' : 'Live / latest'}</span>
      ${s.source ? `<span class="badge muted">${esc(s.source)}</span>` : ''}
    </div>
    <div style="display:flex;flex-direction:column;gap:11px">
      ${rows.map(([k, v]) => {
        const width = typeof v === 'number' ? Math.min(100, (v / max) * 100) : 0;
        return `<div class="sub-row">
          <span class="k">${esc(k)}</span>
          <span class="meter"><i style="width:${width.toFixed(1)}%"></i></span>
          <span class="v">${times(v)}</span>
        </div>`;
      }).join('')}
    </div>
    <p class="faint" style="font-size:10.5px;margin-top:12px">
      ${s.asOf ? 'As of ' + esc(dateTime(s.asOf)) + '. ' : ''}Category availability depends on the issue. “—” means not reported, not zero.
    </p>`;
}

function gmpHTML(ipo) {
  const g = ipo.gmp || {};
  if (!g || g.price == null) {
    return alertBox(
      '<b>No GMP observation available.</b> IPO Watch, InvestorGain and IPO360 have not published a premium for this issue, or the data has not been refreshed yet. GMP is never fabricated.',
      'info', 'info'
    ) + (ipo.gmpHistory && ipo.gmpHistory.length ? gmpChart(ipo.gmpHistory) : '');
  }
  const sources = Array.isArray(g.sources) ? g.sources.filter((s) => s && s.price != null) : [];
  return `
    <div class="row" style="justify-content:space-between;align-items:flex-start">
      <div>
        <div class="gmp-big ${g.price < 0 ? 'loss' : 'warn'}">${money(g.price)}</div>
        <div class="row" style="margin-top:4px">
          <span class="${g.percent >= 0 ? 'profit' : 'loss'}" style="font-weight:650">${pct(g.percent, { signed: true })}</span>
          <span class="badge gold">Unofficial</span>
        </div>
      </div>
      <div style="text-align:right">
        <div class="faint" style="font-size:10.5px">Est. listing</div>
        <div style="font-weight:650">${money(g.estimatedListingPrice)}</div>
        <div class="faint" style="font-size:10.5px;margin-top:4px">${esc(g.updatedAtLabel || timeAgo(g.updatedAt))}</div>
      </div>
    </div>
    ${sources.length ? `<div class="table-wrap" style="margin-top:12px"><table class="data mini">
      <thead><tr><th>Source</th><th class="right">GMP</th><th class="right">%</th><th>Updated</th></tr></thead>
      <tbody>${sources.map((s) => `<tr>
        <td>${s.url ? `<a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.name || 'Source')}</a>` : esc(s.name || 'Source')}</td>
        <td class="right">${s.price != null ? money(s.price) : '—'}</td>
        <td class="right">${s.percent != null ? pct(s.percent, { signed: true }) : '—'}</td>
        <td class="faint" style="font-size:11px">${esc(s.updatedAt ? timeAgo(s.updatedAt) : '—')}</td>
      </tr>`).join('')}</tbody>
    </table></div>` : ''}
    ${gmpChart(ipo.gmpHistory)}
    <p class="faint" style="font-size:10.5px;margin-top:8px">
      Sources: ${sources.length ? sources.map((s) => s.url ? `<a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.name || 'source')}</a>` : esc(s.name || 'source')).join(', ') : '<a href="https://ipowatch.in/ipo-grey-market-premium-latest-ipo-gmp/" target="_blank" rel="noopener">IPO Watch</a>, <a href="https://www.investorgain.com/report/ipo-gmp-live/331/" target="_blank" rel="noopener">InvestorGain</a>, <a href="https://www.ipo360.in/gmp" target="_blank" rel="noopener">IPO360</a>'}.
      GMP is an unregulated grey-market indicator, not a guaranteed listing price. History is recorded only when a source reports a new observation.
    </p>`;
}
