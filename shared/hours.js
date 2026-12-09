// When is something open / sensible to do?
//   1. item.hours — an OpenStreetMap opening_hours string (common subset: "Mo-Fr 09:00-17:00; Sa 10:00-14:00",
//      "Su-Th 08:00-18:00; Fr 08:00-15:00", "24/7", "18:00-02:00", "Sa off"). Unparseable → ignored.
//   2. item.slot — typical hours of day [from, to] (to may pass 24: [18, 26] = 18:00–02:00), set per place type
//      (shared/taxonomy.js OSM_RULES) or per idea.
// Neither → unknown (treated as open; the ranking only filters what it knows).

const DAY = { Su: 0, Mo: 1, Tu: 2, We: 3, Th: 4, Fr: 5, Sa: 6 };
const cache = new Map();

function daySet(spec) {
  const days = new Set();
  for (const part of spec.split(',')) {
    const [a, b] = part.split('-');
    if (!(a in DAY) || (b && !(b in DAY))) return null;
    if (!b) { days.add(DAY[a]); continue; }
    for (let d = DAY[a]; ; d = (d + 1) % 7) { days.add(d); if (d === DAY[b]) break; }
  }
  return days;
}

const toMin = (hhmm) => { const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };

/** -> week: Array(7) of [[startMin, endMin], …] (endMin may exceed 1440), or null when not understood. */
export function parseOpeningHours(s) {
  if (!s) return null;
  if (cache.has(s)) return cache.get(s);
  let week = null;
  try {
    const str = String(s).trim();
    if (str === '24/7') week = Array.from({ length: 7 }, () => [[0, 1440]]);
    else {
      week = Array.from({ length: 7 }, () => null);
      for (const raw of str.split(';').map((x) => x.trim()).filter(Boolean)) {
        if (/^(PH|SH)\b/.test(raw)) continue; // holidays: not modelled
        const m = /^((?:[A-Z][a-z](?:-[A-Z][a-z])?)(?:,[A-Z][a-z](?:-[A-Z][a-z])?)*)?\s*(.*)$/.exec(raw);
        const days = m[1] ? daySet(m[1]) : new Set([0, 1, 2, 3, 4, 5, 6]);
        const times = m[2].replace(/\s*,\s*PH.*$/, '').trim();
        if (!days) throw new Error('days');
        let intervals;
        if (/^(off|closed)$/i.test(times)) intervals = [];
        else if (times === '24/7' || times === '00:00-24:00') intervals = [[0, 1440]];
        else {
          intervals = times.split(',').map((r) => {
            const [a, b] = r.trim().split('-');
            const from = toMin(a), to0 = b === '24:00' ? 1440 : toMin(b);
            if (from == null || to0 == null) throw new Error('time');
            return [from, to0 <= from ? to0 + 1440 : to0];
          });
        }
        for (const d of days) week[d] = intervals; // later rules override earlier ones (OSM semantics)
      }
      if (week.every((d) => d === null)) week = null;
      else week = week.map((d) => d || []); // days not mentioned are closed
    }
  } catch { week = null; }
  cache.set(s, week);
  return week;
}

const slotWeek = (slot) => Array.from({ length: 7 }, () => [[slot[0] * 60, slot[1] * 60]]);

/** Weekly schedule for an item, or null when unknown. */
export function schedule(item) {
  return parseOpeningHours(item.hours) || (Array.isArray(item.slot) ? slotWeek(item.slot) : null);
}

/** Absolute open intervals [[startMs, endMs]] touching [from, to]. */
function intervals(week, from, to) {
  const out = [];
  const d = new Date(from); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - 1); // yesterday's late hours spill into today
  for (; d <= to; d.setDate(d.getDate() + 1)) {
    for (const [a, b] of week[d.getDay()]) out.push([d.getTime() + a * 60e3, d.getTime() + b * 60e3]);
  }
  return out;
}

/** Minutes the item is open within [from, to]; null when unknown. */
export function openMinutes(item, from, to) {
  const week = schedule(item);
  if (!week) return null;
  let total = 0;
  for (const [a, b] of intervals(week, from, to)) total += Math.max(0, Math.min(b, +to) - Math.max(a, +from));
  return Math.round(total / 60e3);
}

/** If open at `t`, when it closes (Date); else null. */
export function closesAt(item, t) {
  const week = schedule(item);
  if (!week) return null;
  const hit = intervals(week, t, t).find(([a, b]) => a <= +t && +t < b);
  return hit && hit[1] - hit[0] < 1440 * 60e3 ? new Date(hit[1]) : null;
}

/** If closed at `t` but opening before `until`, when it opens (Date); else null. */
export function opensAt(item, t, until) {
  const week = schedule(item);
  if (!week) return null;
  const iv = intervals(week, t, until);
  if (iv.some(([a, b]) => a <= +t && +t < b)) return null;
  const next = iv.filter(([a]) => a > +t && a < +until).sort((x, y) => x[0] - y[0])[0];
  return next ? new Date(next[0]) : null;
}
