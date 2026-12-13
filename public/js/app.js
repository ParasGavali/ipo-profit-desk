import store from './store.js';
import api from './api.js';
import { icon, toast, alertBox, openModal, closeModal, setModalTitle, esc } from './ui.js';
import iposView from './views/ipos.js';
import detailView from './views/detail.js';
import calculatorView from './views/calculator.js';
import gmpView from './views/gmp.js';
import calendarView from './views/calendar.js';
import watchlistView from './views/watchlist.js';
import settingsView from './views/settings.js';
import adminView from './views/admin.js';

const routes = {
  ipos: iposView,
  ipo: detailView,
  calendar: calendarView,
  gmp: gmpView,
  calculator: calculatorView,
  watchlist: watchlistView,
  settings: settingsView,
  admin: adminView
};

const titles = {
  ipos: 'IPOs',
  ipo: 'IPO details',
  calendar: 'Calendar',
  gmp: 'GMP tracker',
  calculator: 'Calculator',
  watchlist: 'Watchlist',
  settings: 'Settings',
  admin: 'Admin'
};

const root = document.getElementById('main');
let renderToken = 0;

function parseHash() {
  let raw = location.hash.replace(/^#\/?/, '');
  if (!raw) raw = 'ipos';
  const [pathPart, queryPart] = raw.split('?');
  const segments = pathPart.split('/').filter(Boolean).map(decodeURIComponent);
  const params = {};
  if (queryPart) {
    new URLSearchParams(queryPart).forEach((v, k) => { params[k] = v; });
  }
  const name = segments[0] || 'ipos';
  if (name === 'ipo' && segments[1]) params.slug = segments[1];
  return { name, params };
}

function setActiveNav(name) {
  const key = name === 'ipo' ? 'ipos' : name;
  document.querySelectorAll('[data-nav]').forEach((el) => {
    el.classList.toggle('active', el.dataset.nav === key);
    if (el.dataset.nav === key) el.setAttribute('aria-current', 'page');
    else el.removeAttribute('aria-current');
  });
}

function closeNav() {
  const nav = document.getElementById('mainNav');
  const toggle = document.getElementById('navToggle');
  if (nav) nav.classList.remove('open');
  if (toggle) toggle.setAttribute('aria-expanded', 'false');
}

async function router() {
  const token = ++renderToken;
  const isActive = () => token === renderToken;
  const { name, params } = parseHash();
  closeNav();
  setActiveNav(name);

  const view = routes[name];
  if (!view) {
    root.innerHTML = `<div class="page-head"><div><div class="eyebrow">404</div><h1>Page not found</h1><p class="sub">That route does not exist.</p></div></div>
      <div class="empty card"><div class="icon">${icon('search')}</div><h3>Nothing here</h3><p>Check the address or return to the IPO list.</p><div style="margin-top:14px"><a class="btn primary" href="#/ipos">Go to IPOs</a></div></div>`;
    document.title = 'Not found · IPO Profit Desk';
    return;
  }

  document.title = `${titles[name] || 'IPO Profit Desk'} · IPO Profit Desk`;
  window.scrollTo({ top: 0, behavior: 'auto' });

  try {
    await view(root, params, isActive);
  } catch (err) {
    if (!isActive()) return;
    root.innerHTML = alertBox(`<b>Something went wrong while rendering this page.</b> ${String(err.message || err)}`, 'danger', 'warning') +
      '<div style="margin-top:12px"><a class="btn" href="#/ipos">Back to IPOs</a></div>';
    toast('Page failed to render. Try reloading.', 'error');
  }
}

/* ------------------------------ nav ------------------------------------ */

const navToggle = document.getElementById('navToggle');
if (navToggle) {
  navToggle.addEventListener('click', () => {
    const nav = document.getElementById('mainNav');
    if (!nav) return;
    const open = nav.classList.toggle('open');
    navToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    const use = navToggle.querySelector('use');
    if (use) use.setAttribute('href', open ? '#i-close' : '#i-menu');
  });
}

document.getElementById('mainNav')?.addEventListener('click', (e) => {
  if (e.target.closest('a')) closeNav();
});

/* --------------------------- card navigation --------------------------- */

document.addEventListener('click', (e) => {
  const target = e.target.closest('[data-slug]');
  if (!target) return;
  const interactive = e.target.closest('a,button,input,select,textarea,label');
  if (interactive) return;
  const slug = target.dataset.slug;
  if (slug) location.hash = '#/ipo/' + encodeURIComponent(slug);
});

document.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' && e.key !== ' ') return;
  const active = document.activeElement;
  if (!active || !active.matches('[data-slug][tabindex]')) return;
  e.preventDefault();
  const slug = active.dataset.slug;
  if (slug) location.hash = '#/ipo/' + encodeURIComponent(slug);
});

/* --------------------------- connectivity ------------------------------ */

