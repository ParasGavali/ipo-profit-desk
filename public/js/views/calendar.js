import api from '../api.js';
import { esc, icon, date, pct, money, ipoCard, emptyState, alertBox, toast, stageBadge, number } from '../ui.js';

export default async function calendarView(root, params, isActive) {
  const now = new Date();
  let month = /^\d{4}-\d{2}$/.test(params.month || '')
    ? params.month
    : `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

  root.innerHTML = `
    <div class="page-head">
      <div>
        <div class="eyebrow">Issue calendar</div>
        <h1>IPO calendar</h1>
        <p class="sub">Bidding windows and listing dates for the selected month. Dates come from the upstream NSE/BSE dataset; always confirm on the exchange.</p>
      </div>
      <div class="head-actions">
        <div class="row">
          <button class="icon-btn" id="prevMonth" type="button" aria-label="Previous month">${icon('chevron', 'icon')}</button>
          <input class="input" id="monthPicker" type="month" value="${esc(month)}" style="width:160px" aria-label="Month" />
          <button class="icon-btn" id="nextMonth" type="button" aria-label="Next month">${icon('chevron', 'icon')}</button>
        </div>
      </div>
    </div>
    <div class="card pad" id="calCard">
      <div class="skeleton" style="height:420px"></div>
    </div>
    <div class="section" id="calList"></div>`;

  const card = document.getElementById('calCard');
  const list = document.getElementById('calList');
  const picker = document.getElementById('monthPicker');

  async function load() {
    card.innerHTML = '<div class="skeleton" style="height:420px"></div>';
    list.innerHTML = '';
    if (picker) picker.value = month;
    try {
      const data = await api.calendar({ month });
      if (!isActive()) return;
      render(data);
      history.replaceState(null, '', '#/calendar?month=' + month);
    } catch (err) {
      if (!isActive()) return;
      card.innerHTML = alertBox(`<b>Could not load the calendar.</b> ${esc(err.message)}`, 'danger', 'warning');
      toast(err.message, 'error');
    }
  }

  function render(data) {
    const items = data.items || [];
    const [y, m] = month.split('-').map(Number);
    const first = new Date(y, m - 1, 1);
    const startDow = first.getDay();
    const daysInMonth = new Date(y, m, 0).getDate();
    const prevDays = new Date(y, m - 1, 0).getDate();

    const byDate = {};
    const eventFor = (slug, name, type) => ({ slug, name, type });
    items.forEach((i) => {
      if (i.openDate) (byDate[i.openDate] = byDate[i.openDate] || []).push(eventFor(i.slug, i.name, 'open'));
      if (i.closeDate) (byDate[i.closeDate] = byDate[i.closeDate] || []).push(eventFor(i.slug, i.name, 'close'));
      if (i.listingDate) (byDate[i.listingDate] = byDate[i.listingDate] || []).push(eventFor(i.slug, i.name, 'listing'));
    });

    const cells = [];
    for (let i = 0; i < startDow; i++) {
      const d = prevDays - startDow + i + 1;
      cells.push(`<div class="cal-day out"><span class="d">${d}</span></div>`);
    }
    const todayIso = new Date().toISOString().slice(0, 10);
    for (let d = 1; d <= daysInMonth; d++) {
      const iso = `${month}-${String(d).padStart(2, '0')}`;
      const evs = byDate[iso] || [];
      cells.push(`<div class="cal-day ${iso === todayIso ? 'today' : ''}">
        <span class="d">${d}</span>
        ${evs.slice(0, 3).map((e) => `<span class="ev ${e.type}" data-slug="${esc(e.slug)}" title="${esc(e.name)} — ${e.type}">${esc(shortName(e.name))}</span>`).join('')}
        ${evs.length > 3 ? `<span class="faint" style="font-size:9px">+${evs.length - 3} more</span>` : ''}
      </div>`);
    }
    while (cells.length % 7 !== 0) cells.push('<div class="cal-day out"></div>');

    const monthLabel = first.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
    const openCount = items.filter((i) => i.stage === 'open').length;
    const upcomingCount = items.filter((i) => i.stage === 'upcoming').length;

    card.innerHTML = `
      <div class="row" style="justify-content:space-between;margin-bottom:14px">
        <div>
          <h2 style="font-size:19px">${esc(monthLabel)}</h2>
          <div class="faint" style="font-size:11.5px">${number(items.length, 0)} issues in view · ${openCount} open · ${upcomingCount} upcoming</div>
        </div>
        <div class="cal-legend">
          <span><i style="background:var(--profit)"></i>Bid opens</span>
          <span><i style="background:var(--loss)"></i>Bid closes</span>
          <span><i style="background:var(--accent)"></i>Lists</span>
        </div>
      </div>
      <div class="cal-grid">
        ${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => `<div class="cal-dow">${d}</div>`).join('')}
        ${cells.join('')}
      </div>
      <p class="faint" style="font-size:10.5px;margin-top:12px">Calendar may omit issues the upstream dataset has not published yet. Tap a chip to open the IPO.</p>`;

    list.innerHTML = items.length ? `
      <div class="section-head" style="margin-top:20px"><h2>${icon('list')} Issues this month</h2></div>
      <div class="grid cols-3">${items.slice(0, 12).map(ipoCard).join('')}</div>` : emptyState('Nothing scheduled this month', 'Try another month, or run an administrator refresh to pull the latest calendar.');
  }

  function shortName(name) {
    return String(name || '')
      .replace(/\b(limited|ltd|private|pvt|technologies|industries|holdings|corporation|company)\b/gi, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 18) || 'IPO';
  }

  document.getElementById('prevMonth').addEventListener('click', () => {
    const [y, m] = month.split('-').map(Number);
    const d = new Date(y, m - 2, 1);
    month = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    load();
  });
  document.getElementById('nextMonth').addEventListener('click', () => {
    const [y, m] = month.split('-').map(Number);
    const d = new Date(y, m, 1);
    month = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    load();
  });
  if (picker) picker.addEventListener('change', () => {
    if (/^\d{4}-\d{2}$/.test(picker.value)) { month = picker.value; load(); }
  });

  const prev = document.getElementById('prevMonth');
  if (prev) { const svg = prev.querySelector('svg'); if (svg) svg.style.transform = 'rotate(180deg)'; }

  load();
}
