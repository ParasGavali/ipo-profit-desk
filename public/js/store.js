/* Local-device preferences. No accounts, no passwords, no tracking.
   Everything here stays in this browser/WebView. */

const KEYS = {
  prefs: 'ipd.prefs.v1',
  watchlist: 'ipd.watchlist.v1',
  scenarios: 'ipd.scenarios.v1',
  device: 'ipd.device.v1',
  admin: 'ipd.admin.token.v1',
  account: 'ipd.account.v1',
  accountToken: 'ipd.account.token.v1'
};

const defaultPrefs = {
  brokerId: 'groww',
  taxReservePercent: 20.8,
  exchange: 'NSE',
  entryType: 'ipo_allotment',
  lastIpo: '',
  defaultLotSize: 100,
  compact: false
};

function read(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return parsed == null ? fallback : parsed;
  } catch {
    return fallback;
  }
}

function write(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

function emit(name, detail) {
  window.dispatchEvent(new CustomEvent('store:' + name, { detail }));
}

const store = {
  prefs() {
    const merged = { ...defaultPrefs, ...read(KEYS.prefs, {}) };
    // Dark mode is the only theme; drop any legacy preference.
    delete merged.theme;
    return merged;
  },
  savePrefs(patch) {
    const next = { ...this.prefs(), ...patch };
    write(KEYS.prefs, next);
    emit('prefs', next);
    return next;
  },

  watchlist() {
    const list = read(KEYS.watchlist, []);
    return Array.isArray(list) ? list.filter((s) => typeof s === 'string') : [];
  },
  isWatched(slug) {
    return this.watchlist().includes(slug);
  },
  toggleWatch(slug) {
    const list = this.watchlist();
    const i = list.indexOf(slug);
    if (i >= 0) list.splice(i, 1);
    else list.unshift(slug);
    write(KEYS.watchlist, list.slice(0, 200));
    emit('watchlist', list);
    return i < 0;
  },
  clearWatchlist() {
    write(KEYS.watchlist, []);
    emit('watchlist', []);
  },

  scenarios() {
    const list = read(KEYS.scenarios, []);
    return Array.isArray(list) ? list : [];
  },
  saveScenario(scenario) {
    const list = this.scenarios();
    const row = {
      id: 'sc_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      createdAt: new Date().toISOString(),
      ...scenario
    };
    list.unshift(row);
    write(KEYS.scenarios, list.slice(0, 50));
    emit('scenarios', list);
    return row;
  },
  deleteScenario(id) {
    const list = this.scenarios().filter((s) => s.id !== id);
    write(KEYS.scenarios, list);
    emit('scenarios', list);
  },
  clearScenarios() {
    write(KEYS.scenarios, []);
    emit('scenarios', []);
  },

  deviceId() {
    let id = read(KEYS.device, '');
    if (!id) {
      id = 'dev_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
      write(KEYS.device, id);
    }
    return id;
  },

  account() {
    const acc = read(KEYS.account, null);
    return acc && typeof acc === 'object' ? acc : null;
  },
  accountToken() {
    const token = read(KEYS.accountToken, '');
    return typeof token === 'string' ? token : '';
  },
  setAccount(account, token) {
    if (account) write(KEYS.account, account);
    else {
      try { localStorage.removeItem(KEYS.account); } catch { /* ignore */ }
    }
    if (token !== undefined) {
      if (token) write(KEYS.accountToken, token);
      else {
        try { localStorage.removeItem(KEYS.accountToken); } catch { /* ignore */ }
      }
    }
    emit('account', account || null);
    return account || null;
  },
  clearAccount() {
    return this.setAccount(null, '');
  },
  localData() {
    return { watchlist: this.watchlist(), scenarios: this.scenarios(), prefs: this.prefs() };
  },
  /** Apply a server account profile locally, without losing newer local rows. */
  applyAccount(account) {
    if (!account) return;
    const watchlist = [...new Set([...(account.watchlist || []), ...this.watchlist()])].slice(0, 200);
    const byId = new Map();
    for (const s of [...(account.scenarios || []), ...this.scenarios()]) {
      if (s && typeof s === 'object' && s.id && !byId.has(s.id)) byId.set(s.id, s);
    }
    const scenarios = [...byId.values()].slice(0, 50);
    const prefs = { ...this.prefs(), ...(account.prefs || {}) };
    write(KEYS.watchlist, watchlist);
    write(KEYS.scenarios, scenarios);
    write(KEYS.prefs, prefs);
    write(KEYS.account, account);
    emit('watchlist', watchlist);
    emit('scenarios', scenarios);
    emit('prefs', prefs);
  },

  adminToken() {
    try { return sessionStorage.getItem(KEYS.admin) || ''; } catch { return ''; }
  },
  setAdminToken(token) {
    try {
      if (token) sessionStorage.setItem(KEYS.admin, token);
      else sessionStorage.removeItem(KEYS.admin);
    } catch { /* storage disabled */ }
  },

  clearLocal() {
    [KEYS.prefs, KEYS.watchlist, KEYS.scenarios, KEYS.device].forEach((k) => {
      try { localStorage.removeItem(k); } catch { /* ignore */ }
    });
    emit('prefs', this.prefs());
    emit('watchlist', []);
    emit('scenarios', []);
  }
};

export default store;
