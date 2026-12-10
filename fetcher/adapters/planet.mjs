// Planet cinemas (Yes Planet) showtimes — the Quickbook JSON API their website uses (no key, undocumented).
// One item per film per cinema, with every screening in the next `days` days and its booking link.
import { eachLimit } from '../http.mjs';
import { zonedToDate } from '../lib/ics.mjs';
import { cityInText } from '../../shared/places.js';

const FORMATS = ['imax', '4dx', '3d', 'vip', 'screenx'];
const tagsOf = (ev) => [
  ...FORMATS.filter((f) => ev.attributeIds?.includes(f)),
  ev.attributeIds?.includes('dubbed') ? 'dubbed' : null,
  ev.attributeIds?.includes('subbed') ? 'subtitled' : null,
].filter(Boolean);

export default {
  id: 'planet',
  label: 'Planet cinema showtimes',
  description: 'Screenings with booking links from chains on the Quickbook platform: Planet (default) and Rav-Hen (path rh, tenant 10104).',
  kinds: ['movie'],
  configSchema: {
    tenant: { type: 'string', label: 'Quickbook tenant id', default: '10100' },
    base: { type: 'string', label: 'Site', default: 'https://www.planetcinema.co.il' },
    path: { type: 'string', label: 'API path prefix', default: 'il' },
    brand: { type: 'string', label: 'Chain name', default: 'Planet' },
    days: { type: 'number', label: 'Days ahead', default: 7 },
  },
  async fetch(source, { http, now, warn = () => {} }) {
    const c = { tenant: '10100', base: 'https://www.planetcinema.co.il', path: 'il', brand: 'Planet', days: 7, ...source.config };
    const api = `${c.base}/${c.path}/data-api-service/v1/quickbook/${c.tenant}`;
    const ymd = (d) => d.toLocaleDateString('sv-SE', { timeZone: 'Asia/Jerusalem' });
    const dates = Array.from({ length: c.days }, (_, i) => ymd(new Date(now.getTime() + i * 864e5)));

    const cinemas = (await http.json(`${api}/cinemas/with-event/until/${dates.at(-1)}`, { fixture: 'planet-cinemas.json' }))?.body?.cinemas;
    if (!Array.isArray(cinemas)) throw new Error(`unexpected response from ${c.brand} (cinemas list missing): the API may have changed`);

    const films = new Map(), english = new Map(), shows = new Map();
    const jobs = cinemas.flatMap((cin) => dates.flatMap((date) => ['he', 'en'].map((lang) => ({ cin, date, lang }))));
    const failed = await eachLimit(jobs, 4, async ({ cin, date, lang }) => {
      const url = `${api}/film-events/in-cinema/${cin.id}/at-date/${date}${lang === 'en' ? '?attr=&lang=en_GB' : ''}`;
      const body = (await http.json(url, { fixture: `planet-events-${lang}.json` }))?.body;
      if (!Array.isArray(body?.films) || !Array.isArray(body?.events)) throw new Error('unexpected film-events response');
      for (const f of body.films) (lang === 'en' ? english : films).set(f.id, f);
      if (lang === 'en') return;
      for (const ev of body.events) {
        const key = `${ev.filmId}@${cin.id}`;
        if (!shows.has(key)) shows.set(key, { cin, filmId: ev.filmId, list: new Map() });
        shows.get(key).list.set(ev.id, { at: `${ev.eventDateTime}`, url: ev.soldOut ? undefined : ev.bookingLink, tags: tagsOf(ev) });
      }
    });
    if (failed.length) warn(`${failed.length} of ${jobs.length} requests failed (first: ${failed[0].error.message})`);
    if (failed.length === jobs.length) throw new Error(`all ${c.brand} requests failed: ${failed[0].error.message}`);

    return [...shows.values()].map(({ cin, filmId, list }) => {
      const f = films.get(filmId) || english.get(filmId);
      if (!f) return null;
      const en = english.get(filmId);
      const attrs = f.attributeIds || [];
      const family = attrs.includes('family') || attrs.includes('animation');
      const adult = attrs.includes('18-plus');
      const showtimes = [...list.values()].map((s) => ({ ...s, at: israelTime(s.at) }));
      const place = cityInText(cin.addressInfo?.city);
      return {
        id: `${filmId}-${cin.id}`,
        kind: 'movie',
        title: en?.name || f.name,
        subtitle: `${c.brand} ${(cin.link?.split('/').pop() || '').replace(/_/g, ' ').replace(/\b\w/g, (x) => x.toUpperCase())}`.trim(),
        image: f.posterLink,
        url: f.link,
        address: cin.address?.split(',')[0],
        city: place?.en || cin.addressInfo?.city,
        lat: cin.latitude,
        lon: cin.longitude,
        start: showtimes.map((s) => s.at).sort()[0],
        duration: f.length ? f.length + 20 : 140,
        showtimes,
        categories: ['cinema', ...(family ? ['family'] : [])],
        moods: ['chill', 'cozy', ...(attrs.includes('comedy') ? ['social'] : []), ...(attrs.includes('action') ? ['adventurous'] : [])],
        audience: family ? ['kids', 'partner', 'friends', 'solo'] : adult ? ['partner', 'friends', 'solo'] : undefined,
        adult: adult || undefined,
        indoor: true,
        price: 2,
        tags: ['showtimes', c.brand.toLowerCase().replace(/\W/g, '')],
        he: { title: f.name, subtitle: cin.displayName, city: place?.he },
        extra: { release: f.releaseDate?.slice(0, 10), trailer: f.videoLink },
      };
    }).filter(Boolean);
  },
};

/** "2026-12-11T10:30:00" in Israel local time → ISO UTC. */
export const israelTime = (local) => { const [y, mo, d, h, mi] = local.match(/\d+/g).map(Number); return zonedToDate(y, mo, d, h, mi, 0, 'Asia/Jerusalem').toISOString(); };
