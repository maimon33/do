// Saved: things you hearted, kept on this device.
import { html } from '../ui.js';
import { state } from '../store.js';
import { card, bindCards } from './common.js';
import { t } from '../i18n.js';

export function renderSaved() {
  const list = Object.values(state.saved).sort((a, b) => (b.savedAt || '').localeCompare(a.savedAt || ''));
  return html`
  <section class="cal" id="main" aria-labelledby="saved-h">
    <div class="cal-head"><h1 id="saved-h">${t('saved.title')}</h1></div>
    ${list.length ? html`<div class="cards">${list.map((it, i) => card({ item: it, reasons: [] }, i))}</div>`
      : html`<div class="empty-state"><b>${t('saved.empty')}</b>${t('saved.emptyBody')}</div>`}
  </section>`;
}

export function bindSaved(root) {
  bindCards(root, (id) => { const it = state.data.items.find((x) => x.id === id) || state.saved[id]; return it && { item: it, reasons: [] }; });
}