function updateConnection() {
  const banner = document.getElementById('offlineBanner');
  if (!banner) return;
  banner.classList.toggle('show', !navigator.onLine);
}
window.addEventListener('online', () => { updateConnection(); toast('Back online.', 'success'); });
window.addEventListener('offline', () => { updateConnection(); toast('You are offline. Cached data may be shown.', 'info'); });
updateConnection();

/* ------------------------------- PWA ----------------------------------- */

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  window.__ipdInstallPrompt = e;
});

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch((err) => {
      console.warn('Service worker registration failed:', err.message);
    });
  });
}

/* ------------------------------ accounts -------------------------------- */

let syncTimer = null;
let syncing = false;
let syncQueued = false;

function updateAccountButton() {
  const label = document.getElementById('loginBtnLabel');
  if (label) label.textContent = store.account() ? 'Account' : 'Sign in';
}

async function pushAccount() {
  const token = store.accountToken();
  if (!token || !store.account()) return;
  if (syncing) { syncQueued = true; return; }
  syncing = true;
  try {
    const res = await api.account.save(token, store.localData());
    if (res && res.account) store.setAccount(res.account, token);
  } catch (err) {
    if (err.status === 401 || err.status === 503) {
      store.clearAccount();
      updateAccountButton();
    }
  } finally {
    syncing = false;
    if (syncQueued) { syncQueued = false; pushAccount(); }
  }
}

function scheduleAccountSync() {
  if (!store.accountToken() || !store.account()) return;
  clearTimeout(syncTimer);
  syncTimer = setTimeout(pushAccount, 1200);
}

async function restoreAccount() {
  const token = store.accountToken();
  if (!token) { updateAccountButton(); return; }
  try {
    const res = await api.account.me(token);
    if (res && res.account) {
      store.setAccount(res.account, token);
      store.applyAccount(res.account);
    }
  } catch (err) {
    if (err.status === 401 || err.status === 503) store.clearAccount();
  }
  updateAccountButton();
}

function openLogin() {
  if (store.account()) {
    openModal(`
      <p class="muted" style="font-size:12.5px">You are signed in on this device. Watchlist, saved scenarios and preferences are synced to the server, so the same 4-digit code works on the web app and the Android app.</p>
      <div class="row" style="margin-top:16px"><button class="btn" id="accountSignOut" type="button">${icon('logout')} Sign out</button></div>`, {});
    setModalTitle('Your account');
    document.getElementById('accountSignOut')?.addEventListener('click', async () => {
      await pushAccount();
      store.clearAccount();
      updateAccountButton();
      closeModal();
      toast('Signed out. Your data stays on this device.', 'success');
    });
    return;
  }

  openModal(`
    <form id="loginForm">
      <p class="muted" style="font-size:12.5px">Your 4-digit code is both your account and your password. An unused code creates a new account. Only an HMAC of the code is stored on the server.</p>
      <div class="field" style="margin-top:14px">
        <label for="loginCode">4-digit code</label>
        <input class="input" id="loginCode" inputmode="numeric" autocomplete="one-time-code" maxlength="4" pattern="\\d{4}" placeholder="••••" style="letter-spacing:10px;font-size:22px;text-align:center" required />
      </div>
      <div id="loginError" style="margin-top:10px"></div>
      <div class="row" style="margin-top:16px"><button class="btn primary" type="submit" id="loginSubmit">${icon('lock')} Sign in / create</button></div>
    </form>`, {});
  setModalTitle('Sign in with your code');
  const form = document.getElementById('loginForm');
  const input = document.getElementById('loginCode');
  if (input) input.focus();
  form?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const code = (input.value || '').replace(/\D/g, '').slice(0, 4);
    const errEl = document.getElementById('loginError');
    const btn = document.getElementById('loginSubmit');
    if (code.length !== 4) {
      if (errEl) errEl.innerHTML = alertBox('Enter all four digits.', 'warn', 'warning');
      return;
    }
    if (btn) { btn.disabled = true; btn.textContent = 'Signing in…'; }
    try {
      const res = await api.account.login(code, store.localData());
      store.setAccount(res.account, res.token);
      store.applyAccount(res.account);
      updateAccountButton();
      closeModal();
      toast(res.created ? 'Account created. Your data is now synced.' : 'Signed in. Your data is synced.', 'success');
    } catch (err) {
      if (errEl) errEl.innerHTML = alertBox(esc(err.message), 'danger', 'warning');
      if (btn) { btn.disabled = false; btn.innerHTML = icon('lock') + ' Sign in / create'; }
    }
  });
}

document.getElementById('loginBtn')?.addEventListener('click', openLogin);
['watchlist', 'scenarios', 'prefs'].forEach((name) => window.addEventListener('store:' + name, scheduleAccountSync));

/* ------------------------------ startup -------------------------------- */

window.addEventListener('hashchange', router);

if (!location.hash) {
  history.replaceState(null, '', '#/ipos');
}
router();
restoreAccount();

// Public config is fetched once for attribution and feature flags.
api.publicConfig().then((config) => {
  window.__ipdConfig = config;
}).catch(() => {});
