// Tiny view helpers: escaped HTML templates, bottom sheets (native <dialog>), toasts.

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c]);

class Raw { constructor(s) { this.s = s; } toString() { return this.s; } }
export const raw = (s) => new Raw(s);

/** html`<p>${value}</p>` escapes values; arrays are joined; raw() and nested html`` pass through. */
export function html(strings, ...vals) {
  let out = strings[0];
  vals.forEach((v, i) => { out += flat(v) + strings[i + 1]; });
  return new Raw(out);
}
const flat = (v) => (v == null || v === false ? '' : v instanceof Raw ? v.s : Array.isArray(v) ? v.map(flat).join('') : esc(v));

/** Open a bottom sheet. render(close) returns html; `[data-close]` buttons close it. Returns close(). */
export function sheet(render, { label = 'Dialog', onClose, className = '' } = {}) {
  const d = document.createElement('dialog');
  d.className = `sheet ${className}`;
  d.setAttribute('aria-label', label);
  d.setAttribute('closedby', 'any');
  const close = () => { if (d.open) d.close(); };
  const paint = () => { d.innerHTML = String(render(close, paint)); };
  paint();
  d.addEventListener('click', (e) => {
    if (e.target === d) return close(); // backdrop
    if (e.target.closest('[data-close]')) close();
  });
  d.addEventListener('close', () => { d.remove(); onClose?.(); });
  document.body.append(d);
  d.showModal();
  return Object.assign(close, { el: d, repaint: paint });
}

let toastTimer;
export function toast(text, { action, onAction, ms = 3200 } = {}) {
  const t = document.getElementById('toast');
  if (!t) return;
  t.innerHTML = String(html`${text}${action ? html`<button type="button">${action}</button>` : ''}`);
  if (action) t.querySelector('button').onclick = () => { t.hidePopover?.(); onAction?.(); };
  try { t.hidePopover?.(); t.showPopover?.(); } catch { /* old browsers: still visible via CSS */ }
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { try { t.hidePopover?.(); } catch { /* ignore */ } }, ms);
}

// A gradient per category so cards without photos still look alive.
const GRAD = {
  food: ['#ffd6a5', '#ff8f5a'], cinema: ['#2b2d5c', '#7a5cff'], art: ['#ffc8dd', '#cdb4ff'], culture: ['#e9d8a6', '#bb9457'],
  events: ['#ffadad', '#ff5d8f'], music: ['#a0c4ff', '#7b61ff'], nature: ['#b9fbc0', '#3fa37c'], beach: ['#a3e7fc', '#ffd166'],
  sport: ['#caffbf', '#2ec4b6'], family: ['#fff1a8', '#ffb4a2'], nightlife: ['#3a0ca3', '#f72585'], shopping: ['#fde4cf', '#f4978e'],
  wellness: ['#d8f3dc', '#95d5b2'], home: ['#ffe5d9', '#d8e2dc'], idea: ['#fff3b0', '#ffca3a'], movie: ['#22223b', '#9a8c98'],
};
export function gradient(item) {
  const [a, b] = GRAD[item.categories?.[0]] || GRAD[item.kind] || ['#f1e3d3', '#e7b892'];
  return `linear-gradient(135deg, ${a}, ${b})`;
}

export const priceLabel = (p) => (p == null ? null : p === 0 ? 'Free' : '₪'.repeat(p));
export const fmtDuration = (m) => (m == null ? null : m < 60 ? `~${m} min` : `~${Math.round(m / 30) / 2} h`.replace('.5', '½'));
