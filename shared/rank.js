// The recommendation engine. Pure and synchronous: runs on the phone, and in tests.
//
// rank(items, ctx) -> [{ item, score, reasons: [{ k, p, tone }], travel }]
// Reasons are keys + params; the client turns them into words in the user's language (web/js/i18n.js).
//
// ctx = {
//   window:     { start: Date, end: Date, budget: minutes, multiDay }
//   origin:     { lat, lon } | null
//   transport:  'walk' | 'bike' | 'transit' | 'train' | 'car' | 'home'
//   interests:  [interest ids]   (empty = anything)
//   moods:      [mood ids]       company: [company ids]   budget: 'any' | 'free' | 'low' | 'mid'
//   weather:    { rainProb, maxTemp, minTemp, label } | null
//   rest:       [{ start: Date, end: Date, title }]   Shabbat / holiday rest periods
//   holidays:   [{ title, start, end }]               holidays overlapping the window
//   stations:   [items of kind station]
//   weights:    { sourceId: 0..1 }                     admin weight × measured quality
//   seed:       number (shuffle)
//   limit:      number
// }
import { TRANSPORT, BUDGET, byId } from './taxonomy.js';
import { travel } from './geo.js';
import { eventSpan, overlaps } from './time.js';
import { openMinutes, closesAt, opensAt } from './hours.js';

const W = { interest: 0.26, mood: 0.14, company: 0.1, proximity: 0.16, timely: 0.12, quality: 0.12, fit: 0.1 };

// Kids: nothing out of the house that starts after 20:00 or runs past 20:30.
export const KIDS_LAST_START = 20 * 60, KIDS_BEDTIME = 20 * 60 + 30;
const minOfDay = (d) => d.getHours() * 60 + d.getMinutes();
/** Too late (or too early) to take kids anywhere: the client shows a "tomorrow morning?" prompt instead of results. */
export const lateForKids = (win, company) => !!company?.includes('kids') && !win.multiDay && (minOfDay(win.start) >= KIDS_LAST_START || minOfDay(win.start) < 6 * 60);

// Ideas without hours: out-and-about ideas make sense 8–22, at-home ones 7–24.
const ideaSlot = (it) => (it.kind === 'idea' && !it.slot && !it.hours ? { ...it, slot: it.categories?.includes('home') ? [7, 24] : [8, 22] } : it);

