/* API client. Same-origin by default, so the Android WebView and the web app
   share one deployment. Every response is JSON; failures surface a readable
   message. The service worker may serve cached GET responses and marks them
   with X-SW-Cache: hit. */

const TIMEOUT = 20000;

class ApiError extends Error {
  constructor(message, status, details) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.details = details;
  }
}

async function request(path, options = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeout || TIMEOUT);
  try {
    const headers = { accept: 'application/json', ...(options.headers || {}) };
    if (options.body !== undefined) headers['content-type'] = 'application/json';
    const res = await fetch(path, {
      method: options.method || 'GET',
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      signal: controller.signal,
      credentials: 'same-origin'
    });
    clearTimeout(timer);
    const cached = res.headers.get('x-sw-cache') === 'hit';
    const text = await res.text();
    let data = null;
    if (text) {
      try { data = JSON.parse(text); } catch { data = { error: text.slice(0, 300) }; }
    }
    if (!res.ok) {
      throw new ApiError((data && data.error) || `Request failed (${res.status})`, res.status, data && data.details);
    }
    if (data && typeof data === 'object' && cached) data._cached = true;
    return data;
  } catch (err) {
    clearTimeout(timer);
    if (err.name === 'AbortError') throw new ApiError('The request timed out. Check your connection and try again.', 0);
    if (err instanceof ApiError) throw err;
    if (!navigator.onLine) throw new ApiError('You are offline. Cached data may still be available.', 0);
    throw new ApiError(err.message || 'Network error', 0);
  }
}

function qs(params = {}) {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '') continue;
    search.set(key, String(value));
  }
  const s = search.toString();
  return s ? '?' + s : '';
}

const api = {
  ApiError,
  publicConfig: () => request('/api/config/public'),
  health: () => request('/api/health'),
  home: () => request('/api/home'),
  ipos: (params) => request('/api/ipos' + qs(params)),
  ipo: (slug, refresh) => request('/api/ipos/' + encodeURIComponent(slug) + qs(refresh ? { refresh: 1 } : {})),
  refreshIpo: (slug) => request('/api/ipos/' + encodeURIComponent(slug) + '/refresh', {
    method: 'POST',
    body: {},
    timeout: 75000
  }),
  subscription: (slug, refresh) => request('/api/ipos/' + encodeURIComponent(slug) + '/subscription' + qs(refresh ? { refresh: 1 } : {})),
  gmpHistory: (slug) => request('/api/ipos/' + encodeURIComponent(slug) + '/gmp-history'),
  calendar: (params) => request('/api/calendar' + qs(params)),
  brokers: () => request('/api/brokers'),
  gmp: () => request('/api/gmp'),
  sources: () => request('/api/meta/sources'),

  account: {
    login: (code, data) => request('/api/auth/login', { method: 'POST', body: { code, data } }),
    me: (token) => request('/api/auth/me', { headers: auth(token) }),
    save: (token, data) => request('/api/account', { method: 'PUT', body: data, headers: auth(token) })
  },

  admin: {
    status: () => request('/api/admin/status'),
    login: (username, password) => request('/api/admin/login', { method: 'POST', body: { username, password } }),
    me: (token) => request('/api/admin/me', { headers: auth(token) }),
    refresh: (token, kind, includeHistory) => request('/api/admin/refresh', { method: 'POST', body: { kind, includeHistory }, headers: auth(token), timeout: 120000 }),
    logs: (token) => request('/api/admin/refresh-logs', { headers: auth(token) }),
    providers: (token) => request('/api/admin/providers', { headers: auth(token) }),
    dbHealth: (token) => request('/api/admin/db-health', { headers: auth(token) }),
    brokers: (token) => request('/api/admin/brokers', { headers: auth(token) }),
    saveBroker: (token, id, patch) => request('/api/admin/brokers/' + encodeURIComponent(id), { method: 'PUT', body: patch, headers: auth(token) }),
    resetBroker: (token, id) => request('/api/admin/brokers/' + encodeURIComponent(id) + '/reset', { method: 'POST', headers: auth(token) }),
    cache: (token) => request('/api/admin/cache', { headers: auth(token) }),
    clearCache: (token, prefix) => request('/api/admin/cache' + qs({ prefix }), { method: 'DELETE', headers: auth(token) }),
    correctIpo: (token, slug, patch) => request('/api/admin/ipos/' + encodeURIComponent(slug), { method: 'PUT', body: patch, headers: auth(token) }),
    searchIpos: (q) => request('/api/ipos' + qs({ q, limit: 12 }))
  }
};

function auth(token) {
  return { authorization: 'Bearer ' + token };
}

export default api;
export { ApiError, request, qs };
