// The one item shape every adapter produces and the client consumes.
//
// {
//   id        "<sourceId>:<stable id>"            required
//   source    source id                              required (set by the fetcher)
//   kind      event | place | food | movie | idea | holiday | station
//   title     string                                 required
//   subtitle, description, url, image, address, city, phone, hours (raw OSM opening_hours)
//   categories [interest ids]   moods [mood ids]   audience [company ids]   tags [free text]
//   indoor    true | false | null (either)          price 0..3 | null       duration minutes | null
//   start/end ISO datetimes (events, holidays)       allDay boolean
//   lat/lon   numbers                                 adult boolean (bars, clubs: hidden with kids)
//   slot      [fromHour, toHour] when it is open / makes sense (to may pass 24: [18, 26]); see shared/hours.js
//   weather   'sun' | 'hot' | null (needs nice / hot weather)
//   holidays  [holiday names this fits, e.g. "Chanukah"]
//   showtimes [{ at: ISO, url?, tags? }] — screenings of a movie at this item's cinema, sorted, max 80
//   extra     small adapter-specific object (rating, release date, genres...)
//   he        { title, subtitle, description, address, city } — Hebrew text when the source has it
// }
import { INTERESTS, MOODS, COMPANY, KINDS } from './taxonomy.js';

const INTEREST_IDS = new Set(INTERESTS.map((x) => x.id));
const MOOD_IDS = new Set(MOODS.map((x) => x.id));
const COMPANY_IDS = new Set(COMPANY.map((x) => x.id));
const KIND_IDS = new Set(KINDS);

const str = (v, max = 400) => {
  if (v == null) return undefined;
  const s = String(v).replace(/\s+/g, ' ').trim();
  return s ? (s.length > max ? `${s.slice(0, max - 1)}…` : s) : undefined;
};
const list = (v, allowed) => {
  const arr = (Array.isArray(v) ? v : v == null ? [] : String(v).split(',')).map((x) => String(x).trim().toLowerCase()).filter(Boolean);
  return [...new Set(allowed ? arr.filter((x) => allowed.has(x)) : arr)];
};
const num = (v) => (v == null || v === '' || !Number.isFinite(Number(v)) ? undefined : Number(v));
const iso = (v) => {
  if (!v) return undefined;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? undefined : (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : d.toISOString());
};
const httpUrl = (v) => {
  const s = str(v, 1000);
  if (!s) return undefined;
  try { const u = new URL(s); return /^https?:$/.test(u.protocol) ? u.href : undefined; } catch { return undefined; }
};

/** Clean one raw item. Returns null when it can't be used (no title, bad kind). */
export function normalizeItem(raw, { source, defaults = {} } = {}) {
  const r = { ...defaults, ...raw };
  const title = str(r.title, 160);
  const kind = KIND_IDS.has(r.kind) ? r.kind : null;
  if (!title || !kind) return null;
  const lat = num(r.lat), lon = num(r.lon);
  const hasGeo = lat != null && lon != null && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && !(lat === 0 && lon === 0);
  const price = num(r.price);
  const item = {
    id: `${source}:${str(r.id, 200) || slug(title + (r.start || ''))}`,
    source,
    kind,
    title,
    subtitle: str(r.subtitle, 160),
    description: str(r.description, 600),
    url: httpUrl(r.url),
    image: httpUrl(r.image),
    address: str(r.address, 200),
    city: str(r.city, 80),
    phone: str(r.phone, 40),
    hours: str(r.hours, 200),
    categories: list(r.categories, INTEREST_IDS),
    moods: list(r.moods, MOOD_IDS),
    audience: list(r.audience, COMPANY_IDS),
    tags: list(r.tags).slice(0, 12),
    holidays: (Array.isArray(r.holidays) ? r.holidays : []).map((h) => str(h, 60)).filter(Boolean),
    indoor: r.indoor === true || r.indoor === false ? r.indoor : null,
    price: price == null ? null : Math.max(0, Math.min(3, Math.round(price))),
    duration: num(r.duration) ?? null,
    start: iso(r.start),
    end: iso(r.end),
    allDay: !!r.allDay || undefined,
    lat: hasGeo ? round(lat, 5) : undefined,
    lon: hasGeo ? round(lon, 5) : undefined,
    adult: r.adult ? true : undefined,
    slot: slotOf(r.slot),
    weather: r.weather === 'sun' || r.weather === 'hot' ? r.weather : undefined,
    icon: str(r.icon, 8),
    showtimes: showtimesOf(r.showtimes),
    extra: r.extra && typeof r.extra === 'object' ? r.extra : undefined,
    he: hebrew(hebrewMain(r)),
  };
  return compact(item);
}

// Hebrew niqqud and cantillation marks make text harder to read in UI; keep the maqaf (U+05BE).
export const stripNiqqud = (s) => s.replace(/[\u0591-\u05BD\u05BF-\u05C7]/g, '');
export const isHebrew = (s) => /[\u0590-\u05FF]/.test(String(s || ''));

// A Hebrew source puts Hebrew in the main fields: keep a copy in `he` so the AI translator knows the English is missing.
function hebrewMain(r) {
  const he = { ...(r.he && typeof r.he === 'object' ? r.he : {}) };
  for (const f of ['title', 'subtitle', 'description', 'address']) if (!he[f] && isHebrew(r[f])) he[f] = r[f];
  return he;
}

function hebrew(h) {
  if (!h || typeof h !== 'object') return undefined;
  const out = {};
  for (const [k, max] of [['title', 160], ['subtitle', 160], ['description', 600], ['address', 200], ['city', 80]]) {
    const v = str(h[k], max);
    if (v) out[k] = stripNiqqud(v);
  }
  return Object.keys(out).length ? out : undefined;
}

/** Drop null / undefined / empty-array fields (null indoor = either, null price = unknown) to keep published JSON small. */
export function compact(o) {
  for (const k of Object.keys(o)) {
    const v = o[k];
    if (v == null || (Array.isArray(v) && !v.length)) delete o[k];
  }
  return o;
}

export const slug = (s) => String(s).toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 80) || 'x';
function showtimesOf(v) {
  if (!Array.isArray(v)) return undefined;
  const seen = new Set();
  return v.map((s) => compact({ at: iso(s?.at), url: httpUrl(s?.url), tags: list(s?.tags).slice(0, 6) }))
    .filter((s) => s.at && !seen.has(s.at + (s.tags || '')) && seen.add(s.at + (s.tags || '')))
    .sort((a, b) => a.at.localeCompare(b.at)).slice(0, 80);
}
const slotOf = (v) => (Array.isArray(v) && v.length === 2 && v.every(Number.isFinite) && v[0] >= 0 && v[0] < v[1] && v[1] <= 30 ? [v[0], v[1]] : undefined);
const round = (n, d) => Math.round(n * 10 ** d) / 10 ** d;

/** Share of "useful" fields present, 0..1 — feeds the source quality score. */
export function completeness(item) {
  const want = item.kind === 'event' ? ['start', 'url', 'description', 'lat'] :
    item.kind === 'idea' ? ['description', 'categories', 'moods', 'duration'] :
    item.kind === 'movie' ? ['image', 'description', 'start'] :
    item.kind === 'holiday' ? ['start'] :
    ['lat', 'categories', 'address', 'hours', 'url'];
  return want.filter((k) => item[k] != null && !(Array.isArray(item[k]) && !item[k].length)).length / want.length;
}
