// Loads the published catalog (manifest + per-source files, only the map tiles near you) and live weather.
import { state, notify } from './store.js';

const base = () => (window.DO_CONFIG?.dataBase || '/data').replace(/\/$/, '');
const loaded = new Map(); // file path -> items
const NEAR_DEG = 0.6; // load tiles whose box is within ~60 km

async function getJson(url) {
  const res = await fetch(url, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return res.json();
}

export async function loadCatalog() {
  const d = state.data;
  try {
    d.manifest = await getJson(`${base()}/manifest.json`);
    await loadFiles();
    d.error = null;
  } catch (e) {
    d.error = navigator.onLine ? 'error.load' : 'error.offline'; // i18n keys
    console.warn('[data]', e);
  } finally {
    d.loading = false;
    notify();
  }
}

/** (Re)load the files we need for the current location. Cheap when nothing changed. */
export async function loadFiles() {
  const d = state.data;
  const m = d.manifest;
  if (!m) return;
  const { lat, lon } = state.prefs.location;
  const want = [];
  for (const src of m.sources) {
    for (const f of src.files || []) {
      if (f.bbox) {
        const [s, w, n, e] = f.bbox;
        if (lat < s - NEAR_DEG || lat > n + NEAR_DEG || lon < w - NEAR_DEG || lon > e + NEAR_DEG) continue;
      }
      want.push(f.path);
    }
  }
  const missing = want.filter((p) => !loaded.has(p));
  await Promise.all(missing.map(async (p) => {
    try { loaded.set(p, (await getJson(`${base()}/${p}`)).items || []); } catch (e) { console.warn('[data]', p, e.message); }
  }));
  const all = want.flatMap((p) => loaded.get(p) || []);
  d.items = all.filter((i) => i.kind !== 'holiday' && i.kind !== 'station');
  d.holidays = all.filter((i) => i.kind === 'holiday');
  d.stations = all.filter((i) => i.kind === 'station');
  d.weights = Object.fromEntries(m.sources.map((s) => [s.id, s.weight ?? 0.6]));
  d.sourceById = Object.fromEntries(m.sources.map((s) => [s.id, s]));
  notify();
}

// ---------------- weather ----------------
const WMO = [
  [[0], '☀️', 'Clear'], [[1, 2], '🌤️', 'Partly cloudy'], [[3], '☁️', 'Cloudy'], [[45, 48], '🌫️', 'Fog'],
  [[51, 53, 55, 56, 57], '🌦️', 'Drizzle'], [[61, 63, 65, 66, 67], '🌧️', 'Rain'], [[71, 73, 75, 77, 85, 86], '🌨️', 'Snow'],
  [[80, 81, 82], '🌦️', 'Showers'], [[95, 96, 99], '⛈️', 'Thunderstorms'],
];
const wmo = (c) => WMO.find(([codes]) => codes.includes(c)) || [[], '🌡️', ''];
let forecast = null; // { key, at, hourly }

export async function loadWeather() {
  const src = state.data.manifest?.sources?.find((s) => s.client?.role === 'weather');
  if (!src?.client?.urlTemplate) return;
  const { lat, lon } = state.prefs.location;
  const key = `${lat.toFixed(2)},${lon.toFixed(2)}`;
  if (forecast?.key === key && Date.now() - forecast.at < 30 * 60e3) return;
  try {
    const url = src.client.urlTemplate.replace('{lat}', lat.toFixed(4)).replace('{lon}', lon.toFixed(4));
    const data = await getJson(url);
    forecast = { key, at: Date.now(), hourly: data.hourly, attribution: src.attribution };
    notify();
  } catch (e) { console.warn('[weather]', e.message); }
}

/** Summary for [start, end]: { rainProb, maxTemp, minTemp, icon, label } or null. */
export function weatherFor(start, end) {
  const h = forecast?.hourly;
  if (!h?.time?.length) return null;
  const idx = [];
  h.time.forEach((t, i) => { const d = new Date(t); if (d >= new Date(start.getTime() - 3600e3) && d <= end) idx.push(i); });
  if (!idx.length) return null;
  const temps = idx.map((i) => h.temperature_2m[i]).filter((x) => x != null);
  const rain = idx.map((i) => h.precipitation_probability?.[i] ?? 0);
  const codes = idx.map((i) => h.weather_code?.[i] ?? 0);
  const worst = codes.reduce((a, b) => (b > a ? b : a), 0);
  const [, icon, label] = wmo(worst);
  const night = start.getHours() >= 18 || start.getHours() < 6;
  return { rainProb: Math.max(...rain), maxTemp: Math.max(...temps), minTemp: Math.min(...temps), icon: night && worst <= 2 ? '🌙' : icon, label };
}
