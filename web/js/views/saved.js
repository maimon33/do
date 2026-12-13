// Saved: things you hearted, kept on this device. List or map.
import { html } from '../ui.js';
import { state } from '../store.js';
import { card, bindCards } from './common.js';
import { viewToggle, bindViewToggle, isMapView, mapView, mountMap } from './map.js';
import { t } from '../i18n.js';

const savedList = () => Object.values(state.saved).sort((a, b) => (b.savedAt || '').localeCompare(a.savedAt || ''));
const asResults = (list) => list.map((it) => ({ item: it, reasons: [] }));

export function renderSaved() {
  const list = savedList();
  return html`
  <section class="cal" id="main" aria-labelledby="saved-h">
    <div class="cal-head"><h1 id="saved-h">${t('saved.title')}</h1>${list.length ? viewToggle() : ''}</div>
    ${!list.length ? html`<div class="empty-state"><b>${t('saved.empty')}</b>${t('saved.emptyBody')}</div>`
      : isMapView() ? mapView(asResults(list))
      : html`<div class="cards">${list.map((it, i) => card({ item: it, reasons: [] }, i))}</div>`}
  </section>`;
}

export function bindSaved(root) {
  bindCards(root, (id) => { const it = state.data.items.find((x) => x.id === id) || state.saved[id]; return it && { item: it, reasons: [] }; });
  bindViewToggle(root);
  if (root.querySelector('[data-map]')) mountMap(root, asResults(savedList()), { topPick: false });
}
