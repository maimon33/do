// Calendar: holidays, Shabbat times and dated events per day; tap a day to plan it.
// Week starts on Sunday. Hebrew calendar dates are optional (settings → "Hebrew dates").
import { html } from '../ui.js';
import { state, setPrefs } from '../store.js';
import { dayKey, fromDayKey, eventSpan } from '../../../shared/time.js';
import { holidayKey } from '../../../shared/rank.js';
import { card, bindCards, hebDate } from './common.js';
import { holidayIcon } from './discover.js';
import { t, loc, fmt, getLang } from '../i18n.js';

// Hebcal's notes are English-only: in Hebrew show them only if the source gave a Hebrew one.
const note = (h) => (getLang() === 'he' ? h.he?.description || '' : h.description || '');

const ui = { month: null, selected: dayKey(new Date()) };

function byDay(monthStart) {
  const from = new Date(monthStart); from.setDate(from.getDate() - 7);
  const to = new Date(monthStart); to.setMonth(to.getMonth() + 1); to.setDate(to.getDate() + 7);
  const map = new Map();
  const add = (k, type, it) => { if (!map.has(k)) map.set(k, { holidays: [], shabbat: [], events: [], long: [] }); map.get(k)[type].push(it); };
  const seen = new Set();
  for (const h of state.data.holidays) {
    const day = h.allDay ? h.start.slice(0, 10) : dayKey(new Date(h.start));
    if (h.tags?.includes('candles') || h.tags?.includes('havdalah')) add(day, 'shabbat', h);
    else if (h.allDay) { const dk = `${day}|${holidayKey(h.title)}`; if (!seen.has(dk) || /candle/i.test(h.title)) { seen.add(dk); add(day, 'holidays', h); } }
  }
  for (const it of state.data.items) {
    if (it.kind !== 'event' || !it.start) continue;
    const s = eventSpan(it);
    if (!s || s.end < from || s.start > to) continue;
    const d = new Date(Math.max(s.start, from)); d.setHours(12, 0, 0, 0);
    const type = s.end - s.start > 7 * 864e5 ? 'long' : 'events'; // exhibitions: listed, but no dot on every day
    for (let i = 0; i < 45 && d <= s.end && d <= to; i++, d.setDate(d.getDate() + 1)) add(dayKey(d), type, it);
  }
  return map;
}

// Narrow weekday names in the current language, Sunday first.
const weekdays = () => Array.from({ length: 7 }, (_, i) => fmt.date(new Date(2026, 1, 1 + i), { weekday: getLang() === 'he' ? 'narrow' : 'short' }));