export function rank(items, ctx) {
  const mode = byId(TRANSPORT, ctx.transport) || byId(TRANSPORT, 'car');
  const maxPrice = (byId(BUDGET, ctx.budget) || BUDGET[0]).max;
  const kids = ctx.company?.includes('kids');
  const win = ctx.window;
  const now = ctx.now ? new Date(ctx.now) : new Date();
  const inRest = (ctx.rest || []).some((r) => overlaps(win.start, win.end, r.start, r.end));
  // Trains/buses stop for Shabbat: only when the outing starts inside a rest period (a weekend plan
  // starting Friday morning can still take the train).
  const noTrains = (ctx.rest || []).some((r) => win.start >= r.start && win.start < r.end) || (inRest && !win.multiDay && (ctx.rest || []).some((r) => r.start - win.start < 30 * 60e3 && r.start > win.start));
  const holidayKeys = (ctx.holidays || []).map((h) => holidayKey(h.title));
  const stations = ctx.stations || [];
  const hourStart = win.start.getHours();
  const dark = hourStart >= 19 || hourStart < 6;
  if (lateForKids(win, ctx.company)) return [];
  // With kids the day ends at bedtime.
  const bedtime = new Date(win.start); bedtime.setHours(0, KIDS_BEDTIME, 0, 0);
  const effEnd = kids && !win.multiDay && win.end > bedtime ? bedtime : win.end;
  const dusk = !win.multiDay && (hourStart >= 17 || dark);
  const wx = ctx.weather;
  const rainy = wx && wx.rainProb >= 55;
  const hot = wx && wx.maxTemp >= 31;
  const chilly = wx && wx.maxTemp < 17;

  // Reachable cinemas let a movie become "go see X".
  const cinemas = [];
  let cinemaScanned = false;
  const out = [];

  const reach = (item) => {
    if (item.lat == null || !ctx.origin) return { unknown: true };
    const t = travel(ctx.origin, item, mode.id, { stations, noTrains });
    if (!t) return null;
    const used = byId(TRANSPORT, t.mode) || mode; // may have fallen back to walking
    const cap = Math.min(used.maxOneWayMin, Math.max(15, win.budget * 0.4));
    if (t.minutes > cap) return null;
    return t;
  };

  for (const item of items) {
    if (item.kind === 'station' || item.kind === 'holiday') continue;
    if (item.price != null && item.price > maxPrice) continue;
    if (kids && item.adult) continue;
    if (!matchesInterests(item, ctx.interests)) continue;

    // Staying in: only ideas meant for home.
    if (mode.id === 'home' && !(item.kind === 'idea' && item.categories?.includes('home'))) continue;
    if (mode.id !== 'home' && item.kind === 'idea' && item.categories?.includes('home') && !ctx.interests?.includes('home')) continue;

    const reasons = [];
    let timely = 0.4;

    // ---- time ----
    if (item.kind === 'event' || (item.kind === 'idea' && item.start)) {
      const span = eventSpan(item);
      if (!span || !overlaps(span.start, span.end, win.start, effEnd)) continue;
      const long = span.allDay && span.end - span.start > 2 * 864e5;
      if (long) {
        timely = 0.6;
        reasons.push({ k: 'onUntil', p: { date: span.end }, tone: 'info' });
        if (dark && !win.multiDay) continue; // exhibitions and the like keep daytime hours
      } else if (span.start <= now && span.end >= now) { timely = 1; reasons.push({ k: 'happeningNow', tone: 'hot' }); }
      else if (!span.allDay && span.start >= win.start) {
        timely = 0.85;
        reasons.push({ k: 'startsAt', p: { time: span.start, withDay: win.multiDay || span.start.toDateString() !== now.toDateString() }, tone: 'info' });
      } else timely = 0.7;
    }
    if (item.kind === 'movie' && !item.showtimes) {
      const rel = item.start ? new Date(item.start) : null;
      if (rel && rel > win.end) continue; // not released yet
      timely = rel && now - rel < 14 * 864e5 ? 0.9 : 0.6;
      if (timely > 0.8) reasons.push({ k: 'newRelease', tone: 'hot' });
    }

    // ---- place ----
    let t = null;
    if (item.kind === 'movie' && !item.showtimes) {
      if (!cinemaScanned) {
        cinemaScanned = true;
        for (const c of items) {
          if (c.kind !== 'place' || !c.categories?.includes('cinema')) continue;
          const r = reach(c);
          if (!r || r.unknown) continue;
          const open = openMinutes(c, new Date(+win.start + r.minutes * 60e3), effEnd);
          if (open != null && open < Math.min(100, win.budget * 0.8)) continue; // closes before a film would end
          cinemas.push({ c, r });
        }
        cinemas.sort((a, b) => a.r.minutes - b.r.minutes);
      }
      if (mode.id === 'home') continue;
      if (cinemas.length) { t = { ...cinemas[0].r, at: cinemas[0].c }; reasons.push({ k: 'atCinema', p: { place: cinemas[0].c }, tone: 'info' }); }
      else if (ctx.origin) continue; // no cinema in reach
    } else if (item.lat != null) {
      const r = reach(item);
      if (!r) continue;
      if (!r.unknown) t = r;
    }

    // Showtimes: the first screening we can reach and that ends within the window.
    const dur = item.duration || (item.kind === 'event' ? 120 : 60);
    if (item.showtimes) {
      const arrive = +win.start + (t ? t.minutes * 60e3 : 0);
      const next = item.showtimes.map((s) => new Date(s.at)).find((at) => at >= arrive && (win.multiDay || +at + (dur - 30) * 60e3 <= +effEnd));
      if (!next) continue;
      timely = next - arrive <= 60 * 60e3 ? 1 : 0.85;
      reasons.push({ k: 'startsAt', p: { time: next, withDay: win.multiDay || next.toDateString() !== now.toDateString() }, tone: 'info' });
    }

    // ---- fit: can we get there, do it, and get back? ----
    const need = Math.min(dur, win.budget) + (t ? t.minutes * 2 : 0);
    const minVisit = Math.min(dur, Math.max(20, win.budget * 0.4)); // worth going for at least this long
    if (!win.multiDay && t && t.minutes * 2 + minVisit > win.budget * 1.1) continue;
    const fit = need <= win.budget ? 1 : Math.max(0.2, win.budget / need);
    if (dur > win.budget * 1.5 && !win.multiDay && item.kind !== 'event' && !item.showtimes) continue;

    // ---- open? (OSM opening_hours, else typical hours) — counted from when we'd arrive ----
    if (item.kind === 'place' || item.kind === 'food' || item.kind === 'idea') {
      const sched = ideaSlot(item);
      const arrive = new Date(+win.start + (t ? t.minutes * 60e3 : 0));
      const open = openMinutes(sched, arrive, effEnd);
      if (open != null && open < Math.min(minVisit, Math.max(15, (effEnd - arrive) / 60e3 * 0.8))) continue;
      if (item.kind !== 'idea') {
        const opens = opensAt(sched, arrive, effEnd);
        const closes = closesAt(sched, arrive);
        if (opens) reasons.push({ k: 'opensAt', p: { time: opens }, tone: 'info' });
        else if (closes && closes < effEnd) reasons.push({ k: 'openUntil', p: { time: closes }, tone: 'info' });
      }
    }

    // ---- preferences ----
    const interest = ctx.interests?.length ? 1 : 0.5;
    const mood = !ctx.moods?.length ? 0.5 : (item.moods || []).some((m) => ctx.moods.includes(m)) ? 1 : 0.2;
    let company = 0.6;
    if (ctx.company?.length) {
      if (kids) company = item.audience?.includes('kids') || item.categories?.includes('family') ? 1 : item.audience?.length ? 0.15 : 0.45;
      else company = item.audience?.length ? (item.audience.some((a) => ctx.company.includes(a)) ? 1 : 0.3) : 0.6;
      if (kids && company === 1) reasons.push({ k: 'goodWithKids', tone: 'good' });
    }
    const proximity = t ? Math.max(0, 1 - t.minutes / Math.max(20, mode.maxOneWayMin)) : 0.5;
    const quality = ctx.weights?.[item.source] ?? 0.6;

    let score = W.interest * interest + W.mood * mood + W.company * company + W.proximity * proximity +
      W.timely * timely + W.quality * quality + W.fit * fit;

    // ---- weather ----
    if (wx) {
      if (item.indoor === false && rainy) { score *= 0.4; reasons.push({ k: 'outdoorsRain', p: { p: wx.rainProb }, tone: 'warn' }); }
      else if (item.indoor === true && rainy) { score *= 1.15; reasons.push({ k: 'indoorsRain', tone: 'good' }); }
      if (hot && item.weather === 'hot') { score *= 1.25; reasons.push({ k: 'coolOff', p: { t: Math.round(wx.maxTemp) }, tone: 'good' }); }
      else if (hot && item.indoor === false && item.weather !== 'sun') score *= 0.8;
      if (item.weather === 'sun' && (rainy || chilly)) score *= 0.6;
      if (item.weather === 'sun' && !rainy && !chilly && wx.maxTemp >= 22) { score *= 1.1; reasons.push({ k: 'dryWarm', p: { t: Math.round(wx.maxTemp) }, tone: 'good' }); }
    }

    if (dusk && item.weather === 'sun') score *= 0.5; // sun-and-sea ideas fade in the evening

    // ---- holidays & Shabbat ----
    if (holidayKeys.length && item.holidays?.length) {
      const hit = item.holidays.find((h) => holidayKeys.includes(holidayKey(h)));
      if (hit) { score *= 1.3; reasons.push({ k: 'holiday', p: { name: hit }, tone: 'festive' }); }
    }
    if (inRest && (item.kind === 'food' || item.categories?.includes('shopping'))) reasons.push({ k: 'shabbatHours', tone: 'warn' });

    if (t) reasons.unshift({ k: 'travel', p: { mode: t.mode, minutes: t.minutes, via: t.via }, tone: 'muted' });

    score += 0.05 * rand(ctx.seed || 0, item.id);
    out.push({ item, score, reasons: reasons.slice(0, 4), travel: t });
  }

  out.sort((a, b) => b.score - a.score);
  return diversify(out, ctx.limit || 40);
}

