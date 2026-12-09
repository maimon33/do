// Places from OpenStreetMap through the Overpass API. No key; be gentle (one query per source per run).
import { osmTraits } from '../../shared/taxonomy.js';
import { isHebrew } from '../../shared/schema.js';

export default {
  id: 'overpass',
  label: 'OpenStreetMap places (Overpass)',
  description: 'Venues, parks, beaches, museums, restaurants or stations from OSM tags inside an area.',
  kinds: ['place', 'food', 'station'],
  configSchema: {
    filters: { type: 'list', label: 'Overpass tag filters', default: ['["tourism"="museum"]'], help: 'One per line, e.g. ["amenity"="cinema"] or ["leisure"="park"]["name"]' },
    bbox: { type: 'json', label: 'Area bbox [south, west, north, east]', default: null, help: 'Empty = the registry default area' },
    named: { type: 'bool', label: 'Only named features', default: true },
    endpoint: { type: 'string', label: 'Overpass endpoint', default: 'https://overpass-api.de/api/interpreter' },
    limit: { type: 'number', label: 'Max items', default: 20000 },
  },
  async fetch(source, { http, area }) {
    const c = { named: true, endpoint: 'https://overpass-api.de/api/interpreter', limit: 20000, ...source.config };
    const bbox = c.bbox || area?.bbox;
    if (!Array.isArray(bbox) || bbox.length !== 4) throw new Error('config.bbox (or registry defaults.area.bbox) is required');
    const filters = (c.filters || []).map((f) => String(f).trim()).filter(Boolean);
    if (!filters.length) throw new Error('config.filters is empty');
    for (const f of filters) if (!/^(\[[^\]]+\])+$/.test(f)) throw new Error(`bad filter ${f}`);
    const b = bbox.join(',');
    const query = `[out:json][timeout:180];(${filters.map((f) => `nwr${f}${c.named ? '["name"]' : ''}(${b});`).join('')});out center tags ${Number(c.limit) || 20000};`;
    const data = await http.json(c.endpoint, {
      method: 'POST', body: new URLSearchParams({ data: query }), headers: { 'content-type': 'application/x-www-form-urlencoded' },
      fixture: source.config?.fixture || 'overpass-places.json', timeout: 200_000,
    });
    const out = [];
    const tests = filters.map(parseFilter);
    for (const el of data.elements || []) {
      const t = el.tags || {};
      if (!tests.some((test) => test(t))) continue; // only what this source asked for
      const traits = osmTraits(t);
      if (!traits) continue;
      const lat = el.lat ?? el.center?.lat, lon = el.lon ?? el.center?.lon;
      const name = t['name:en'] || t.name;
      if (!name || lat == null) continue;
      const addr = [t['addr:street'] && `${t['addr:street']} ${t['addr:housenumber'] || ''}`.trim(), t['addr:city']].filter(Boolean).join(', ');
      const cuisine = t.cuisine ? t.cuisine.split(';').map((x) => x.replace(/_/g, ' ')).slice(0, 3) : [];
      const kids = t.playground || t['kids_area'] === 'yes' || t.tourism === 'zoo';
      out.push({
        id: `${el.type[0]}${el.id}`,
        kind: traits.kind,
        title: name,
        subtitle: t['name:en'] && t.name !== t['name:en'] ? t.name : cuisine.length ? cuisine.join(' · ') : undefined,
        description: t.description || t['description:en'],
        categories: traits.categories,
        moods: traits.moods,
        audience: traits.audience || (kids ? ['kids'] : undefined),
        indoor: traits.indoor,
        duration: traits.duration,
        price: t.fee === 'no' ? 0 : traits.price,
        adult: traits.adult,
        weather: traits.weather,
        icon: traits.icon,
        slot: traits.slot,
        hours: t.opening_hours,
        url: t.website || t['contact:website'] || (t.wikipedia ? wiki(t.wikipedia) : undefined),
        phone: t.phone || t['contact:phone'],
        address: addr || undefined,
        city: t['addr:city'],
        lat, lon,
        he: {
          title: t['name:he'] || (isHebrew(t.name) ? t.name : undefined),
          city: t['addr:city:he'] || (isHebrew(t['addr:city']) ? t['addr:city'] : undefined),
          address: isHebrew(t['addr:street']) ? `${t['addr:street']} ${t['addr:housenumber'] || ''}`.trim() : t['addr:street:he'],
          description: t['description:he'],
        },
        tags: [...cuisine, t.wheelchair === 'yes' ? 'wheelchair' : null, t.station === 'light_rail' ? 'light rail' : null, t.kosher || t['diet:kosher'] === 'yes' ? 'kosher' : null].filter(Boolean),
        extra: traits.kind === 'station' ? { station: t.station || 'train', operator: t.operator } : undefined,
      });
    }
    return out;
  },
};
// ["k"="v"] / ["k"] / ["k"~"re"] / ["k"!="v"] chains -> predicate on a tag object
export function parseFilter(f) {
  const parts = [...f.matchAll(/\["([^"]+)"(?:(=|!=|~)"([^"]*)")?\]/g)].map(([, k, op, v]) => ({ k, op, v }));
  return (tags) => parts.every(({ k, op, v }) => (!op ? tags[k] != null : op === '=' ? tags[k] === v : op === '!=' ? tags[k] !== v : new RegExp(v).test(tags[k] || '')));
}
const wiki = (w) => { const [lang, ...rest] = w.split(':'); return rest.length ? `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(rest.join(':').replace(/ /g, '_'))}` : undefined; };
