// Minimal iCalendar (RFC 5545) reader: VEVENTs with DTSTART/DTEND (DATE, UTC, TZID or floating),
// SUMMARY, DESCRIPTION, LOCATION, URL, GEO, CATEGORIES, and simple RRULEs (DAILY / WEEKLY).

const unescape = (v) => v.replace(/\\n/gi, '\n').replace(/\\([,;\\])/g, '$1');

export function parseIcs(text) {
  const lines = text.replace(/\r\n/g, '\n').replace(/\n[ \t]/g, '').split('\n');
  const events = [];
  let cur = null;
  let calTz = null;
  for (const line of lines) {
    if (line === 'BEGIN:VEVENT') { cur = {}; continue; }
    if (line === 'END:VEVENT') { if (cur) events.push(cur); cur = null; continue; }
    const m = line.match(/^([A-Z0-9-]+)((?:;[^:]*)?):(.*)$/);
    if (!m) continue;
    const [, name, paramStr, value] = m;
    if (!cur) { if (name === 'X-WR-TIMEZONE') calTz = value.trim(); continue; }
    const params = Object.fromEntries(paramStr.split(';').filter(Boolean).map((p) => { const [k, ...v] = p.split('='); return [k.toUpperCase(), v.join('=').replace(/^"|"$/g, '')]; }));
    if (name === 'DTSTART' || name === 'DTEND') cur[name] = { value: value.trim(), tzid: params.TZID, date: params.VALUE === 'DATE' || /^\d{8}$/.test(value.trim()) };
    else if (name === 'GEO') { const [lat, lon] = value.split(/[;,]/).map(Number); cur.GEO = { lat, lon }; }
    else cur[name] = unescape(value);
  }
  return events.map((e) => ({ ...e, calTz }));
}

/** Offset (ms) of `tz` at UTC instant `ms`. */
function tzOffset(ms, tz) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
    .formatToParts(new Date(ms)).filter((p) => p.type !== 'literal').map((p) => [p.type, Number(p.value)]));
  return Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second) - ms;
}

export function zonedToDate(y, mo, d, h, mi, s, tz) {
  const guess = Date.UTC(y, mo - 1, d, h, mi, s);
  let off = tzOffset(guess, tz);
  off = tzOffset(guess - off, tz);
  return new Date(guess - off);
}

/** -> { iso, allDay } where all-day values are "YYYY-MM-DD". */
export function icsDate(field, fallbackTz) {
  if (!field) return null;
  const v = field.value;
  if (field.date) return { iso: `${v.slice(0, 4)}-${v.slice(4, 6)}-${v.slice(6, 8)}`, allDay: true };
  const m = v.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z?)$/);
  if (!m) return null;
  const [, y, mo, d, h, mi, s, z] = m.map((x, i) => (i && i < 7 ? Number(x) : x));
  if (z) return { iso: new Date(Date.UTC(y, mo - 1, d, h, mi, s)).toISOString(), allDay: false };
  return { iso: zonedToDate(y, mo, d, h, mi, s, field.tzid || fallbackTz).toISOString(), allDay: false };
}

const DAYS = { SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 };

/** Expand simple DAILY/WEEKLY rules into start instants (ms) between `from` and `to`. */
export function expandRule(rrule, firstMs, from, to, max = 60) {
  const r = Object.fromEntries(rrule.split(';').map((p) => p.split('=')));
  if (!['DAILY', 'WEEKLY'].includes(r.FREQ)) return [firstMs];
  const interval = Number(r.INTERVAL) || 1;
  const count = r.COUNT ? Number(r.COUNT) : Infinity;
  const until = r.UNTIL ? icsDate({ value: r.UNTIL, date: /^\d{8}$/.test(r.UNTIL) }, 'UTC') : null;
  const untilMs = until ? new Date(until.iso).getTime() + (until.allDay ? 864e5 : 0) : Infinity;
  const byDay = r.BYDAY ? r.BYDAY.split(',').map((d) => DAYS[d.slice(-2)]) : null;
  const out = [];
  let n = 0;
  const first = new Date(firstMs);
  for (let i = 0; i < 800 && out.length < max; i++) {
    const t = firstMs + i * 864e5;
    if (t > untilMs || t > to || n >= count) break;
    const d = new Date(t);
    const daysFrom = Math.round((t - firstMs) / 864e5);
    let hit;
    if (r.FREQ === 'DAILY') hit = daysFrom % interval === 0;
    else {
      const week = Math.floor(daysFrom / 7);
      hit = week % interval === 0 && (byDay ? byDay.includes(d.getUTCDay()) : d.getUTCDay() === first.getUTCDay());
    }
    if (!hit) continue;
    n++;
    if (t >= from) out.push(t);
  }
  return out;
}
