// App state: the user's choices (persisted), loaded data, and a tiny subscribe/notify loop.

const KEY = 'do:prefs:v1';
const SAVED = 'do:saved:v1';

export const CITIES = [
  { label: 'Tel Aviv', he: 'תל אביב', lat: 32.0809, lon: 34.7806 },
  { label: 'Jerusalem', he: 'ירושלים', lat: 31.7683, lon: 35.2137 },
  { label: 'Haifa', he: 'חיפה', lat: 32.794, lon: 34.9896 },
  { label: "Be'er Sheva", he: 'באר שבע', lat: 31.2518, lon: 34.7913 },
  { label: 'Ramat Gan', he: 'רמת גן', lat: 32.0684, lon: 34.8248 },
  { label: 'Herzliya', he: 'הרצליה', lat: 32.1624, lon: 34.8447 },
  { label: 'Ra\'anana', he: 'רעננה', lat: 32.1848, lon: 34.8713 },
  { label: 'Netanya', he: 'נתניה', lat: 32.3215, lon: 34.8532 },
  { label: 'Rishon LeZion', he: 'ראשון לציון', lat: 31.973, lon: 34.7925 },
  { label: 'Petah Tikva', he: 'פתח תקווה', lat: 32.0871, lon: 34.8875 },
  { label: 'Modi\'in', he: 'מודיעין', lat: 31.8969, lon: 35.0095 },
  { label: 'Rehovot', he: 'רחובות', lat: 31.8928, lon: 34.8113 },
  { label: 'Ashdod', he: 'אשדוד', lat: 31.8044, lon: 34.6553 },
  { label: 'Kfar Saba', he: 'כפר סבא', lat: 32.175, lon: 34.9069 },
  { label: 'Zichron Ya\'akov', he: 'זכרון יעקב', lat: 32.5722, lon: 34.9543 },
  { label: 'Tiberias', he: 'טבריה', lat: 32.7922, lon: 35.5312 },
  { label: 'Eilat', he: 'אילת', lat: 29.5577, lon: 34.9519 },
];

/** Display name of the stored location in the current language. */
export function placeName(loc, lang, mine) {
  if (loc.mode === 'gps') return mine;
  if (lang === 'he') return CITIES.find((c) => c.label === loc.label)?.he || loc.label;
  return loc.label;
}

const DEFAULTS = {
  when: 'today', date: null, duration: '2h', transport: 'car',
  moods: [], company: [], interests: [], budget: 'any',
  location: { ...CITIES[0], mode: 'default' },
  theme: 'auto', seed: 1,
  hebrewDates: false, // optional: show the Hebrew calendar date next to dates
  resultsView: 'list', // 'list' | 'map' — Discover and Saved
};

const read = (k, d) => { try { return { ...d, ...JSON.parse(localStorage.getItem(k) || '{}') }; } catch { return { ...d }; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } };

export const state = {
  prefs: read(KEY, DEFAULTS),
  saved: read(SAVED, {}),
  data: { manifest: null, items: [], holidays: [], stations: [], loading: true, error: null, weather: null, weatherFor: null },
  route: 'discover',
};

const subs = new Set();
export const subscribe = (f) => (subs.add(f), () => subs.delete(f));
let queued = false;
export function notify() {
  if (queued) return;
  queued = true;
  queueMicrotask(() => { queued = false; subs.forEach((f) => f(state)); });
}

export function setPrefs(patch) {
  state.prefs = { ...state.prefs, ...patch };
  write(KEY, state.prefs);
  notify();
}
export function resetPrefs() { setPrefs({ ...DEFAULTS, location: state.prefs.location, theme: state.prefs.theme, resultsView: state.prefs.resultsView }); }

export function toggleSaved(item) {
  if (state.saved[item.id]) delete state.saved[item.id];
  else state.saved[item.id] = { ...item, savedAt: new Date().toISOString() };
  write(SAVED, state.saved);
  notify();
  return !!state.saved[item.id];
}
