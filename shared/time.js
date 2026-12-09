// Turn "when" + "how long" choices into a concrete window, in the device's local time.
// Weekend = Friday + Saturday (Israel).
import { DURATION, byId } from './taxonomy.js';

const MIN = 60_000;
const MIN_UNTIL = 45; // a "till X" option needs at least this many minutes left to make sense
const at = (d, h, m = 0) => { const x = new Date(d); x.setHours(h, m, 0, 0); return x; };
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
export const dayKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const fromDayKey = (k) => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
export const sameDay = (a, b) => dayKey(a) === dayKey(b);

/**
 * @param {{when:string, date?:string, duration:string}} sel
 * @param {Date} now
 * @returns {{start:Date, end:Date, budget:number, label:string, multiDay:boolean, adjusted:boolean, days:string[]}}
 *   adjusted: a "till noon / till evening" choice had already passed for that day → window runs till midnight
 */
export function computeWindow(sel, now = new Date()) {
  const dur = byId(DURATION, sel.duration) || byId(DURATION, '2h');
  let dayStart; // first moment we'd start
  let hardEnd = null; // end of the period (weekend / tonight)
  let multiDay = false;
  const todayMorning = at(now, 8);

  switch (sel.when) {
    case 'now': dayStart = new Date(now); break;
    case 'today': dayStart = now > todayMorning ? new Date(now) : todayMorning; break;
    case 'tonight': dayStart = now > at(now, 18) ? new Date(now) : at(now, 18); hardEnd = at(now, 23, 59); break;
    case 'tomorrow': dayStart = at(addDays(now, 1), 9); break;
    case 'weekend': {
      const dow = now.getDay(); // 5 = Fri, 6 = Sat
      const fri = dow === 5 || dow === 6 ? addDays(now, dow === 5 ? 0 : -1) : addDays(now, (5 - dow + 7) % 7);
      dayStart = now > at(fri, 9) ? new Date(now) : at(fri, 9);
      hardEnd = at(addDays(fri, 1), 23, 59);
      multiDay = true;
      break;
    }
    case 'date': {
      const d = sel.date ? fromDayKey(sel.date) : now;
      dayStart = sameDay(d, now) ? (now > todayMorning ? new Date(now) : todayMorning) : at(d, 9);
      break;
    }
    default: dayStart = new Date(now);
  }

  let budget;
  let end;
  let adjusted = false; // "till noon" asked for after noon: we search till midnight and say so
  if (dur.minutes) {
    budget = dur.minutes;
    end = new Date(dayStart.getTime() + budget * MIN);
  } else {
    const until = at(dayStart, dur.until === 23 ? 23 : dur.until, dur.until === 23 ? 59 : 0);
    budget = Math.round((until - dayStart) / MIN);
    if (budget < MIN_UNTIL) {
      adjusted = true;
      end = at(dayStart, 23, 59);
      budget = Math.max(30, Math.round((end - dayStart) / MIN));
      if (budget === 30) end = new Date(dayStart.getTime() + 30 * MIN);
    } else end = until;
  }
  if (multiDay) end = hardEnd; // anything during the weekend; budget is still the length of the outing
  else if (hardEnd && end > hardEnd) { end = hardEnd; budget = Math.max(30, Math.round((end - dayStart) / MIN)); }

  const days = [];
  for (let d = at(dayStart, 0); d <= end; d = addDays(d, 1)) days.push(dayKey(d));
  return { start: dayStart, end, budget, multiDay, adjusted, days, label: windowLabel(dayStart, end, now, multiDay) };
}

/** Duration ids that still make sense for this "when" at `now` (fixed lengths always do). */
export function availableDurations(sel, now = new Date()) {
  return DURATION.filter((d) => d.minutes || !computeWindow({ ...sel, duration: d.id }, now).adjusted).map((d) => d.id);
}

const fmtTime = (d) => d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
const fmtDay = (d, now) => (sameDay(d, now) ? 'Today' : sameDay(d, addDays(now, 1)) ? 'Tomorrow' : d.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' }));

export function windowLabel(start, end, now = new Date(), multiDay = false) {
  if (multiDay) return `${fmtDay(start, now)} – ${fmtDay(end, now)}`;
  return `${fmtDay(start, now)} ${fmtTime(start)}–${fmtTime(end)}`;
}

/** Does [aStart, aEnd] overlap [bStart, bEnd]? */
export const overlaps = (aStart, aEnd, bStart, bEnd) => aStart < bEnd && aEnd > bStart;

/** Event span as Dates; all-day "YYYY-MM-DD" covers that local day. */
export function eventSpan(item) {
  if (!item.start) return null;
  const allDayLike = item.allDay || /^\d{4}-\d{2}-\d{2}$/.test(item.start);
  const start = allDayLike ? fromDayKey(item.start.slice(0, 10)) : new Date(item.start);
  let end;
  if (item.end) end = /^\d{4}-\d{2}-\d{2}$/.test(item.end) ? at(fromDayKey(item.end), 23, 59) : new Date(item.end);
  else end = allDayLike ? at(start, 23, 59) : new Date(start.getTime() + (item.duration || 120) * MIN);
  return { start, end, allDay: allDayLike };
}

export const relTime = (iso, now = Date.now()) => {
  const s = Math.round((now - new Date(iso).getTime()) / 1000);
  if (Number.isNaN(s)) return '—';
  const a = Math.abs(s);
  const v = a < 60 ? [s, 'second'] : a < 3600 ? [Math.round(s / 60), 'minute'] : a < 86400 ? [Math.round(s / 3600), 'hour'] : [Math.round(s / 86400), 'day'];
  return new Intl.RelativeTimeFormat('en', { numeric: 'auto' }).format(-v[0], v[1]);
};
