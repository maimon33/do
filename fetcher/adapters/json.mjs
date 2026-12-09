// Generic JSON API with a field mapping: municipality open data (CKAN), venue APIs, custom feeds...
// Secrets: write ${env.NAME} in url/headers; the value comes from the fetcher environment (GitHub secret).
export default {
  id: 'json',
  label: 'JSON API (field mapping)',
  description: 'Pull a JSON list from any URL and map its fields onto items.',
  kinds: ['event', 'place', 'food', 'idea'],
  configSchema: {
    url: { type: 'string', label: 'URL', default: '', help: 'May include ${env.MY_KEY}' },
    headers: { type: 'json', label: 'Headers', default: {} },
    itemsPath: { type: 'string', label: 'Path to the list', default: '', help: 'Dot path, e.g. result.records (empty = root array)' },
    kind: { type: 'select', label: 'Item kind', default: 'event', options: ['event', 'place', 'food', 'idea'] },
    map: { type: 'json', label: 'Field map', default: { id: 'id', title: 'name', start: 'start', end: 'end', lat: 'lat', lon: 'lon', url: 'url', description: 'description', address: 'address' }, help: 'item field -> dot path in each record. Hebrew: "he.title", "he.description"…' },
    categories: { type: 'list', label: 'Categories', default: ['events'] },
    moods: { type: 'list', label: 'Moods', default: [] },
    audience: { type: 'list', label: 'Audience', default: [] },
  },
  async fetch(source, { http, env }) {
    const c = source.config || {};
    if (!c.url) throw new Error('config.url is required');
    const sub = (s) => String(s).replace(/\$\{env\.([A-Z0-9_]+)\}/g, (_, k) => { if (!env[k]) throw new Error(`missing env ${k}`); return env[k]; });
    const headers = Object.fromEntries(Object.entries(c.headers || {}).map(([k, v]) => [k, sub(v)]));
    const data = await http.json(sub(c.url), { headers, fixture: c.fixture || 'json-feed.json' });
    const list = c.itemsPath ? get(data, c.itemsPath) : data;
    if (!Array.isArray(list)) throw new Error(`itemsPath "${c.itemsPath || '(root)'}" is not an array`);
    const map = c.map || {};
    return list.map((rec) => {
      const item = { kind: c.kind || 'event', categories: c.categories, moods: c.moods, audience: c.audience };
      for (const [field, path] of Object.entries(map)) {
        const v = get(rec, path);
        if (v != null && v !== '') setPath(item, field, v); // targets may be nested, e.g. "he.title"
      }
      return item;
    });
  },
};
export const get = (obj, path) => String(path).split('.').filter(Boolean).reduce((o, k) => (o == null ? undefined : o[k]), obj);
const setPath = (obj, path, v) => { const ks = path.split('.'); let o = obj; for (const k of ks.slice(0, -1)) o = o[k] ||= {}; o[ks.at(-1)] = v; };
