import api from '../api.js';
import {
  esc, icon, money, number, pct, date, timeAgo, ipoCard, emptyState,
  skeletonCards, alertBox, toast, times, debounce, stageBadge, gmpPill
} from '../ui.js';

/*
 * Homepage. The server sends open + upcoming issues and every listing from the
 * last `windowDays` days. Nothing older than that window is shown here, which
 * keeps the page fast and the listing data current. Search and filters work on
 * the already-loaded window, so the page makes a single request.
 */
export default async function iposView(root, params, isActive) {
  const state = {
    tab: params.stage && ['open', 'upcoming', 'closed', 'listed'].includes(params.stage) ? params.stage : 'all',
    q: params.q || '',
    board: params.board || 'all',
    year: params.year || ''
  };

  root.innerHTML = `
    <div class="hero">
      <div class="row" style="gap:8px">
        <span class="badge live"><span class="dot"></span>Live tracking</span>
        <span class="badge">No fabricated data</span>
      </div>
      <h1 style="margin-top:14px">Every IPO.<br/>Every rupee.</h1>
      <p>Open and upcoming issues, plus every listing from the last two months with its actual listing price and gain. Then calculate brokerage, charges, tax reserve and true net profit.</p>
      <div class="row">
        <a class="btn primary" href="#/calculator">${icon('calc')} Calculate profit</a>
        <a class="btn ghost" href="#/gmp">${icon('chart')} GMP tracker</a>
      </div>
      <div class="hero-stats" id="homeStats">
        <div class="hero-stat"><b>—</b><span>Open now</span></div>
        <div class="hero-stat"><b>—</b><span>Upcoming</span></div>
        <div class="hero-stat"><b>—</b><span>Listed · 60 days</span></div>
        <div class="hero-stat"><b>—</b><span>Closing soon</span></div>
      </div>
    </div>

    <div id="homeAlert" style="margin-top:14px"></div>

    <div class="card pad" style="margin-top:18px">
      <div class="row" style="gap:10px">
        <div style="position:relative;flex:1;min-width:220px">
          <span style="position:absolute;left:12px;top:11px;color:var(--faint)">${icon('search')}</span>
          <input class="input" id="ipoSearch" placeholder="Search loaded IPOs by company or symbol" value="${esc(state.q)}" style="padding-left:36px" aria-label="Search IPOs" />
        </div>
        <select class="select" id="boardFilter" style="width:auto;min-width:130px" aria-label="Board">
          <option value="all">All boards</option>
          <option value="mainboard">Mainboard</option>
          <option value="sme">SME</option>
          <option value="debt">Debt</option>
        </select>
        <input class="input" id="yearFilter" placeholder="Year" inputmode="numeric" maxlength="4" value="${esc(state.year)}" style="width:100px" aria-label="Year" />
      </div>
      <div class="tabs" id="stageTabs" style="margin-top:14px">
        ${['all', 'open', 'upcoming', 'listed', 'closed'].map((s) => `<button type="button" data-stage="${s}" class="${state.tab === s ? 'on' : ''}">${s === 'all' ? 'Home' : s === 'listed' ? 'Recently listed' : s[0].toUpperCase() + s.slice(1)}</button>`).join('')}
      </div>
    </div>

    <div id="homeBody" style="margin-top:20px">${skeletonCards(3)}</div>`;

  if (state.board !== 'all') {
    const sel = document.getElementById('boardFilter');
    if (sel) sel.value = state.board;
  }

  const body = document.getElementById('homeBody');
  const alertSlot = document.getElementById('homeAlert');
  let homeData = null;

  const syncUrl = () => {
    const q = new URLSearchParams();
    if (state.tab !== 'all') q.set('stage', state.tab);
    if (state.q) q.set('q', state.q);
    if (state.board !== 'all') q.set('board', state.board);
    if (state.year) q.set('year', state.year);
    history.replaceState(null, '', '#/ipos' + (q.toString() ? '?' + q.toString() : ''));
  };

  const load = async () => {
    try {
      homeData = await api.home();
      if (!isActive()) return;
      render();
    } catch (err) {
      if (!isActive()) return;
      body.innerHTML = alertBox(`<b>Could not load IPOs.</b> ${esc(err.message)}`, 'danger', 'warning') +
        `<div style="margin-top:12px"><button class="btn" id="homeRetry">${icon('refresh')} Retry</button></div>`;
      document.getElementById('homeRetry')?.addEventListener('click', load);
      toast(err.message, 'error');
    }
  };

  const matches = (ipo) => {
    if (state.tab !== 'all' && ipo.stage !== state.tab) return false;
    if (state.board !== 'all' && ipo.board !== state.board) return false;
    if (state.year) {
      const y = state.year;
      if (!(ipo.openDate || '').startsWith(y) && !(ipo.closeDate || '').startsWith(y) && !(ipo.listingDate || '').startsWith(y)) return false;
    }
    if (state.q) {
      const hay = `${ipo.name || ''} ${ipo.symbol || ''} ${ipo.slug || ''}`.toLowerCase();
      if (!hay.includes(state.q.toLowerCase())) return false;
    }
    return true;
  };

  const render = () => {
    if (!homeData) return;
    const days = homeData.windowDays || 60;

    const stats = document.getElementById('homeStats');
    if (stats) {
      const openItems = homeData.open || [];
      const closingSoon = openItems.filter((i) => i.closeDate).sort((a, b) => a.closeDate.localeCompare(b.closeDate))[0];
      stats.innerHTML = `
        <div class="hero-stat"><b>${number(homeData.counts.open, 0)}</b><span>Open now</span></div>
        <div class="hero-stat"><b>${number(homeData.counts.upcoming, 0)}</b><span>Upcoming</span></div>
        <div class="hero-stat"><b>${number(homeData.counts.listed, 0)}</b><span>Listed · ${number(days, 0)} days</span></div>
        <div class="hero-stat"><b style="font-size:14px">${closingSoon ? date(closingSoon.closeDate) : '—'}</b><span>Next close</span></div>`;
    }

    if (alertSlot) {
      const sync = homeData.sync || {};
      const lastSync = sync.lastRun && sync.lastRun.at ? `Full data sync ${timeAgo(sync.lastRun.at)}` : 'Full data sync has not run yet';
      const cadence = sync.intervalHours ? ` (every ${number(sync.intervalHours, 0)}h)` : '';
      const gmpLine = homeData.lastGmpRefresh ? ` · GMP refreshed ${timeAgo(homeData.lastGmpRefresh.at)}` : '';
      alertSlot.innerHTML = alertBox(
        `${esc(lastSync)}${esc(cadence)}${esc(gmpLine)}. Listings shown cover the last ${number(days, 0)} days only. GMP is unofficial and speculative — verify everything on NSE/BSE/SEBI.`,
        sync.stale ? 'warn' : 'info', sync.stale ? 'warning' : 'info'
      );
    }

    const open = (homeData.open || []).filter(matches);
    const upcoming = (homeData.upcoming || []).filter(matches);
    const listed = (homeData.recent || []).filter(matches);
    const closed = (homeData.closed || []).filter(matches);

    // A single focused tab (or any filter) collapses the page into one list.
    const focused = state.tab !== 'all' || state.q || state.board !== 'all' || state.year;
    if (focused) {
      const items = [...open, ...upcoming, ...listed, ...closed];
      body.innerHTML = items.length
        ? renderTable(items)
        : emptyState('No IPOs match these filters', 'Try clearing the search or choosing a different stage. Only the last 60 days of listings are shown on this page.');
      return;
    }

    body.innerHTML = `
      <section class="section">
        <div class="section-head">
          <h2>${icon('rocket')} Open for bidding</h2>
          <button class="more" type="button" data-tab="open">View all ${icon('arrow')}</button>
        </div>
        ${open.length ? `<div class="grid cols-3">${open.slice(0, 6).map(ipoCard).join('')}</div>` : emptyState('No IPOs are open right now', 'When the next issue opens, it will appear here automatically after a refresh.')}
      </section>

      <section class="section">
        <div class="section-head">
          <h2>${icon('calendar')} Coming up</h2>
          <button class="more" type="button" data-tab="upcoming">View all ${icon('arrow')}</button>
        </div>
        ${upcoming.length ? `<div class="grid cols-3">${upcoming.slice(0, 6).map(ipoCard).join('')}</div>` : emptyState('No upcoming IPOs announced', 'The calendar may not have announced the next batch yet.')}
      </section>

      <section class="section">
        <div class="section-head">
          <h2>${icon('trend')} Recently listed</h2>
          <button class="more" type="button" data-tab="listed">View all ${icon('arrow')}</button>
        </div>
        <p class="faint" style="font-size:11.5px;margin:-6px 0 10px">Listing price and gain as published after listing. Only the last ${number(days, 0)} days are shown.</p>
        ${listed.length ? renderTable(listed.slice(0, 12)) : emptyState('No listings in the last two months', 'Newly listed IPOs appear here once the listing price is published.')}
      </section>

      ${closed.length ? `
      <section class="section">
        <div class="section-head">
          <h2>${icon('clock')} Recently closed</h2>
          <button class="more" type="button" data-tab="closed">View all ${icon('arrow')}</button>
        </div>
        ${renderTable(closed.slice(0, 8))}
      </section>` : ''}`;
  };

  const onSearch = debounce(() => {
    const el = document.getElementById('ipoSearch');
    state.q = el ? el.value.trim() : '';
    syncUrl();
    render();
  }, 250);

  document.getElementById('ipoSearch')?.addEventListener('input', onSearch);

  const boardEl = document.getElementById('boardFilter');
  boardEl?.addEventListener('change', () => {
    state.board = boardEl.value;
    syncUrl();
    render();
  });

  const yearEl = document.getElementById('yearFilter');
  yearEl?.addEventListener('input', debounce(() => {
    state.year = yearEl.value.replace(/\D/g, '').slice(0, 4);
    syncUrl();
    render();
  }, 300));

  const tabs = document.getElementById('stageTabs');
  tabs?.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-stage]');
    if (!btn) return;
    state.tab = btn.dataset.stage;
    tabs.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b === btn));
    syncUrl();
    render();
  });

  // "View all" links inside the sections act like the matching tab.
  body.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-tab]');
    if (!btn) return;
    state.tab = btn.dataset.tab;
    tabs?.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.stage === state.tab));
    syncUrl();
    render();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });

  load();
}

