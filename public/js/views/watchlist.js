import api from '../api.js';
import store from '../store.js';
import { esc, icon, ipoCard, emptyState, alertBox, toast, skeletonCards, money, pct, date, times } from '../ui.js';

export default async function watchlistView(root, params, isActive) {
  const slugs = store.watchlist();

  root.innerHTML = `
    <div class="page-head">
      <div>
        <div class="eyebrow">Your shortlist</div>
        <h1>Watchlist</h1>
        <p class="sub">Saved on this device only. No account, no server-side profile. Add IPOs from any detail page.</p>
      </div>
      <div class="head-actions">
        ${slugs.length ? `<button class="btn danger" id="clearWatch" type="button">${icon('trash')} Clear watchlist</button>` : ''}
        <a class="btn" href="#/ipos">${icon('plus')} Add IPOs</a>
      </div>
    </div>
    <div id="watchBody">${skeletonCards(3)}</div>`;

  const body = document.getElementById('watchBody');

  if (!slugs.length) {
    body.innerHTML = emptyState(
      'Your watchlist is empty',
      'Open any IPO and tap “Watch” to keep it here. Your list stays in this browser or WebView.',
      '<a class="btn primary" href="#/ipos">Browse IPOs</a>'
    );
    return;
  }

  const clear = document.getElementById('clearWatch');
  if (clear) clear.addEventListener('click', () => {
    if (!confirm('Clear all IPOs from this device watchlist?')) return;
    store.clearWatchlist();
    watchlistView(root, params, isActive);
    toast('Watchlist cleared.', 'success');
  });

  try {
    const data = await api.ipos({ watchlist: slugs.join(','), limit: 200 });
    if (!isActive()) return;
    if (!data.items.length) {
      body.innerHTML = emptyState('Saved IPOs were not found', 'They may have been removed from the dataset. Remove them and add another IPO.', '<a class="btn" href="#/ipos">Browse IPOs</a>');
      return;
    }
    // Preserve the user's saved order.
    const order = new Map(slugs.map((s, i) => [s, i]));
    const items = data.items.slice().sort((a, b) => (order.get(a.slug) ?? 999) - (order.get(b.slug) ?? 999));

    body.innerHTML = `
      <div class="grid cols-3" style="margin-bottom:18px">${items.map(ipoCard).join('')}</div>
      <div class="table-wrap">
        <table class="data">
          <thead><tr><th>IPO</th><th class="right">Price</th><th class="right">Subscription</th><th class="right">GMP</th><th>Dates</th><th></th></tr></thead>
          <tbody>
            ${items.map((i) => `<tr>
              <td><div class="name">${esc(i.name)}</div><div class="faint" style="font-size:10.5px">${esc(i.symbol || i.slug)}</div></td>
              <td class="right">${i.issuePrice != null ? money(i.issuePrice) : esc(i.priceBand || '—')}</td>
              <td class="right">${i.subscription && i.subscription.overall != null ? times(i.subscription.overall) : '—'}</td>
              <td class="right">${i.gmp && i.gmp.price != null ? `${money(i.gmp.price)} <span class="faint">${pct(i.gmp.percent, { signed: true })}</span>` : '—'}</td>
              <td>${i.stage === 'listed' ? 'Listed ' + date(i.listingDate) : date(i.openDate) + ' → ' + date(i.closeDate)}</td>
              <td class="right"><button class="link-btn danger" data-remove="${esc(i.slug)}" type="button">Remove</button></td>
            </tr>`).join('')}
          </tbody>
        </table>
      </div>`;

    body.querySelectorAll('[data-remove]').forEach((btn) => btn.addEventListener('click', () => {
      store.toggleWatch(btn.dataset.remove);
      toast('Removed from watchlist.', 'success');
      watchlistView(root, params, isActive);
    }));
  } catch (err) {
    if (!isActive()) return;
    body.innerHTML = alertBox(`<b>Could not load your watchlist.</b> ${esc(err.message)}`, 'danger', 'warning');
    toast(err.message, 'error');
  }
}
