// Israeli cinema showtimes from seret.co.il (classic ASP pages, windows-1255 HTML, no key).
// movieTable.asp lists every screening per city and day; one item per film per cinema.
// Cinemas are placed at their city's centre (shared/places.js); chains with their own source are skipped.
import { eachLimit } from '../http.mjs';
import { cityInText } from '../../shared/places.js';
import { zonedToDate } from '../lib/ics.mjs';

const BASE = 'https://www.seret.co.il/movies';
const ENC = { encoding: 'windows-1255' };
const decode = (s) => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();

/** <select name=…> options → [{ value, text }] (skips placeholders). */
export function options(html, name) {
  const m = html.match(new RegExp(`<select[^>]*name="?${name}"?[^>]*>([\\s\\S]*?)</select>`, 'i'));
  if (!m) return [];
  return [...m[1].matchAll(/<option[^>]*value="?([^"\s>]*)"?[^>]*>([^<]*)/gi)]
    .map(([, value, text]) => ({ value, text: decode(text) })).filter((o) => o.value && o.value !== '0');
}

/** One movieTable.asp page → [{ time, late, tid, theatre, mid, title }]. */
export function parseRows(html) {
  const out = [];
  for (const block of html.split(/<div class="comboline"/i).slice(1)) {
    const tm = block.match(/class="TitGreen18" style="width:70px[^>]*>\s*(\d{1,2}):(\d{2})\s*(\(\*\))?/i);
    if (!tm) continue;
    let theatre = null;
    for (const a of block.matchAll(/<a href="?s_(theatres|movies)\.asp\?(?:tid|mid)=(\d+)"?[^>]*>([^<]+)<\/a>/gi)) {
      if (a[1].toLowerCase() === 'theatres') theatre = { tid: a[2], name: decode(a[3]) };
      else if (theatre) out.push({ time: [Number(tm[1]), Number(tm[2])], late: !!tm[3], tid: theatre.tid, theatre: theatre.name, mid: a[2], title: decode(a[3]) });
    }
  }
  return out;
}

/** newmovies.asp cards → Map(mid → { en, image }). */
export function parseCards(html) {
  const out = new Map();
  for (const card of html.split(/class="picAndDataCont"/i).slice(1)) {
    const mid = card.match(/s_movies\.asp\?MID=(\d+)/i)?.[1];
    if (!mid) continue;
    const en = card.match(/style="direction:ltr[^"]*"[^>]*title="([^"]*)"/i)?.[1];
    const img = card.match(/data-src="([^"]+)"/i)?.[1];
    out.set(mid, { en: en ? decode(en) : undefined, image: img ? new URL(img, `${BASE}/`).href : undefined });
  }
  return out;
}

export default {
  id: 'seret',
  label: 'Seret.co.il showtimes',
  description: 'Screenings at cinemas across Israel (Lev, Rav-Hen, Cinema City, Movieland, cinematheques…), one card per film per cinema.',
  kinds: ['movie'],
  configSchema: {
    days: { type: 'number', label: 'Days ahead', default: 7 },
    cities: { type: 'string', label: 'Seret city ids (comma separated, empty = all)', default: '' },
    exclude: { type: 'string', label: 'Skip cinemas matching (regex)', default: 'פלאנט' },
  },
  async fetch(source, { http, warn = () => {} }) {
    const c = { days: 7, cities: '', exclude: 'פלאנט', ...source.config };
    const form = await http.text(`${BASE}/movieTable.asp`, { ...ENC, fixture: 'seret-table.html' });
    const only = String(c.cities || '').split(',').map((x) => x.trim()).filter(Boolean);
    const cities = options(form, 'f_areaId').filter((o) => !only.length || only.includes(o.value));
    const days = options(form, 'd').map((o) => ({ value: o.value, date: o.text.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/) })).filter((o) => o.date).slice(0, c.days);
    if (!cities.length || !days.length) throw new Error('seret movieTable.asp: city or day list not found (page layout changed?)');

    const cards = await http.text(`${BASE}/newmovies.asp`, { ...ENC, fixture: 'seret-newmovies.html' }).then(parseCards)
      .catch((e) => { warn(`no English titles/posters: ${e.message}`); return new Map(); });

    const exclude = c.exclude ? new RegExp(c.exclude) : null;
    const shows = new Map();
    const unplaced = new Set();
    const jobs = cities.flatMap((city) => days.map((day) => ({ city, day })));
    const failed = await eachLimit(jobs, 3, async ({ city, day }) => {
      const html = await http.text(`${BASE}/movieTable.asp`, {
        ...ENC, method: 'POST', fixture: 'seret-rows.html',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ d: day.value, f_areaId: city.value }).toString(),
      });
      const [, dd, mm, yyyy] = day.date.map(Number);
      for (const r of parseRows(html)) {
        if (exclude?.test(r.theatre)) continue;
        const place = cityInText(r.theatre) || cityInText(city.text.split('/')[0].replace(/-/g, ' '));
        if (!place) { unplaced.add(r.theatre); continue; }
        const at = zonedToDate(yyyy, mm, dd + (r.late && r.time[0] < 6 ? 1 : 0), r.time[0], r.time[1], 0, 'Asia/Jerusalem').toISOString();
        const key = `${r.mid}-${r.tid}`;
        if (!shows.has(key)) shows.set(key, { ...r, place, times: new Set() });
        shows.get(key).times.add(at);
      }
    });
    if (failed.length) warn(`${failed.length} of ${jobs.length} city/day pages failed (first: ${failed[0].error.message})`);
    if (failed.length === jobs.length) throw new Error(`all seret pages failed: ${failed[0].error.message}`);
    if (unplaced.size) warn(`${unplaced.size} cinemas skipped, city unknown: ${[...unplaced].slice(0, 5).join(', ')}`);
    if (!shows.size && !failed.length) throw new Error('seret: no screenings parsed (page layout changed?)');

    return [...shows.values()].map((s) => {
      const card = cards.get(s.mid) || {};
      const showtimes = [...s.times].sort().map((at) => ({ at }));
      return {
        id: `${s.mid}-${s.tid}`,
        kind: 'movie',
        title: card.en || s.title,
        subtitle: s.theatre,
        image: card.image,
        url: `${BASE}/s_movies.asp?MID=${s.mid}`,
        city: s.place.en,
        lat: s.place.lat,
        lon: s.place.lon,
        start: showtimes[0].at,
        duration: 140,
        showtimes,
        categories: ['cinema'],
        moods: ['chill', 'cozy'],
        indoor: true,
        price: 2,
        tags: ['showtimes'],
        he: { title: s.title, subtitle: s.theatre, city: s.place.he },
        extra: { theatreUrl: `${BASE}/s_theatres.asp?TID=${s.tid}` },
      };
    });
  },
};
