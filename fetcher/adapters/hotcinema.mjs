// Hot Cinema showtimes — the JSON their theater pages load (no key, undocumented). Theaters and posters come
// from the homepage; one request per theater returns every upcoming screening.
import { eachLimit } from '../http.mjs';
import { cityInText } from '../../shared/places.js';
import { israelTime } from './planet.mjs';

const BASE = 'https://www.hotcinema.co.il';
const decode = (s) => s.replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();

export function parseHome(html) {
  const theaters = new Map();
  for (const [, id, name] of html.matchAll(/href="\/theater\/(\d+)"[^>]*>([^<]{3,})</g)) theaters.set(id, decode(name));
  const movies = new Map();
  for (const [, id, poster, page] of html.matchAll(/"ID":(\d+),"Name":"[^"]*","ExportCode":[^,]*,"Poster":"([^"]*)","PageUrl":"([^"]*)"/g)) movies.set(Number(id), { poster, page });
  return { theaters, movies };
}

export default {
  id: 'hotcinema',
  label: 'Hot Cinema showtimes',
  description: 'Screenings at Hot Cinema theaters (Modi\'in, Kiryon, Ashdod, Haifa, Petah Tikva, Kfar Saba…) with booking links.',
  kinds: ['movie', 'event'],
  configSchema: { days: { type: 'number', label: 'Days ahead', default: 7 } },
  async fetch(source, { http, now, warn = () => {} }) {
    const days = source.config?.days ?? 7;
    const until = now.getTime() + days * 864e5;
    const { theaters, movies } = parseHome(await http.text(`${BASE}/`, { fixture: 'hotcinema-home.html' }));
    if (!theaters.size) throw new Error('no theaters on the Hot Cinema homepage: the layout may have changed');

    const shows = new Map();
    const failed = await eachLimit([...theaters], 3, async ([tid, name]) => {
      const body = await http.json(`${BASE}/tickets/TheaterEvents2?movieid=0&date=&theatreid=${tid}&time=&type=`, { fixture: 'hotcinema-events.json' });
      if (!Array.isArray(body?.TheaterEvents)) throw new Error('unexpected TheaterEvents response');
      for (const m of body.TheaterEvents) for (const d of m.Dates || []) {
        const at = israelTime(d.Date);
        if (Date.parse(at) > until) continue;
        const key = `${m.MovieId}-${tid}`;
        if (!shows.has(key)) shows.set(key, { tid, name, m, list: new Map(), show: false, dubbed: false });
        const s = shows.get(key);
        s.show ||= !!d.IsPreformance;
        s.dubbed ||= !!d.DubbedLanguage;
        s.list.set(d.EventId, { at, url: `${BASE}/order?theaterId=${tid}&eventId=${d.EventId}`, tags: [d.Is3D && '3d', d.IsVIP && 'vip', d.DubbedLanguage && 'dubbed', d.SubtitledLanguage && 'subtitled'].filter(Boolean) });
      }
    });
    if (failed.length) warn(`${failed.length} of ${theaters.size} theaters failed (first: ${failed[0].error.message})`);
    if (failed.length === theaters.size) throw new Error(`all Hot Cinema requests failed: ${failed[0].error.message}`);

    return [...shows.values()].map(({ tid, name, m, list, show, dubbed }) => {
      const place = cityInText(name.replace(/hot cinema|dream stage|גרנד/gi, ''));
      if (!place) { warn(`no town for Hot Cinema theater "${name}"`); return null; }
      const info = movies.get(m.MovieId);
      const showtimes = [...list.values()];
      return {
        id: `${m.MovieId}-${tid}`,
        kind: show ? 'event' : 'movie',
        title: m.MovieName,
        subtitle: `Hot Cinema ${place.en}`,
        image: info?.poster ? `${BASE}/images/${encodeURIComponent(info.poster)}?w=270&h=392&mode=crop` : undefined,
        url: `${BASE}${info?.page || `/theater/${tid}`}`,
        city: place.en,
        lat: place.lat,
        lon: place.lon,
        start: showtimes.map((s) => s.at).sort()[0],
        duration: show ? 100 : 140,
        showtimes,
        categories: show ? ['events', 'culture'] : ['cinema', ...(dubbed ? ['family'] : [])],
        moods: show ? ['social', 'festive'] : ['chill', 'cozy'],
        audience: dubbed && !show ? ['kids', 'partner', 'friends', 'solo'] : undefined,
        indoor: true,
        price: 2,
        tags: ['showtimes', 'hotcinema'],
        he: { title: m.MovieName, subtitle: name, city: place.he },
      };
    }).filter(Boolean);
  },
};
