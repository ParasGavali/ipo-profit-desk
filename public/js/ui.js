/* Formatting, small components and DOM helpers shared by all views. */

const moneyFmt = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 2, maximumFractionDigits: 2 });
const numFmt = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 });
const intFmt = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 });

export function esc(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function isNum(v) {
  return typeof v === 'number' && Number.isFinite(v);
}

export function money(n, fallback = '—') {
  return isNum(n) ? moneyFmt.format(n) : fallback;
}

export function moneyShort(n, fallback = '—') {
  if (!isNum(n)) return fallback;
  const abs = Math.abs(n);
  const sign = n < 0 ? '-' : '';
  if (abs >= 1e7) return `${sign}₹${numFmt.format(abs / 1e7)} Cr`;
  if (abs >= 1e5) return `${sign}₹${numFmt.format(abs / 1e5)} L`;
  if (abs >= 1e3) return `${sign}₹${numFmt.format(abs / 1e3)}K`;
  return `${sign}₹${numFmt.format(abs)}`;
}

export function number(n, digits = 2, fallback = '—') {
  if (!isNum(n)) return fallback;
  return new Intl.NumberFormat('en-IN', { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(n);
}

export function integer(n, fallback = '—') {
  return isNum(n) ? intFmt.format(n) : fallback;
}

export function pct(n, { signed = false, fallback = '—', digits = 2 } = {}) {
  if (!isNum(n)) return fallback;
  const s = signed && n > 0 ? '+' : '';
  return `${s}${number(n, digits)}%`;
}

export function times(n, fallback = '—') {
  return isNum(n) ? `${number(n, 2)}x` : fallback;
}

export function date(iso, fallback = '—') {
  if (!iso) return fallback;
  const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(iso) ? iso + 'T00:00:00' : iso);
  if (Number.isNaN(d.getTime())) return fallback;
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

export function dateTime(iso, fallback = '—') {
  if (!iso) return fallback;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return fallback;
  return d.toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export function timeAgo(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const s = Math.round((Date.now() - d.getTime()) / 1000);
  if (s < 0) {
    // Future timestamp: count down instead of reporting "just now".
    const f = -s;
    if (f < 60) return 'in <1m';
    if (f < 3600) return 'in ' + Math.round(f / 60) + 'm';
    if (f < 86400) return 'in ' + Math.round(f / 3600) + 'h';
    if (f < 2592000) return 'in ' + Math.round(f / 86400) + 'd';
    return date(iso);
  }
  if (s < 60) return 'just now';
  if (s < 3600) return Math.round(s / 60) + 'm ago';
  if (s < 86400) return Math.round(s / 3600) + 'h ago';
  if (s < 2592000) return Math.round(s / 86400) + 'd ago';
  return date(iso);
}

export function icon(name, cls = 'icon') {
  return `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true"><use href="#i-${name}"></use></svg>`;
}

export function initials(name) {
  const parts = String(name || 'IPO').replace(/[^A-Za-z0-9 ]/g, ' ').trim().split(/\s+/).filter(Boolean);
  return ((parts[0] || 'I')[0] + (parts[1] || parts[0] || 'P')[0]).toUpperCase();
}

export function boardLabel(board) {
  if (!board) return 'Board';
  if (board === 'mainboard') return 'Mainboard';
  if (board === 'sme') return 'SME';
  if (board === 'debt') return 'Debt';
  return board.toUpperCase();
}

export function stageBadge(stage) {
  const map = {
    open: ['open', 'Open now', 'live'],
    upcoming: ['upcoming', 'Upcoming', ''],
    closed: ['closed', 'Closed', ''],
    listed: ['listed', 'Listed', ''],
    unknown: ['muted', 'Unverified', '']
  };
  const [cls, label, dot] = map[stage] || map.unknown;
  return `<span class="badge ${cls}${dot ? ' pulse' : ''}">${dot ? '<span class="dot"></span>' : ''}${label}</span>`;
}

export function gmpPill(gmp) {
  if (!gmp || !isNum(gmp.price)) {
    return `<span class="gmp-pill" title="No GMP observation available">GMP —</span>`;
  }
  const neg = gmp.price < 0;
  const value = money(gmp.price);
  const percent = isNum(gmp.percent) ? ` · ${pct(gmp.percent, { signed: true })}` : '';
  return `<span class="gmp-pill ${neg ? 'neg' : ''}" title="Unofficial GMP${gmp.updatedAt ? ' · ' + esc(timeAgo(gmp.updatedAt)) : ''}">GMP ${esc(value + percent)}</span>`;
}

export function delta(n, text) {
  if (!isNum(n)) return `<span class="faint">${text || '—'}</span>`;
  const cls = n > 0 ? 'profit' : n < 0 ? 'loss' : 'muted';
  const arrow = n > 0 ? '▲' : n < 0 ? '▼' : '•';
  return `<span class="${cls} num">${arrow} ${text != null ? esc(text) : pct(Math.abs(n))}</span>`;
}

export function ipoCard(ipo) {
  const isListed = ipo.stage === 'listed';
  const price = isNum(ipo.issuePrice)
    ? money(ipo.issuePrice)
    : ipo.priceBand
      ? esc(ipo.priceBand)
      : 'Not published';
  const size = isNum(ipo.issueSizeCr) ? `₹${number(ipo.issueSizeCr, 2)} Cr` : '—';
  const sub = isNum(ipo.subscription && ipo.subscription.overall) ? times(ipo.subscription.overall) : '—';
  const gmp = ipo.gmp && isNum(ipo.gmp.price) ? gmpPill(ipo.gmp) : '';
  let listingGain = null;
  if (isNum(ipo.listingGain)) listingGain = ipo.listingGain;
  else if (isNum(ipo.listingPrice) && isNum(ipo.issuePrice)) listingGain = Math.round((ipo.listingPrice - ipo.issuePrice) * 100) / 100;
  const gainCls = listingGain == null ? '' : listingGain >= 0 ? 'profit' : 'loss';
  const gainText = isListed
    ? `${listingGain != null ? money(listingGain) : '—'}${isNum(ipo.listingGainPercent) ? ' · ' + pct(ipo.listingGainPercent, { signed: true }) : ''}`
    : pct(ipo.listingGainPercent, { signed: true });
  return `
    <article class="ipo-card" data-slug="${esc(ipo.slug)}" tabindex="0" role="link" aria-label="${esc(ipo.name)}">
      <div class="top">
        <div class="logo" aria-hidden="true">${esc(initials(ipo.name))}</div>
        <div style="min-width:0;flex:1">
          <h3>${esc(ipo.name)}</h3>
          <div class="sub">
            <span>${boardLabel(ipo.board)}</span>
            ${ipo.symbol ? `<span>· ${esc(ipo.symbol)}</span>` : ''}
            ${ipo.lotSize != null ? `<span>· Lot ${number(ipo.lotSize, 0)}</span>` : ''}
            ${ipo.sector ? `<span>· ${esc(ipo.sector)}</span>` : ''}
          </div>
        </div>
        ${stageBadge(ipo.stage)}
      </div>
      <div class="meta">
        <div><span>${isListed ? 'Issue price' : 'Price band'}</span><b>${price}</b></div>
        <div><span>${isListed ? 'Listing price' : 'Issue size'}</span><b>${isListed ? (isNum(ipo.listingPrice) ? money(ipo.listingPrice) : '—') : size}</b></div>
        <div><span>${isListed ? 'Listing gain' : ipo.stage === 'upcoming' ? 'Opens' : ipo.stage === 'open' ? 'Closes' : 'Subscription'}</span><b class="${isListed ? gainCls : ''}">${isListed ? gainText : ipo.stage === 'upcoming' ? date(ipo.openDate) : ipo.stage === 'open' ? date(ipo.closeDate) : sub}</b></div>
        <div><span>${isListed ? 'Listed on' : ipo.stage === 'open' ? 'Listing' : 'Closes'}</span><b>${isListed ? date(ipo.listingDate) : ipo.stage === 'open' ? date(ipo.listingDate) : date(ipo.closeDate)}</b></div>
      </div>
      <div class="foot">
        <span class="faint" style="font-size:10.5px">${ipo.verification && ipo.verification.status === 'cross-checked' ? 'Cross-checked sources' : ipo.verification && ipo.verification.status === 'manually-corrected' ? 'Manually corrected' : 'Source-linked'}</span>
        ${gmp}
      </div>
    </article>`;
}

export function emptyState(title, message, action = '') {
  return `
    <div class="empty card">
      <div class="icon">${icon('search')}</div>
      <h3>${esc(title)}</h3>
      <p>${esc(message)}</p>
      ${action ? `<div style="margin-top:14px">${action}</div>` : ''}
    </div>`;
}

export function skeletonCards(n = 3) {
  return `<div class="grid cols-3">${Array.from({ length: n }).map(() => '<div class="skeleton sk-card"></div>').join('')}</div>`;
}

export function alertBox(message, type = 'info', iconName = 'info') {
  return `<div class="alert ${type}">${icon(iconName)}<div>${message}</div></div>`;
}

/* ------------------------------- toasts --------------------------------- */

export function toast(message, type = 'info', ms = 3800) {
  const root = document.getElementById('toasts');
  if (!root) return;
  const el = document.createElement('div');
  el.className = 'toast ' + type;
  el.setAttribute('role', type === 'error' ? 'alert' : 'status');
  const iconName = type === 'error' ? 'warning' : type === 'success' ? 'check' : 'info';
  el.innerHTML = `${icon(iconName)}<div>${esc(message)}</div>`;
  root.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transform = 'translateY(6px)';
    setTimeout(() => el.remove(), 220);
  }, ms);
}

/* -------------------------------- modal --------------------------------- */

let modalCleanup = null;

export function openModal(html, { onClose } = {}) {
  const root = document.getElementById('modalRoot');
  if (!root) return;
  root.innerHTML = `
    <div class="modal" role="dialog" aria-modal="true" aria-label="Dialog">
      <div class="modal-head">
        <h2 id="modalTitle">Details</h2>
        <button class="modal-close" type="button" data-close aria-label="Close">${icon('close')}</button>
      </div>
      <div id="modalBody">${html}</div>
    </div>`;
  root.classList.add('open');
  root.setAttribute('aria-hidden', 'false');
  document.body.style.overflow = 'hidden';
  const close = () => closeModal(onClose);
  root.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', close));
  root.addEventListener('click', (e) => { if (e.target === root) close(); });
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);
  modalCleanup = () => {
    document.removeEventListener('keydown', onKey);
    if (root._backdropClick) root.removeEventListener('click', root._backdropClick);
  };
  const first = root.querySelector('button, input, select, a');
  if (first) first.focus();
}

export function closeModal(onClose) {
  const root = document.getElementById('modalRoot');
  if (!root) return;
  root.classList.remove('open');
  root.setAttribute('aria-hidden', 'true');
  document.body.style.overflow = '';
  if (modalCleanup) { modalCleanup(); modalCleanup = null; }
  root.innerHTML = '';
  if (typeof onClose === 'function') onClose();
}

export function setModalTitle(title) {
  const el = document.getElementById('modalTitle');
  if (el) el.textContent = title;
}

/* -------------------------------- chart --------------------------------- */

export function gmpChart(history) {
  const rows = (history || []).filter((h) => isNum(h.price));
  if (!rows.length) {
    return `<div class="empty" style="padding:26px 10px"><p>No GMP history has been observed yet. History is only recorded when the provider reports a value — it is never synthesised.</p></div>`;
  }
  const W = 620;
  const H = 160;
  const pad = { l: 8, r: 8, t: 14, b: 22 };
  const prices = rows.map((r) => r.price);
  let min = Math.min(...prices);
  let max = Math.max(...prices);
  if (min === max) { min -= 1; max += 1; }
  const span = max - min;
  const x = (i) => (rows.length === 1 ? W / 2 : pad.l + (i * (W - pad.l - pad.r)) / (rows.length - 1));
  const y = (v) => pad.t + (1 - (v - min) / span) * (H - pad.t - pad.b);
  const points = rows.map((r, i) => [x(i), y(r.price)]);
  const line = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ');
  const area = `${line} L${points[points.length - 1][0].toFixed(1)},${H - pad.b} L${points[0][0].toFixed(1)},${H - pad.b} Z`;
  const grid = [0, 0.25, 0.5, 0.75, 1].map((f) => {
    const gy = pad.t + f * (H - pad.t - pad.b);
    const val = max - f * span;
    return `<line class="grid-line" x1="${pad.l}" y1="${gy.toFixed(1)}" x2="${W - pad.r}" y2="${gy.toFixed(1)}"/>
      <text x="${pad.l + 2}" y="${(gy - 3).toFixed(1)}">₹${numFmt.format(Math.round(val * 100) / 100)}</text>`;
  }).join('');
  const dots = rows.length <= 30
    ? points.map((p) => `<circle class="dot" cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="2.4"/>`).join('')
    : '';
  const firstDate = date(rows[0].observedAt || rows[0].fetchedAt, '');
  const lastDate = date(rows[rows.length - 1].observedAt || rows[rows.length - 1].fetchedAt, '');
  return `
    <svg class="chart" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="GMP history chart">
      <defs><linearGradient id="gmpGrad" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="var(--gold)" stop-opacity=".55"/>
        <stop offset="100%" stop-color="var(--gold)" stop-opacity="0"/>
      </linearGradient></defs>
      ${grid}
      <path class="area" d="${area}"/>
      <path class="line" d="${line}"/>
      ${dots}
      ${firstDate ? `<text x="${pad.l}" y="${H - 6}">${esc(firstDate)}</text>` : ''}
      ${lastDate && rows.length > 1 ? `<text x="${W - pad.r}" y="${H - 6}" text-anchor="end">${esc(lastDate)}</text>` : ''}
    </svg>`;
}

/* ------------------------------- helpers -------------------------------- */

export function debounce(fn, ms = 200) {
  let t;
  return (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), ms);
  };
}

export function setHTML(target, html) {
  const el = typeof target === 'string' ? document.querySelector(target) : target;
  if (el) el.innerHTML = html;
  return el;
}

export function scrollTop() {
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

export function sourceChip(label, url, official = false) {
  if (!url) return '';
  return `<a class="badge ${official ? 'live' : ''}" href="${esc(url)}" target="_blank" rel="noopener" title="${esc(label)}">${esc(label)} ${icon('external', 'icon')}</a>`;
}

export function freshness(iso, prefix = 'Updated') {
  if (!iso) return `<span class="faint">${prefix}: not available</span>`;
  return `<span class="faint">${prefix} ${esc(timeAgo(iso))}</span>`;
}