export function renderCalendar() {
  const today = new Date();
  if (!ui.month) ui.month = new Date(today.getFullYear(), today.getMonth(), 1);
  const m = ui.month;
  const map = byDay(m);
  const first = new Date(m); first.setDate(1 - m.getDay());
  const cells = [];
  for (let i = 0; i < 42; i++) { const d = new Date(first); d.setDate(first.getDate() + i); cells.push(d); if (i >= 34 && d.getMonth() !== m.getMonth() && d.getDay() === 6) break; }
  const sel = map.get(ui.selected) || { holidays: [], shabbat: [], events: [], long: [] };
  const selEvents = [...sel.events, ...sel.long];
  const selDate = fromDayKey(ui.selected);
  const showHeb = state.prefs.hebrewDates;
  const upcoming = state.data.holidays.filter((h) => h.allDay && h.start >= dayKey(today) && !/candle/i.test(h.title)).reduce((acc, h) => { if (!acc.some((x) => holidayKey(x.title) === holidayKey(h.title))) acc.push(h); return acc; }, []).slice(0, 5);
  const longDate = { weekday: 'long', day: 'numeric', month: 'long' };
  const monthEnd = new Date(m.getFullYear(), m.getMonth() + 1, 0);
  const hebMonth = showHeb ? [...new Set([fmt.hebrewDate(m, { monthOnly: true }), fmt.hebrewDate(monthEnd, { monthOnly: true })])].join(' – ') : '';

  return html`
  <section class="cal" id="main" aria-labelledby="cal-h">
    <div class="cal-head">
      <h1 id="cal-h">${fmt.date(m, { month: 'long', year: 'numeric' })}${hebMonth ? html`<small class="heb">${hebMonth}</small>` : ''}</h1>
      <button class="icon-btn flip" data-month="-1" aria-label="${t('cal.prev')}">‹</button>
      <button class="btn small" data-month="0">${t('cal.today')}</button>
      <button class="icon-btn flip" data-month="1" aria-label="${t('cal.next')}">›</button>
    </div>
    <div class="month-wrap">
      <div class="month">
        <div class="dow" aria-hidden="true">${weekdays().map((d) => html`<span>${d}</span>`)}</div>
        <div class="days">
          ${cells.map((d) => {
            const k = dayKey(d);
            const info = map.get(k);
            const hd = showHeb ? hebDate(d, { year: false }).split(' ')[0] : '';
            return html`<button type="button" class="day${d.getMonth() !== m.getMonth() ? ' out' : ''}${k === dayKey(today) ? ' today' : ''}${d.getDay() >= 5 ? ' weekend' : ''}" data-day="${k}" aria-pressed="${String(k === ui.selected)}" aria-label="${fmt.date(d, longDate)}${info?.holidays.length ? `, ${loc(info.holidays[0], 'title')}` : ''}${info?.events.length ? `, ${t('cal.events', { n: info.events.length })}` : ''}">
              ${d.getDate()}${hd ? html`<small class="hd">${hd}</small>` : ''}
              <span class="dots">${info?.holidays.length ? html`<i class="h"></i>` : ''}${info?.shabbat.length ? html`<i class="s"></i>` : ''}${info?.events.length ? html`<i></i>` : ''}</span>
            </button>`;
          })}
        </div>
      </div>
    </div>
    ${upcoming.length ? html`<div class="agenda upcoming"><h2>${t('cal.comingUp')}</h2>${upcoming.map((h) => {
      const d = fromDayKey(h.start.slice(0, 10));
      const heb = hebDate(d);
      return html`<button type="button" class="row festive" data-day="${h.start.slice(0, 10)}"><b>${holidayIcon(h.title)}</b><span><span class="t">${loc(h, 'title')}</span><small>${fmt.date(d, longDate)}${heb ? ` · ${heb}` : ''}</small></span></button>`;
    })}</div>` : ''}
    <div class="agenda selected">
      <h2>${fmt.date(selDate, longDate)}${showHeb ? html`<small class="heb">${hebDate(selDate)}</small>` : ''}</h2>
      ${sel.holidays.map((h) => html`<div class="row festive"><b>${holidayIcon(h.title)}</b><span><span class="t">${loc(h, 'title')}</span>${note(h) ? html`<small>${note(h)}</small>` : ''}</span></div>`)}
      ${sel.shabbat.map((h) => html`<div class="row"><b>${h.tags.includes('candles') ? '🕯️' : '✨'}</b><span><span class="t">${loc(h, 'title')}</span>${note(h) ? html`<small>${note(h)}</small>` : ''}</span></div>`)}
      <button class="btn primary" type="button" data-plan="${ui.selected}">${t('cal.plan')}</button>
      ${selEvents.length ? html`<div class="cards" id="cal-cards">${selEvents.slice(0, 30).map((it, i) => card({ item: it, reasons: [] }, i))}</div>` : html`<p class="hint">${t('cal.noEvents')}</p>`}
    </div>
  </section>`;
}

export function bindCalendar(root, rerender) {
  bindCards(root, (id) => { const it = state.data.items.find((x) => x.id === id); return it && { item: it, reasons: [] }; });
  root.addEventListener('click', (e) => {
    const mon = e.target.closest('[data-month]')?.dataset.month;
    if (mon != null) {
      const n = Number(mon);
      ui.month = n === 0 ? null : new Date(ui.month.getFullYear(), ui.month.getMonth() + n, 1);
      if (n === 0) ui.selected = dayKey(new Date());
      return rerender();
    }
    const day = e.target.closest('[data-day]')?.dataset.day;
    if (day) {
      ui.selected = day;
      const d = fromDayKey(day);
      if (d.getMonth() !== ui.month?.getMonth()) ui.month = new Date(d.getFullYear(), d.getMonth(), 1);
      return rerender();
    }
    const plan = e.target.closest('[data-plan]')?.dataset.plan;
    if (plan) {
      setPrefs(plan === dayKey(new Date()) ? { when: 'today', date: null } : { when: 'date', date: plan, duration: state.prefs.duration === '2h' ? 'halfday' : state.prefs.duration });
      location.hash = '#/';
    }
  });
}