function matchesInterests(item, interests) {
  if (!interests?.length) return true;
  if (interests.includes('events') && item.kind === 'event') return true;
  if (interests.includes('cinema') && item.kind === 'movie') return true;
  if (interests.includes('food') && item.kind === 'food') return true;
  return (item.categories || []).some((c) => interests.includes(c));
}

// Don't show ten restaurants in a row: each repeat of a category or source costs a little.
function diversify(sorted, limit) {
  const picked = [];
  const catCount = new Map(), srcCount = new Map(), titles = new Set();
  const pool = sorted.slice(0, limit * 6);
  while (picked.length < limit && pool.length) {
    let bi = 0, bs = -Infinity;
    for (let i = 0; i < Math.min(pool.length, 60); i++) {
      const r = pool[i];
      const cat = r.item.categories?.[0] || r.item.kind;
      const s = r.score * 0.86 ** (catCount.get(cat) || 0) * 0.93 ** (srcCount.get(r.item.source) || 0);
      if (s > bs) { bs = s; bi = i; }
    }
    const [r] = pool.splice(bi, 1);
    const key = r.item.title.toLowerCase();
    if (titles.has(key)) continue;
    titles.add(key);
    const cat = r.item.categories?.[0] || r.item.kind;
    catCount.set(cat, (catCount.get(cat) || 0) + 1);
    srcCount.set(r.item.source, (srcCount.get(r.item.source) || 0) + 1);
    picked.push(r);
  }
  return picked;
}


/** "Chanukah: 3 Candles" and "Chanukah" are the same holiday. */
export const holidayKey = (t) => String(t).toLowerCase().split(/[:(]/)[0].replace(/[^a-z֐-׿]+/g, '').replace(/^erev/, '');

// Deterministic per (seed, id) so a shuffle is stable until shuffled again.
function rand(seed, id) {
  let h = 2166136261 ^ seed;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return ((h >>> 0) % 1000) / 1000;
}

/** Rest periods (Shabbat / yom tov) from Hebcal candle-lighting → havdalah items. */
export function restPeriods(holidayItems) {
  const marks = holidayItems.filter((i) => i.tags?.includes('candles') || i.tags?.includes('havdalah'))
    .map((i) => ({ t: new Date(i.start), type: i.tags.includes('candles') ? 'in' : 'out', title: i.subtitle || i.title }))
    .sort((a, b) => a.t - b.t);
  const out = [];
  let open = null;
  for (const m of marks) {
    if (m.type === 'in' && !open) open = m;
    else if (m.type === 'out' && open) { out.push({ start: open.t, end: m.t, title: open.title }); open = null; }
  }
  return out;
}
