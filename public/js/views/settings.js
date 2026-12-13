import api from '../api.js';
import store from '../store.js';
import { esc, icon, alertBox, toast } from '../ui.js';

/* A single building block so every option looks the same: icon + label on the
   left, one control on the right, separated by a hairline. */
function settingRow(iconName, title, desc, control = '', note = '') {
  return `
    <div class="setting-row">
      <div class="setting-main">
        <span class="setting-ico">${icon(iconName)}</span>
        <div>
          <div class="setting-title">${esc(title)}</div>
          ${desc ? `<div class="setting-desc">${esc(desc)}</div>` : ''}
        </div>
      </div>
      ${control ? `<div class="setting-control">${control}</div>` : ''}
    </div>
    ${note ? `<div class="setting-note">${note}</div>` : ''}`;
}

export default async function settingsView(root, params, isActive) {
  const prefs = store.prefs();
  const signedIn = Boolean(store.account());

  root.innerHTML = `
    <div class="page-head">
      <div>
        <div class="eyebrow">Preferences</div>
        <h1>Settings</h1>
        <p class="sub">One linear list for your defaults, account and local data. The app is dark-only by design.</p>
      </div>
    </div>

    <div class="settings-wrap">
      <section class="card settings-card">
        <div class="settings-group">
          <div class="settings-group-label">Account</div>
          ${settingRow(
            'lock',
            signedIn ? 'Signed in on this device' : 'Not signed in',
            'Your 4-digit code syncs your watchlist, scenarios and defaults across the web app and Android app.',
            `<button class="btn sm" id="accountAction" type="button">${signedIn ? icon('settings') + ' Manage' : icon('lock') + ' Sign in'}</button>`
          )}
        </div>

        <div class="settings-group">
          <div class="settings-group-label">Defaults</div>
          ${settingRow('star', 'Default broker', 'Used by the profit calculator and saved scenarios.',
            `<select class="select" id="defBroker"><option value="${esc(prefs.brokerId)}">Loading…</option></select>`)}
          ${settingRow('percent', 'Default tax reserve', 'Percentage kept aside for tax on gains. 20.8% models STCG plus cess.',
            `<div class="input-group"><input class="input" id="defTax" type="number" min="0" max="60" step="0.1" value="${esc(prefs.taxReservePercent)}" /><span class="suffix">%</span></div>`)}
          ${settingRow('layers', 'Default lot size', 'Fallback when no source publishes the lot size.',
            `<input class="input" id="defLot" type="number" min="1" step="1" value="${esc(prefs.defaultLotSize)}" />`)}
          ${settingRow('swap', 'Default exchange', 'NSE or BSE for calculators and links.',
            `<select class="select" id="defExchange">
               <option value="NSE" ${prefs.exchange === 'NSE' ? 'selected' : ''}>NSE</option>
               <option value="BSE" ${prefs.exchange === 'BSE' ? 'selected' : ''}>BSE</option>
             </select>`)}
          <div class="settings-actions">
            <button class="btn primary" id="savePrefs" type="button">${icon('check')} Save defaults</button>
            <span class="faint" style="font-size:11.5px">Stored on this device, and synced when you are signed in.</span>
          </div>
        </div>

        <div class="settings-group">
          <div class="settings-group-label">Appearance</div>
          ${settingRow('moon', 'Theme', 'Dark mode only. No light theme is shipped.',
            `<span class="badge live">Dark</span>`)}
        </div>

        <div class="settings-group">
          <div class="settings-group-label">Privacy &amp; local data</div>
          ${settingRow('shield', 'Device ID', 'A random identifier kept only on this device. It is never sent to the server.',
            '', `<span class="mono" style="word-break:break-all">${esc(store.deviceId())}</span>`)}
          ${settingRow('trash', 'Clear local data', 'Removes your watchlist, saved scenarios and defaults from this browser.',
            `<button class="btn danger sm" id="clearLocal" type="button">${icon('trash')} Clear</button>`)}
        </div>

        <div class="settings-group">
          <div class="settings-group-label">App</div>
          ${settingRow('download', 'Install app', 'Add IPO Profit Desk to your home screen for a full-screen, offline-ready shell.',
            `<button class="btn sm" id="installBtn" type="button" disabled>${icon('download')} Install</button>`,
            `<span id="installNote">Checking install availability…</span>`)}
          ${settingRow('info', 'Version & server', 'Current build and live backend status.',
            `<span class="badge" id="serverHealth">Checking…</span>`,
            `Version <b id="appVersion">—</b>`)}
          ${settingRow('server', 'Admin panel', 'Protected data sync, provider status and corrections.',
            `<a class="btn ghost sm" href="#/admin">${icon('shield')} Open</a>`)}
        </div>
      </section>

      <section class="card settings-card" id="sourcesCard">
        <div class="settings-group-label">Data sources</div>
        <div class="setting-empty">Loading providers…</div>
      </section>

      <section class="card pad">
        <h3 style="font-size:14px;margin-bottom:10px">${icon('warning')} Important disclaimers</h3>
        <ul class="muted" style="font-size:12.5px;padding-left:18px;margin:0;display:flex;flex-direction:column;gap:8px">
          <li>This is an educational planning tool, not investment advice or a recommendation to apply.</li>
          <li>GMP is unofficial, unregulated and speculative. It is not a guaranteed listing price and can change without notice.</li>
          <li>Broker charges are estimates from published tariff pages. Contract-note rounding can differ, and charges change over time.</li>
          <li>The tax reserve is a planning estimate, not a final tax liability. Your actual tax depends on income, holding period and law.</li>
          <li>Issue data is cached and may be stale. Always verify on NSE, BSE, SEBI and with your broker before applying.</li>
        </ul>
      </section>
    </div>`;

  // Account action reuses the header sign-in dialog.
  document.getElementById('accountAction')?.addEventListener('click', () => {
    document.getElementById('loginBtn')?.click();
  });

  // Brokers
  try {
    const data = await api.brokers();
    if (!isActive()) return;
    const sel = document.getElementById('defBroker');
    if (sel) {
      sel.innerHTML = data.brokers.map((b) => `<option value="${esc(b.id)}" ${b.id === prefs.brokerId ? 'selected' : ''}>${esc(b.name)}</option>`).join('');
    }
  } catch { /* offline */ }

  document.getElementById('savePrefs').addEventListener('click', () => {
    const brokerId = document.getElementById('defBroker').value;
    const taxReservePercent = Math.min(60, Math.max(0, parseFloat(document.getElementById('defTax').value) || 20.8));
    const defaultLotSize = Math.max(1, parseInt(document.getElementById('defLot').value, 10) || 1);
    const exchange = document.getElementById('defExchange').value;
    store.savePrefs({ brokerId, taxReservePercent, defaultLotSize, exchange });
    toast('Defaults saved on this device.', 'success');
  });

  document.getElementById('clearLocal').addEventListener('click', () => {
    if (!confirm('Clear your watchlist and saved scenarios on this device? This cannot be undone.')) return;
    store.clearLocal();
    toast('Local data cleared. Reloading…', 'success');
    setTimeout(() => location.reload(), 700);
  });

  // Install prompt
  const installBtn = document.getElementById('installBtn');
  const installNote = document.getElementById('installNote');
  const prompt = window.__ipdInstallPrompt;
  if (prompt) {
    installBtn.disabled = false;
    installNote.textContent = 'Available in this browser.';
    installBtn.addEventListener('click', async () => {
      prompt.prompt();
      const choice = await prompt.userChoice;
      installNote.textContent = choice.outcome === 'accepted' ? 'Installed.' : 'Install dismissed.';
      installBtn.disabled = true;
    });
  } else {
    installNote.textContent = window.matchMedia('(display-mode: standalone)').matches
      ? 'Already running as an installed app.'
      : 'Use the browser menu → “Add to Home screen” / “Install app”.';
  }

  // Sources
  try {
    const [sources, config, health] = await Promise.all([
      api.sources(),
      api.publicConfig(),
      api.health().catch(() => null)
    ]);
    if (!isActive()) return;
    const card = document.getElementById('sourcesCard');
    if (card) {
      card.innerHTML = `
        <div class="settings-group-label">Data sources</div>
        ${(sources.providers || []).map((p) => `
          <div class="setting-row">
            <div class="setting-main">
              <span class="setting-ico">${icon(p.official ? 'shield' : 'server')}</span>
              <div class="setting-source">
                <div class="row">
                  <span class="setting-title">${esc(p.name)}</span>
                  <span class="badge ${p.official ? 'live' : ''}">${p.official ? 'Official' : 'Third-party'}</span>
                </div>
                <div class="setting-desc">${esc(p.role)}</div>
              </div>
            </div>
            <div class="setting-control">
              <a class="btn ghost sm" href="${esc(p.url)}" target="_blank" rel="noopener">${icon('external')} Open</a>
            </div>
          </div>`).join('')}
        <div class="setting-note">Market data via IPOS.MARKETS (official NSE/BSE data). GMP and listing prices via IPO Watch, InvestorGain and IPO360. ${esc(config.attribution ? config.attribution.gmp.note : '')}</div>`;
    }
    const ver = document.getElementById('appVersion');
    if (ver) ver.textContent = health ? health.version || '1.0.0' : '1.0.0';
    const healthEl = document.getElementById('serverHealth');
    if (healthEl) {
      healthEl.className = 'badge ' + (health && health.ok ? 'live' : 'muted');
      healthEl.textContent = health && health.ok
        ? 'Connected · DB ' + health.database.status
        : 'Unavailable · cached data only';
    }
  } catch (err) {
    const card = document.getElementById('sourcesCard');
    if (card) card.innerHTML = alertBox('Could not load source metadata. ' + esc(err.message), 'warn', 'warning');
  }
}