function gainOf(ipo) {
  if (typeof ipo.listingGain === 'number' && Number.isFinite(ipo.listingGain)) return ipo.listingGain;
  if (typeof ipo.listingPrice === 'number' && typeof ipo.issuePrice === 'number') {
    return Math.round((ipo.listingPrice - ipo.issuePrice) * 100) / 100;
  }
  return null;
}

function renderTable(items) {
  return `
    <div class="table-wrap">
      <table class="data">
        <thead><tr>
          <th>IPO</th><th>Board</th><th>Status</th><th class="right">Issue price</th>
          <th class="right">Lot / Size</th><th class="right">Listing price</th><th class="right">Gain</th><th class="right">GMP</th><th>Dates</th>
        </tr></thead>
        <tbody>
          ${items.map((i) => {
            const gain = gainOf(i);
            const gainCls = gain == null ? '' : gain >= 0 ? 'profit' : 'loss';
            const gainCell = i.stage === 'listed' && (gain != null || i.listingGainPercent != null)
              ? `${gain != null ? money(gain) + '<br>' : ''}<span class="${gainCls}">${pct(i.listingGainPercent, { signed: true })}</span>`
              : '—';
            return `
            <tr class="clickable" data-slug="${esc(i.slug)}" tabindex="0">
              <td>
                <div class="name">${esc(i.name)}</div>
                <div class="faint" style="font-size:10.5px">${esc(i.symbol || i.slug)}</div>
              </td>
              <td>${esc(i.board === 'mainboard' ? 'Mainboard' : i.board === 'sme' ? 'SME' : i.board)}</td>
              <td>${stageBadge(i.stage)}</td>
              <td class="right">${i.issuePrice != null ? money(i.issuePrice) : '—'}</td>
              <td class="right"><span>${i.lotSize != null ? number(i.lotSize, 0) + ' sh' : '—'}</span><br><span class="faint" style="font-size:10.5px">${i.issueSizeCr != null ? '₹' + number(i.issueSizeCr, 2) + ' Cr' : 'size unavailable'}</span></td>
              <td class="right">${i.stage === 'listed' && i.listingPrice != null ? money(i.listingPrice) : '—'}</td>
              <td class="right">${gainCell}</td>
              <td class="right">${i.gmp && i.gmp.price != null ? gmpPill(i.gmp) : '—'}</td>
              <td><span style="font-size:11.5px">${i.stage === 'listed' ? 'Listed ' + date(i.listingDate) : i.stage === 'closed' ? 'Closed ' + date(i.closeDate) : date(i.openDate) + ' → ' + date(i.closeDate)}</span></td>
            </tr>`;
          }).join('')}
        </tbody>
      </table>
    </div>`;
}
