import api from '../api.js';
import store from '../store.js';
import {
  esc, icon, number, money, pct, dateTime, timeAgo, alertBox, toast, emptyState, stageBadge
} from '../ui.js';

export default async function adminView(root, params, isActive) {
  let token = store.adminToken();

  if (!token) {
    renderLogin('');
    return;
  }

  try {
    await api.admin.me(token);
  } catch (err) {
    if (err.status === 401) {
      store.setAdminToken('');
      renderLogin('Your admin session expired. Sign in again.');
      return;
    }
    renderLogin(err.message);
    return;
  }

  renderPanel();

  function renderLogin(message) {
    root.innerHTML = `
      <div class="page-head">
        <div><div class="eyebrow">Restricted</div><h1>Admin panel</h1></div>
      </div>
      <div class="login-wrap">
        <div class="card pad">
          <div class="row" style="gap:10px;margin-bottom:14px">
            <span class="brand-mark" style="width:38px;height:38px">${icon('shield')}</span>
            <div><b>Administrator sign-in</b><div class="faint" style="font-size:11px">Protected by a bcrypt hash and a signed session token.</div></div>
          </div>
          ${message ? alertBox(esc(message), 'warn', 'warning') : ''}
          <form id="loginForm" style="margin-top:12px">
            <div class="field">
              <label for="adminUser">Username</label>
              <input class="input" id="adminUser" autocomplete="username" value="admin" required />
            </div>
            <div class="field" style="margin-top:12px">
              <label for="adminPass">Password</label>
              <input class="input" id="adminPass" type="password" autocomplete="current-password" required />
            </div>
            <button class="btn primary wide" type="submit" style="margin-top:16px">${icon('lock')} Sign in</button>
          </form>
          <p class="faint" style="font-size:10.5px;margin-top:12px">If admin access is not configured, the server returns a setup message. Credentials and keys never reach the browser bundle.</p>
        </div>
      </div>`;

    const form = document.getElementById('loginForm');
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const username = document.getElementById('adminUser').value.trim();
      const password = document.getElementById('adminPass').value;
      const btn = form.querySelector('button');
      btn.disabled = true;
      btn.textContent = 'Signing in…';
      try {
        const data = await api.admin.login(username, password);
        store.setAdminToken(data.token);
        toast('Signed in.', 'success');
        adminView(root, params, isActive);
      } catch (err) {
        toast(err.message, 'error');
        btn.disabled = false;
        btn.innerHTML = icon('lock') + ' Sign in';
      }
    });
  }

  function renderPanel() {
    root.innerHTML = `
      <div class="page-head">
        <div>
          <div class="eyebrow">Operations</div>
          <h1>Admin panel</h1>
          <p class="sub">Refresh provider data, edit verified broker tariffs, correct IPO records, inspect the cache and export data.</p>
        </div>
        <div class="head-actions">
          <a class="btn ghost" href="#/ipos">${icon('list')} Public app</a>
          <button class="btn danger" id="signOut" type="button">${icon('logout')} Sign out</button>
        </div>
      </div>
      <div class="admin-grid">
        <div class="admin-nav" id="adminNav">
          <button type="button" data-tab="overview" class="on">${icon('dashboard')} Overview</button>
          <button type="button" data-tab="refresh">${icon('refresh')} Refresh data</button>
          <button type="button" data-tab="providers">${icon('server')} Providers</button>
          <button type="button" data-tab="brokers">${icon('edit')} Brokers</button>
          <button type="button" data-tab="ipos">${icon('list')} IPO corrections</button>
          <button type="button" data-tab="cache">${icon('database')} Cache</button>
          <button type="button" data-tab="export">${icon('download')} Export</button>
        </div>
        <div class="admin-panel" id="adminPanel">
          <div class="skeleton" style="height:260px"></div>
        </div>
      </div>`;

    document.getElementById('signOut').addEventListener('click', () => {
      store.setAdminToken('');
      toast('Signed out.', 'success');
      adminView(root, params, isActive);
    });

    const nav = document.getElementById('adminNav');
    nav.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-tab]');
      if (!btn) return;
      nav.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b === btn));
      showTab(btn.dataset.tab);
    });

    showTab('overview');
  }

  async function guard(fn, { quiet = false } = {}) {
    try {
      return await fn();
    } catch (err) {
      if (err.status === 401) {
        store.setAdminToken('');
        toast('Session expired. Sign in again.', 'error');
        adminView(root, params, isActive);
        return null;
      }
      if (!quiet) toast(err.message, 'error');
      const panel = document.getElementById('adminPanel');
      if (panel) panel.innerHTML = alertBox(`<b>Admin request failed.</b> ${esc(err.message)}`, 'danger', 'warning');
      return null;
    }
  }

  async function showTab(tab) {
    const panel = document.getElementById('adminPanel');
    if (!panel) return;
    panel.innerHTML = '<div class="skeleton" style="height:260px"></div>';
    if (tab === 'overview') return renderOverview(panel);
    if (tab === 'refresh') return renderRefresh(panel);
    if (tab === 'providers') return renderProviders(panel);
    if (tab === 'brokers') return renderBrokers(panel);
    if (tab === 'ipos') return renderIpos(panel);
    if (tab === 'cache') return renderCache(panel);
    if (tab === 'export') return renderExport(panel);
  }

  async function renderOverview(panel) {
    const [health, providers, logs] = await Promise.all([
      guard(() => api.admin.dbHealth(token)),
      guard(() => api.admin.providers(token), { quiet: true }),
      guard(() => api.admin.logs(token), { quiet: true })
    ]);
    if (!health || !isActive()) return;
    const counts = health.counts || {};
    const c = health.state || {};
    const last = providers && providers.providers ? providers.providers : [];
    const lastCalendar = last.find((p) => p.id === 'ipos.markets');
    const gmpSources = last.filter((p) => ['ipowatch', 'investorgain', 'ipo360'].includes(p.id));
    const sync = (providers && providers.sync) || {};
    const lastSync = sync.lastRun || null;

    panel.innerHTML = `
      <div class="grid cols-3">
        <div class="stat-card"><div class="k">${icon('database')} Database</div><div class="v" style="font-size:19px"><span class="${health.ping.ok ? 'profit' : 'loss'}">${esc(c.status || 'unknown')}</span></div><div class="d">${health.ping.ok ? health.ping.latencyMs + 'ms ping' : esc(health.ping.error || 'no ping')}</div></div>
        <div class="stat-card"><div class="k">${icon('list')} IPO records</div><div class="v">${number(counts.ipos, 0)}</div><div class="d">${number(counts.gmpSnapshots, 0)} GMP snapshots</div></div>
        <div class="stat-card"><div class="k">${icon('server')} Cache entries</div><div class="v">${number(counts.cacheEntries, 0)}</div><div class="d">${number(counts.refreshLogs, 0)} refresh logs</div></div>
      </div>

      <div class="grid cols-2" style="margin-top:16px">
        <div class="card pad">
          <h3 style="font-size:14px;margin-bottom:10px">${icon('clock')} Last refreshes</h3>
          <div class="kv">
            <dt>Full sync</dt><dd>${lastSync ? esc(timeAgo(lastSync.at)) : 'Never'}</dd>
            <dt>Sync status</dt><dd>${lastSync ? `<span class="badge ${lastSync.status === 'success' ? 'live' : 'closed'}">${esc(lastSync.status)}</span>` : '—'}</dd>
            <dt>Cadence</dt><dd>every ${esc(number(sync.intervalHours || lastSync && lastSync.intervalHours, 0))} hours</dd>
            <dt>Next run</dt><dd>${sync.nextAt ? esc(timeAgo(sync.nextAt)) : '—'}</dd>
            <dt>Calendar</dt><dd>${lastCalendar && lastCalendar.lastRefresh ? esc(timeAgo(lastCalendar.lastRefresh.at)) : 'Never'}</dd>
            <dt>GMP sources</dt><dd>${gmpSources.length ? `<span class="profit">${gmpSources.length} public scrapers</span>` : '<span class="warn">unavailable</span>'}</dd>
          </div>
        </div>
        <div class="card pad">
          <h3 style="font-size:14px;margin-bottom:10px">${icon('database')} Storage</h3>
          <div class="kv">
            <dt>Collections</dt><dd>${number(health.stats ? health.stats.collections : null, 0)}</dd>
            <dt>Documents</dt><dd>${number(health.stats ? health.stats.objects : null, 0)}</dd>
            <dt>Data size</dt><dd>${health.stats ? bytes(health.stats.dataSize) : '—'}</dd>
            <dt>Storage size</dt><dd>${health.stats ? bytes(health.stats.storageSize) : '—'}</dd>
            <dt>Indexes</dt><dd>${number(health.stats ? health.stats.indexes : null, 0)}</dd>
          </div>
        </div>
      </div>

      <div class="card pad" style="margin-top:16px">
        <h3 style="font-size:14px;margin-bottom:10px">${icon('refresh')} Recent refresh activity</h3>
        ${logs && logs.logs && logs.logs.length ? logs.logs.slice(0, 6).map(logRow).join('') : '<p class="faint" style="font-size:12px">No refresh has run from the admin panel yet.</p>'}
      </div>

      <div class="alert info" style="margin-top:16px">
        ${icon('info')}
        <div><b>12-hour sync.</b> A full sync of the IPO calendar, issue details, GMP and listing prices runs every ${esc(number(sync.intervalHours, 0))} hours. On hosts that sleep idle instances (Render free tier) the sync also runs on startup whenever the stored run is older than the interval, so waking the service catches up automatically.</div>
      </div>`;
  }

  async function renderRefresh(panel) {
    panel.innerHTML = `
      <div class="card pad">
        <h3 style="font-size:14px;margin-bottom:8px">${icon('refresh')} Refresh provider data</h3>
        <p class="muted" style="font-size:12px">A full sync pulls the IPO calendar and issue details from IPOS.MARKETS, then GMP, lot size, issue size and recent listing prices from IPO Watch, InvestorGain and IPO360. No API keys are used. The same job runs automatically every 12 hours.</p>
        <label class="check" style="margin-top:12px"><input type="checkbox" id="includeHistory" /> Also import the historical IPO index (first run or occasional backfill; heavier)</label>
        <div class="row" style="margin-top:14px">
          <button class="btn primary" data-refresh="all" type="button">${icon('refresh')} Sync everything</button>
          <button class="btn" data-refresh="calendar" type="button">Calendar & IPOs</button>
          <button class="btn" data-refresh="gmp" type="button">GMP & listings</button>
        </div>
        <div id="refreshResult" style="margin-top:14px"></div>
      </div>
      <div class="card pad" style="margin-top:16px" id="logsCard">
        <h3 style="font-size:14px;margin-bottom:10px">${icon('clock')} Refresh logs</h3>
        <div class="skeleton" style="height:120px"></div>
      </div>`;

    panel.querySelectorAll('[data-refresh]').forEach((btn) => btn.addEventListener('click', async () => {
      const kind = btn.dataset.refresh;
      const includeHistory = document.getElementById('includeHistory').checked;
      const result = document.getElementById('refreshResult');
      panel.querySelectorAll('[data-refresh]').forEach((b) => (b.disabled = true));
      btn.innerHTML = icon('refresh') + ' Refreshing…';
      result.innerHTML = alertBox('Refresh running. The first historical import can take a little while. Keep this tab open.', 'info', 'clock');
      try {
        const data = await api.admin.refresh(token, kind, includeHistory);
        result.innerHTML = alertBox(`<b>Refresh ${esc(data.status)}.</b><pre class="code-box" style="margin-top:8px">${esc(JSON.stringify(data.stats, null, 2))}</pre>${data.errors && data.errors.length ? `<div class="warn" style="margin-top:8px">${data.errors.map(esc).join('<br/>')}</div>` : ''}`, data.errors && data.errors.length ? 'warn' : 'info', 'check');
        toast('Refresh finished: ' + data.status, data.errors && data.errors.length ? 'info' : 'success');
        loadLogs();
      } catch (err) {
        result.innerHTML = alertBox(`<b>Refresh failed.</b> ${esc(err.message)}`, 'danger', 'warning');
        toast(err.message, 'error');
      } finally {
        panel.querySelectorAll('[data-refresh]').forEach((b) => (b.disabled = false));
        btn.innerHTML = btn.dataset.refresh === 'all' ? icon('refresh') + ' Sync everything' : btn.innerHTML.replace('Refreshing…', btn.dataset.refresh === 'calendar' ? 'Calendar & IPOs' : 'GMP & listings');
      }
    }));

    loadLogs();

    async function loadLogs() {
      const logs = await guard(() => api.admin.logs(token), { quiet: true });
      const card = document.getElementById('logsCard');
      if (!logs || !card) return;
      card.innerHTML = `
        <h3 style="font-size:14px;margin-bottom:10px">${icon('clock')} Refresh logs</h3>
        ${logs.logs.length ? logs.logs.map(logRow).join('') : '<p class="faint" style="font-size:12px">No logs yet.</p>'}`;
    }
  }

  function logRow(log) {
    return `<div class="log-row">
      <span class="badge ${log.status === 'success' ? 'live' : log.status === 'error' ? 'closed' : 'muted'}">${esc(log.status)}</span>
      <div style="flex:1;min-width:0">
        <div><b>${esc(log.kind)}</b> <span class="faint">· ${esc(log.trigger)}</span></div>
        <div class="faint" style="font-size:11px">${esc(log.errors && log.errors.length ? log.errors.join(' · ') : (log.message || 'Completed'))}</div>
        ${log.stats && Object.keys(log.stats).length ? `<details style="margin-top:4px"><summary class="link-btn">stats</summary><pre class="code-box" style="margin-top:6px">${esc(JSON.stringify(log.stats, null, 2))}</pre></details>` : ''}
      </div>
      <span class="when">${esc(timeAgo(log.startedAt))}<br/>${log.durationMs != null ? esc(number(log.durationMs / 1000, 1)) + 's' : ''}</span>
    </div>`;
  }

  async function renderProviders(panel) {
    const data = await guard(() => api.admin.providers(token));
    if (!data || !isActive()) return;
    panel.innerHTML = `
      <div class="grid cols-2">
        ${data.providers.map((p) => `
          <div class="card pad">
            <div class="row" style="justify-content:space-between">
              <h3 style="font-size:14px">${esc(p.name)}</h3>
              <span class="badge ${p.configured ? 'live' : 'closed'}">${p.configured ? 'Configured' : 'Not configured'}</span>
            </div>
            <div class="muted" style="font-size:12px;margin-top:4px">${esc(p.role)}</div>
            <div class="faint" style="font-size:10.5px;margin-top:4px;word-break:break-all">${esc(p.baseUrl || '')}</div>
            ${p.notes ? `<p class="muted" style="font-size:11.5px;margin-top:8px">${esc(p.notes)}</p>` : ''}
            ${p.lastRefresh ? `<div class="kv" style="margin-top:8px"><dt>Last refresh</dt><dd>${esc(timeAgo(p.lastRefresh.at))}</dd><dt>Status</dt><dd>${esc(p.lastRefresh.status)}</dd></div>` : ''}
            ${p.cache && p.cache.length ? `<details style="margin-top:8px"><summary class="link-btn">Cache entries (${p.cache.length})</summary><div style="margin-top:6px">${p.cache.map((c) => `<div class="faint" style="font-size:10.5px">${esc(c.key)} · ${esc(timeAgo(c.fetchedAt))}${c.lastError ? ' · <span class="warn">' + esc(c.lastError) + '</span>' : ''}</div>`).join('')}</div></details>` : ''}
          </div>`).join('')}
      </div>
      <div class="alert info" style="margin-top:16px">${icon('info')}<div>All market data is scraped from public pages (IPO Watch, InvestorGain and IPO360 for GMP; IPOS.MARKETS for the calendar). No API keys or credentials are stored in the app. Provider pages can change without notice, so every value carries its source and observation time.</div></div>`;
  }

  async function renderBrokers(panel) {
    const data = await guard(() => api.admin.brokers(token));
    if (!data || !isActive()) return;
    const brokers = data.brokers || [];
    panel.innerHTML = `
      <div class="card pad">
        <div class="row" style="justify-content:space-between">
          <h3 style="font-size:14px">${icon('edit')} Broker tariff editor</h3>
          <button class="btn sm ghost" id="resetBroker" type="button">${icon('refresh')} Reset to verified default</button>
        </div>
        <div class="field" style="margin-top:12px">
          <label for="brokerPick">Broker</label>
          <select class="select" id="brokerPick">${brokers.map((b) => `<option value="${esc(b.id)}">${esc(b.name)}${b.active ? '' : ' (inactive)'}</option>`).join('')}</select>
        </div>
        <div id="brokerForm" style="margin-top:16px"></div>
      </div>`;

    const pick = document.getElementById('brokerPick');
    pick.addEventListener('change', () => fillBroker(brokers.find((b) => b.id === pick.value)));
    document.getElementById('resetBroker').addEventListener('click', async () => {
      if (!confirm('Reset this broker to the verified default tariff?')) return;
      await guard(async () => {
        await api.admin.resetBroker(token, pick.value);
        toast('Broker reset to verified default.', 'success');
        renderBrokers(panel);
      });
    });
    fillBroker(brokers[0]);

    function fillBroker(b) {
      if (!b) return;
      const d = b.delivery || {};
      const gst = d.gst || {};
      const f = (v) => (v == null ? '' : Number(v));
      const asPct = (v) => (v == null ? '' : Number(v) * 100);
      document.getElementById('brokerForm').innerHTML = `
        <div class="form-grid">
          <div class="field"><label>Broker name</label><input class="input" id="bName" value="${esc(b.name)}" /></div>
          <div class="field"><label>Official source URL</label><input class="input" id="bSource" value="${esc(b.sourceUrl)}" /></div>
          <div class="field"><label>Verified on</label><input class="input" id="bVerified" value="${esc(b.verifiedAt)}" placeholder="YYYY-MM-DD" /></div>
          <div class="field"><label>Status</label><select class="select" id="bActive"><option value="true" ${b.active ? 'selected' : ''}>Active</option><option value="false" ${!b.active ? 'selected' : ''}>Inactive</option></select></div>
          <div class="field span-2"><label>Notes (one per line)</label><textarea class="input" id="bNotes" rows="3">${esc((b.notes || []).join('\n'))}</textarea></div>
        </div>

        <h4 style="font-size:12px;margin:18px 0 8px;color:var(--muted)">Brokerage</h4>
        <div class="form-grid">
          <div class="field"><label>Type</label><select class="select" id="bBrokerageType">
            <option value="zero" ${d.brokerage && d.brokerage.type === 'zero' ? 'selected' : ''}>Zero</option>
            <option value="flat" ${d.brokerage && d.brokerage.type === 'flat' ? 'selected' : ''}>Flat ₹ per order</option>
            <option value="percent" ${d.brokerage && d.brokerage.type === 'percent' ? 'selected' : ''}>Percent of turnover</option>
          </select></div>
          <div class="field"><label>Flat amount (₹)</label><input class="input" id="bBrokerageAmount" type="number" step="0.01" value="${f(d.brokerage && d.brokerage.amount)}" /></div>
          <div class="field"><label>Rate (% of turnover)</label><input class="input" id="bBrokerageRate" type="number" step="0.0001" value="${asPct(d.brokerage && d.brokerage.rate)}" /></div>
          <div class="field"><label>Minimum (₹)</label><input class="input" id="bBrokerageMin" type="number" step="0.01" value="${f(d.brokerage && d.brokerage.min)}" /></div>
          <div class="field"><label>Maximum (₹)</label><input class="input" id="bBrokerageMax" type="number" step="0.01" value="${f(d.brokerage && d.brokerage.max)}" /></div>
        </div>

        <h4 style="font-size:12px;margin:18px 0 8px;color:var(--muted)">Taxes, exchange & statutory (all rates in %)</h4>
        <div class="form-grid">
          <div class="field"><label>STT buy (%)</label><input class="input" id="bSttBuy" type="number" step="0.0001" value="${asPct(d.stt && d.stt.buy)}" /></div>
          <div class="field"><label>STT sell (%)</label><input class="input" id="bSttSell" type="number" step="0.0001" value="${asPct(d.stt && d.stt.sell)}" /></div>
          <div class="field"><label>Exchange NSE (%)</label><input class="input" id="bExNse" type="number" step="0.0000001" value="${asPct(d.exchange && d.exchange.NSE)}" /></div>
          <div class="field"><label>Exchange BSE (%)</label><input class="input" id="bExBse" type="number" step="0.0000001" value="${asPct(d.exchange && d.exchange.BSE)}" /></div>
          <div class="field"><label>SEBI fee (%)</label><input class="input" id="bSebi" type="number" step="0.0000001" value="${asPct(d.sebi)}" /></div>
          <div class="field"><label>Stamp duty buy (%)</label><input class="input" id="bStamp" type="number" step="0.0001" value="${asPct(d.stampDuty && d.stampDuty.buy)}" /></div>
          <div class="field"><label>IPFT NSE (%)</label><input class="input" id="bIpftNse" type="number" step="0.0000000001" value="${asPct(d.ipft && d.ipft.NSE)}" /></div>
          <div class="field"><label>IPFT BSE (%)</label><input class="input" id="bIpftBse" type="number" step="0.0000000001" value="${asPct(d.ipft && d.ipft.BSE)}" /></div>
          <div class="field"><label>DP charge on sell (₹)</label><input class="input" id="bDp" type="number" step="0.01" value="${f(d.dp && d.dp.sell)}" /></div>
          <div class="field"><label>DP GST included?</label><select class="select" id="bDpGst"><option value="false" ${d.dp && d.dp.gstIncluded ? '' : 'selected'}>No, add 18%</option><option value="true" ${d.dp && d.dp.gstIncluded ? 'selected' : ''}>Yes, already included</option></select></div>
          <div class="field"><label>GST rate (%)</label><input class="input" id="bGstRate" type="number" step="0.01" value="${asPct(gst.rate)}" /></div>
          <div class="field"><label>GST on stamp duty?</label><select class="select" id="bGstStamp"><option value="false" ${gst.onStamp ? '' : 'selected'}>No</option><option value="true" ${gst.onStamp ? 'selected' : ''}>Yes</option></select></div>
        </div>

        <div class="alert info" style="margin-top:14px">${icon('info')}<div>Rates are stored as decimal fractions; the form converts percentages for you. Verify every value against the broker's official page before saving. Charges change frequently.</div></div>
        <div class="row" style="margin-top:14px">
          <button class="btn primary" id="saveBroker" type="button">${icon('check')} Save broker tariff</button>
        </div>`;

      document.getElementById('saveBroker').addEventListener('click', async () => {
        const num = (id) => {
          const v = parseFloat(document.getElementById(id).value);
          return Number.isFinite(v) ? v : 0;
        };
        const pctToRate = (v) => v / 100;
        const type = document.getElementById('bBrokerageType').value;
        const brokerage = { type };
        if (type === 'flat') brokerage.amount = num('bBrokerageAmount');
        if (type === 'percent') {
          brokerage.rate = pctToRate(num('bBrokerageRate'));
          brokerage.min = num('bBrokerageMin');
          brokerage.max = num('bBrokerageMax');
        }
        const delivery = {
          brokerage,
          stt: { buy: pctToRate(num('bSttBuy')), sell: pctToRate(num('bSttSell')) },
          exchange: { NSE: pctToRate(num('bExNse')), BSE: pctToRate(num('bExBse')) },
          sebi: pctToRate(num('bSebi')),
          ipft: { NSE: pctToRate(num('bIpftNse')), BSE: pctToRate(num('bIpftBse')) },
          stampDuty: { buy: pctToRate(num('bStamp')), sell: 0 },
          dp: { sell: num('bDp'), gstIncluded: document.getElementById('bDpGst').value === 'true' },
          gst: { ...gst, rate: pctToRate(num('bGstRate')), onStamp: document.getElementById('bGstStamp').value === 'true' }
        };
        const patch = {
          name: document.getElementById('bName').value.trim(),
          sourceUrl: document.getElementById('bSource').value.trim(),
          verifiedAt: document.getElementById('bVerified').value.trim(),
          notes: document.getElementById('bNotes').value.split('\n').map((s) => s.trim()).filter(Boolean),
          active: document.getElementById('bActive').value === 'true',
          delivery
        };
        await guard(async () => {
          const saved = await api.admin.saveBroker(token, b.id, patch);
          toast('Broker tariff saved. Public API now serves the updated figures.', 'success');
          const idx = brokers.findIndex((x) => x.id === b.id);
          if (idx >= 0) brokers[idx] = saved.broker;
        });
      });
    }
  }

  async function renderIpos(panel) {
    panel.innerHTML = `
      <div class="card pad">
        <h3 style="font-size:14px;margin-bottom:8px">${icon('search')} Find an IPO to correct</h3>
        <p class="muted" style="font-size:12px">Manual corrections are for fixing a provider error (for example a missing lot size). The record is labelled “manually corrected” and keeps an audit note.</p>
        <input class="input" id="ipoSearchAdmin" placeholder="Search by name, symbol or slug" style="margin-top:12px" />
        <div id="ipoSearchResults" style="margin-top:12px"></div>
      </div>
      <div id="ipoCorrectForm" style="margin-top:16px"></div>`;

    const input = document.getElementById('ipoSearchAdmin');
    const results = document.getElementById('ipoSearchResults');
    let searchTimer;

    input.addEventListener('input', () => {
      clearTimeout(searchTimer);
      const q = input.value.trim();
      if (q.length < 2) { results.innerHTML = '<p class="faint" style="font-size:11.5px">Type at least 2 characters.</p>'; return; }
      searchTimer = setTimeout(async () => {
        try {
          const data = await api.admin.searchIpos(q);
          if (!data.items.length) { results.innerHTML = '<p class="faint" style="font-size:12px">No matches.</p>'; return; }
          results.innerHTML = data.items.map((i) => `<button class="doc-link" type="button" data-pick="${esc(i.slug)}" style="width:100%;text-align:left">
            <span style="color:var(--fg)">${esc(i.name)}</span><span>${esc(i.symbol || i.slug)} ${stageBadge(i.stage)}</span>
          </button>`).join('');
          results.querySelectorAll('[data-pick]').forEach((btn) => btn.addEventListener('click', () => loadIpo(btn.dataset.pick)));
        } catch (err) {
          results.innerHTML = alertBox(esc(err.message), 'danger', 'warning');
        }
      }, 280);
    });

    async function loadIpo(slug) {
      const formWrap = document.getElementById('ipoCorrectForm');
      formWrap.innerHTML = '<div class="skeleton" style="height:220px"></div>';
      try {
        const ipo = await api.ipo(slug);
        formWrap.innerHTML = `
          <div class="card pad">
            <div class="row" style="justify-content:space-between">
              <h3 style="font-size:14px">${esc(ipo.name)}</h3>
              <span class="badge muted">${esc(ipo.slug)}</span>
            </div>
            <div class="form-grid" style="margin-top:14px">
              <div class="field span-2"><label>Name</label><input class="input" id="cName" value="${esc(ipo.name)}" /></div>
              <div class="field"><label>Symbol</label><input class="input" id="cSymbol" value="${esc(ipo.symbol || '')}" /></div>
              <div class="field"><label>ISIN</label><input class="input" id="cIsin" value="${esc(ipo.isin || '')}" /></div>
              <div class="field"><label>Sector</label><input class="input" id="cSector" value="${esc(ipo.sector || '')}" /></div>
              <div class="field"><label>Board</label><select class="select" id="cBoard">${['mainboard', 'sme', 'debt', 'other'].map((b) => `<option value="${b}" ${ipo.board === b ? 'selected' : ''}>${b}</option>`).join('')}</select></div>
              <div class="field"><label>Stage</label><select class="select" id="cStage">${['upcoming', 'open', 'closed', 'listed', 'unknown'].map((s) => `<option value="${s}" ${ipo.stage === s ? 'selected' : ''}>${s}</option>`).join('')}</select></div>
              <div class="field"><label>Issue price (₹)</label><input class="input" id="cPrice" type="number" step="0.01" value="${ipo.issuePrice ?? ''}" /></div>
              <div class="field"><label>Lot size (shares)</label><input class="input" id="cLot" type="number" step="1" value="${ipo.lotSize ?? ''}" /></div>
              <div class="field"><label>Price band min (₹)</label><input class="input" id="cBandMin" type="number" step="0.01" value="${ipo.priceBandMin ?? ''}" /></div>
              <div class="field"><label>Price band max (₹)</label><input class="input" id="cBandMax" type="number" step="0.01" value="${ipo.priceBandMax ?? ''}" /></div>
              <div class="field"><label>Open date</label><input class="input" id="cOpen" value="${esc(ipo.openDate || '')}" placeholder="YYYY-MM-DD" /></div>
              <div class="field"><label>Close date</label><input class="input" id="cClose" value="${esc(ipo.closeDate || '')}" placeholder="YYYY-MM-DD" /></div>
              <div class="field"><label>Listing date</label><input class="input" id="cListing" value="${esc(ipo.listingDate || '')}" placeholder="YYYY-MM-DD" /></div>
              <div class="field"><label>Allotment date</label><input class="input" id="cAllot" value="${esc(ipo.allotmentDate || '')}" placeholder="YYYY-MM-DD" /></div>
              <div class="field span-2"><label>Audit note (stored with the correction)</label><input class="input" id="cNote" placeholder="Reason for the correction and where it was verified" /></div>
            </div>
            <div class="row" style="margin-top:14px">
              <button class="btn primary" id="saveCorrection" type="button">${icon('check')} Save correction</button>
              <a class="btn ghost" href="#/ipo/${encodeURIComponent(ipo.slug)}" target="_blank" rel="noopener">${icon('external')} View public page</a>
            </div>
            <div class="alert warn" style="margin-top:12px">${icon('warning')}<div>Do not use corrections to enter speculative data. Use the offer document or exchange page, and record the source in the audit note.</div></div>
          </div>`;

        document.getElementById('saveCorrection').addEventListener('click', async () => {
          const val = (id) => document.getElementById(id).value.trim();
          const numOrNull = (id) => {
            const v = document.getElementById(id).value.trim();
            if (v === '') return null;
            const n = parseFloat(v);
            return Number.isFinite(n) ? n : null;
          };
          const patch = {
            name: val('cName'),
            symbol: val('cSymbol'),
            isin: val('cIsin'),
            sector: val('cSector'),
            board: val('cBoard'),
            stage: val('cStage'),
            issuePrice: numOrNull('cPrice'),
            lotSize: numOrNull('cLot'),
            priceBandMin: numOrNull('cBandMin'),
            priceBandMax: numOrNull('cBandMax'),
            openDate: val('cOpen'),
            closeDate: val('cClose'),
            listingDate: val('cListing'),
            allotmentDate: val('cAllot'),
            note: val('cNote')
          };
          await guard(async () => {
            const res = await api.admin.correctIpo(token, ipo.slug, patch);
            toast('IPO correction saved and labelled on the public record.', 'success');
            loadIpo(res.ipo.slug);
          });
        });
      } catch (err) {
        formWrap.innerHTML = alertBox(esc(err.message), 'danger', 'warning');
      }
    }
  }

  async function renderCache(panel) {
    const data = await guard(() => api.admin.cache(token));
    if (!data || !isActive()) return;
    panel.innerHTML = `
      <div class="card pad">
        <div class="row" style="justify-content:space-between">
          <h3 style="font-size:14px">${icon('database')} Provider cache</h3>
          <div class="row">
            <input class="input" id="cachePrefix" placeholder="prefix, e.g. scraper:" style="width:170px;min-height:32px;padding:5px 9px;font-size:12px" />
            <button class="btn sm danger" id="clearPrefix" type="button">Clear prefix</button>
            <button class="btn sm danger" id="clearAll" type="button">Clear all</button>
          </div>
        </div>
        <div class="table-wrap" style="margin-top:12px;box-shadow:none">
          <table class="data" style="min-width:640px">
            <thead><tr><th>Key</th><th>Provider</th><th>Age</th><th>TTL</th><th>State</th><th>Last error</th></tr></thead>
            <tbody>
              ${data.entries.length ? data.entries.map((c) => `<tr>
                <td class="mono" style="font-size:11px">${esc(c.key)}</td>
                <td>${esc(c.provider)}</td>
                <td>${esc(timeAgo(c.fetchedAt))}</td>
                <td>${c.ttlMs ? esc(number(c.ttlMs / 60000, 0)) + ' min' : '—'}</td>
                <td><span class="badge ${c.expired ? 'closed' : 'live'}">${c.expired ? 'expired' : 'fresh'}</span></td>
                <td class="warn" style="font-size:11px">${esc(c.lastError || '—')}</td>
              </tr>`).join('') : '<tr><td colspan="6" class="faint">No cache entries.</td></tr>'}
            </tbody>
          </table>
        </div>
        <p class="faint" style="font-size:10.5px;margin-top:10px">Clearing the cache forces the next request (or the next 12-hour sync) to fetch from the public sources again. Please respect their rate limits.</p>
      </div>`;

    document.getElementById('clearAll').addEventListener('click', async () => {
      if (!confirm('Clear the entire provider cache? The next requests will hit the providers.')) return;
      await guard(async () => {
        const res = await api.admin.clearCache(token, '');
        toast(`Cleared ${res.deleted} cache entries.`, 'success');
        renderCache(panel);
      });
    });
    document.getElementById('clearPrefix').addEventListener('click', async () => {
      const prefix = document.getElementById('cachePrefix').value.trim();
      if (!prefix) { toast('Enter a prefix first.', 'error'); return; }
      await guard(async () => {
        const res = await api.admin.clearCache(token, prefix);
        toast(`Cleared ${res.deleted} entries for "${prefix}".`, 'success');
        renderCache(panel);
      });
    });
  }

  async function renderExport(panel) {
    panel.innerHTML = `
      <div class="card pad">
        <h3 style="font-size:14px">${icon('download')} Export data</h3>
        <p class="muted" style="font-size:12px;margin-top:6px">Download a JSON snapshot for backup or audit. Exports include the records currently stored in MongoDB and exclude secrets.</p>
        <div class="grid cols-2" style="margin-top:14px">
          ${exportRow('ipos', 'IPO records', 'Calendar, details, GMP snapshots attached to IPO rows')}
          ${exportRow('brokers', 'Broker tariffs', 'Delivery charge configurations with source and verification date')}
          ${exportRow('gmp', 'GMP observations', 'Append-only GMP history rows')}
          ${exportRow('refreshLogs', 'Refresh logs', 'Admin and scheduler refresh history')}
        </div>
      </div>`;

    panel.querySelectorAll('[data-export]').forEach((btn) => btn.addEventListener('click', async () => {
      const collection = btn.dataset.export;
      btn.disabled = true;
      try {
        const res = await fetch('/api/admin/export?collection=' + encodeURIComponent(collection), {
          headers: { authorization: 'Bearer ' + token }
        });
        if (!res.ok) throw new Error('Export failed (' + res.status + ')');
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `ipo-profit-desk-${collection}-${new Date().toISOString().slice(0, 10)}.json`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
        toast('Export downloaded.', 'success');
      } catch (err) {
        toast(err.message, 'error');
      } finally {
        btn.disabled = false;
      }
    }));
  }

  function exportRow(id, title, desc) {
    return `<div style="border:1px solid var(--line);border-radius:10px;padding:12px">
      <b style="font-size:12.5px">${esc(title)}</b>
      <p class="faint" style="font-size:11px;margin-top:3px">${esc(desc)}</p>
      <button class="btn sm" data-export="${esc(id)}" type="button" style="margin-top:8px">${icon('download')} Download JSON</button>
    </div>`;
  }

  function bytes(n) {
    if (!Number.isFinite(n)) return '—';
    if (n >= 1024 * 1024) return (n / (1024 * 1024)).toFixed(2) + ' MB';
    if (n >= 1024) return (n / 1024).toFixed(1) + ' KB';
    return n + ' B';
  }
}
