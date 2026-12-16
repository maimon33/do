// Results map, shared by Discover and Saved: a pin per place (grouped), your location, and the cards of the
// tapped pin under the map. Leaflet is imported lazily so the list view never pays for it.
import { html, esc } from '../ui.js';
import { state, setPrefs } from '../store.js';
import { card, iconOf } from './common.js';
import { mapPoints } from '../mappoints.js';
import { t, loc } from '../i18n.js';

// CARTO basemaps need a key (?key=…, from window.DO_CONFIG.mapKey, set at build/dev time from MAP_API_KEY).
// Without one the tiles still load but carry an "API key required" watermark.
const TILES = { light: 'voyager', dark: 'dark_all' };
const tileUrl = (style) => {
  const key = window.DO_CONFIG?.mapKey;
  return `https://basemaps.cartocdn.com/rastertiles/${style}/{z}/{x}/{y}{r}.png${key ? `?key=${encodeURIComponent(key)}` : ''}`;
};
const ATTRIBUTION = '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> · © <a href="https://carto.com/attributions">CARTO</a>';

/** List / Map switch for a results header. */
export function viewToggle() {
  const v = state.prefs.resultsView === 'map' ? 'map' : 'list';
  return html`<div class="seg" role="group" aria-label="${t('view.aria')}">
    <button type="button" data-view="list" aria-pressed="${String(v === 'list')}"><span aria-hidden="true">☰</span> ${t('view.list')}</button>
    <button type="button" data-view="map" aria-pressed="${String(v === 'map')}"><span aria-hidden="true">🗺️</span> ${t('view.map')}</button>
  </div>`;
}
export const isMapView = () => state.prefs.resultsView === 'map';

/** Handles clicks on the switch and the "show list" button inside `root`. */
export function bindViewToggle(root) {
  root.addEventListener('click', (e) => {
    const v = e.target.closest('[data-view]')?.dataset.view;
    if (v && v !== state.prefs.resultsView) setPrefs({ resultsView: v });
  });
}

// One live map at a time. `memory` keeps the view and the picked pin across re-renders of the same results
// (weather refresh, saving a card), so the map doesn't jump back.
let live = null;
let memory = { sig: '', center: null, zoom: null, picked: null };

/** The map block's HTML. Call mountMap(root, results) after it is in the page. */
export function mapView(results) {
  const { groups, off } = mapPoints(results);
  if (!groups.length) {
    return html`<div class="empty-state"><b>${t('map.empty')}</b>${t('map.emptyBody')}<br><br>
      <button class="btn small" type="button" data-view="list">${t('map.showList')}</button></div>`;
  }
  return html`<div class="map-block">
    <div class="map" data-map dir="ltr" role="region" aria-label="${t('map.aria', { n: groups.length })}"><div class="map-loading">${t('map.loading')}</div></div>
    ${off ? html`<p class="map-note">${t(off === 1 ? 'map.off1' : 'map.off', { n: off })} <button type="button" class="link" data-view="list">${t('map.showList')}</button></p>` : ''}
    <div class="cards map-pick" data-map-pick aria-live="polite"></div>
  </div>`;
}

const pinHtml = (g, picked) => {
  const it = g.results[0].item || g.results[0];
  const n = g.results.length;
  return `<span class="pin${g.rank === 0 ? ' top' : ''}${picked ? ' picked' : ''}"><b>${esc(iconOf(it))}</b>${n > 1 ? `<i>${n}</i>` : ''}</span>`;
};

const isDark = () => {
  const th = document.documentElement.dataset.theme;
  return th ? th === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
};

/** Create the Leaflet map inside `root`'s [data-map]. `topPick` highlights the first result as the top pick. */
export async function mountMap(root, results, { topPick = true } = {}) {
  live?.remove();
  live = null;
  const el = root.querySelector('[data-map]');
  if (!el) return;
  const { groups } = mapPoints(results);
  const pickEl = root.querySelector('[data-map-pick]');
  const sig = groups.map((g) => `${g.key}:${g.results.length}`).join('|');
  if (sig !== memory.sig) memory = { sig, center: null, zoom: null, picked: groups[0]?.key ?? null };

  let L;
  try { L = await import('../lib/leaflet.js'); } catch {
    el.innerHTML = String(html`<div class="map-loading">${t('map.error')}</div>`);
    return;
  }
  if (!el.isConnected) return; // re-rendered while Leaflet was loading
  el.replaceChildren();

  const map = L.map(el, { zoomControl: true, attributionControl: false });
  live = map;
  L.control.attribution({ prefix: '<a href="https://leafletjs.com">Leaflet</a>' }).addAttribution(ATTRIBUTION).addTo(map);
  L.tileLayer(tileUrl(TILES[isDark() ? 'dark' : 'light']), { maxZoom: 19 }).addTo(map);

  const origin = state.prefs.location;
  const hasOrigin = origin?.lat != null && origin?.lon != null;
  if (hasOrigin) {
    L.circleMarker([origin.lat, origin.lon], { radius: 8, weight: 3, color: '#fff', fillColor: '#2f7cf6', fillOpacity: 1, interactive: false }).addTo(map);
  }

  const markers = new Map();
  const showPicked = () => {
    const g = groups.find((x) => x.key === memory.picked);
    if (!pickEl) return;
    pickEl.innerHTML = g ? String(html`${g.results.length > 1 ? html`<p class="map-here">${t('map.here', { n: g.results.length })}</p>` : ''}
      ${g.results.map((r, i) => card(r, i, { feature: topPick && g.rank === 0 && i === 0 }))}`) : '';
  };
  const pick = (key) => {
    const prev = markers.get(memory.picked);
    memory.picked = key;
    if (prev) prev.m.setIcon(prev.icon(false)).setZIndexOffset(prev.z);
    const cur = markers.get(key);
    if (cur) cur.m.setIcon(cur.icon(true)).setZIndexOffset(10000);
    showPicked();
  };

  // Draw the best-ranked last so it sits on top of its neighbours.
  [...groups].reverse().forEach((g) => {
    const icon = (picked) => L.divIcon({ className: 'pin-wrap', html: pinHtml(g, picked), iconSize: [38, 46], iconAnchor: [19, 45] });
    const z = (groups.length - g.rank) * 10;
    const first = g.results[0].item || g.results[0];
    const title = g.results.length > 1 ? `${loc(first, 'title')} +${g.results.length - 1}` : loc(first, 'title');
    const m = L.marker([g.lat, g.lon], { icon: icon(g.key === memory.picked), title, alt: title, riseOnHover: true, keyboard: true, zIndexOffset: g.key === memory.picked ? 10000 : z })
      .on('click', () => pick(g.key)).addTo(map);
    markers.set(g.key, { m, icon, z });
  });

  if (memory.center) map.setView(memory.center, memory.zoom, { animate: false });
  else {
    const pts = groups.map((g) => [g.lat, g.lon]);
    if (hasOrigin) pts.push([origin.lat, origin.lon]);
    if (pts.length === 1) map.setView(pts[0], 14);
    else map.fitBounds(pts, { padding: [36, 36], maxZoom: 15 });
  }
  map.on('moveend', () => { memory.center = map.getCenter(); memory.zoom = map.getZoom(); });
  showPicked();
  // The element can change size after mount (fonts, sticky header); let Leaflet re-measure once.
  requestAnimationFrame(() => map.invalidateSize());
}

