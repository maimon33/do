// Discover: the plan sentence ("Today, for 2 hours, by car…" / "היום, לשעתיים, ברכב…"), live context, ranked suggestions.
import { html, raw, sheet } from '../ui.js';
import { state, setPrefs } from '../store.js';
import { WHEN, DURATION, TRANSPORT, MOODS, COMPANY, INTERESTS, BUDGET, byId } from '../../../shared/taxonomy.js';
import { computeWindow, dayKey, fromDayKey, overlaps, availableDurations } from '../../../shared/time.js';
import { rank, restPeriods, holidayKey, lateForKids } from '../../../shared/rank.js';
import { weatherFor } from '../data.js';
import { card, bindCards, hebDate } from './common.js';
import { viewToggle, bindViewToggle, isMapView, mapView, mountMap } from './map.js';
import { t, label, loc, fmt, getLang, listJoin, holidayName } from '../i18n.js';

/** Everything the ranking needs, derived from prefs + data. Also used by the calendar. */
export function currentContext(prefs = state.prefs) {
  const now = new Date();
  const window = computeWindow(prefs, now);
  const d = state.data;
  const rest = restPeriods(d.holidays);
  const holidays = activeHolidays(d.holidays, window.days);
  const weather = weatherFor(window.start, window.multiDay ? new Date(window.start.getTime() + 36 * 3600e3) : window.end);
  return { now, window, rest, holidays, weather };
}

export function activeHolidays(list, days) {
  const seen = new Set();
  return list.filter((h) => h.allDay && !h.tags?.some((x) => ['candles', 'havdalah', 'parashat', 'roshchodesh', 'mevarchim', 'omer'].includes(x)) && days.includes(h.start.slice(0, 10)))
    .filter((h) => { const k = holidayKey(h.title); if (seen.has(k)) return false; seen.add(k); return true; });
}

let last = { key: '', results: [] };

function ranked(ctx) {
  const p = state.prefs;
  const key = JSON.stringify([{ ...p, resultsView: undefined }, state.data.items.length, ctx.window.start.getTime() / 60000 | 0, ctx.weather?.rainProb, ctx.weather?.maxTemp]);
  if (key === last.key) return last.results;
  const results = rank(state.data.items, {
    window: ctx.window, origin: p.location, transport: p.transport, interests: p.interests, moods: p.moods, company: p.company,
    budget: p.budget, weather: ctx.weather, rest: ctx.rest, holidays: ctx.holidays, stations: state.data.stations,
    weights: state.data.weights, seed: p.seed, now: ctx.now, limit: 40,
  });
  last = { key, results };
  return results;
}

// ---------------- the sentence ----------------
const tok = (key, text, empty) => html`<button type="button" class="tok${empty ? ' empty' : ''}" data-pick="${key}">${text}</button>`;
// When "till noon" has passed, say what we actually search ("till midnight") and why, on hover / long-press.
const durTok = (p, w, text) => (w.adjusted
  ? html`<button type="button" class="tok adjusted" data-pick="duration" title="${t('dur.adjusted', { label: label('duration', p.duration) })}">${text}</button>`
  : tok('duration', text));
const dateWord = (p) => (p.date ? fmt.date(fromDayKey(p.date), { weekday: 'long', day: 'numeric', month: 'short' }) : '');

const SENTENCE = {
  en(p, w) {
    const when = p.when === 'date' && p.date ? dateWord(p) : p.when === 'weekend' ? 'This weekend' : label('when', p.when);
    const dur = byId(DURATION, p.duration);
    const duration = w.adjusted ? t('dur.tillMidnight') : dur?.minutes ? `for ${dur.label.toLowerCase()}` : dur?.label.toLowerCase();
    const tr = { walk: 'on foot', bike: 'by bike', transit: 'by bus', train: 'by train', car: 'by car', home: 'staying in' }[p.transport];
    const mood = p.moods.length ? listJoin(p.moods.map((m) => label('moods', m).toLowerCase())) : null;
    const comp = p.company.length ? listJoin(p.company.map((c) => ({ solo: 'on my own', partner: 'with my partner', friends: 'with friends', kids: 'with the kids' }[c]))) : null;
    const into = p.interests.length ? listJoin(p.interests.map((i) => label('interests', i).toLowerCase())) : null;
    const budget = p.budget === 'any' ? 'any budget' : p.budget === 'free' ? 'free stuff only' : `budget ${byId(BUDGET, p.budget)?.label}`;
    return html`${tok('when', when)}, ${durTok(p, w, duration)}, ${tok('transport', tr)},
      feeling ${tok('moods', mood || 'anything', !mood)}, ${tok('company', comp || 'with anyone', !comp)},
      into ${tok('interests', into || 'anything', !into)}, on ${tok('budget', budget, p.budget === 'any')}.`;
  },
  he(p, w) {
    const when = p.when === 'date' && p.date ? `ב${dateWord(p)}` : { now: 'עכשיו', today: 'היום', tonight: 'הערב', tomorrow: 'מחר', weekend: 'בסוף השבוע' }[p.when] || 'היום';
    const duration = w.adjusted ? t('dur.tillMidnight') : { '1h': 'לשעה', '2h': 'לשעתיים', '3h': 'לשלוש שעות', noon: 'עד הצהריים', evening: 'עד הערב', halfday: 'לחצי יום', day: 'לכל היום' }[p.duration];
    const tr = { walk: 'ברגל', bike: 'באופניים', transit: 'באוטובוס', train: 'ברכבת', car: 'ברכב', home: 'נשארים בבית' }[p.transport];
    const mood = p.moods.length ? listJoin(p.moods.map((m) => label('moods', m))) : null;
    const comp = p.company.length ? listJoin(p.company.map((c) => ({ solo: 'לבד', partner: 'עם בן/בת הזוג', friends: 'עם חברים', kids: 'עם הילדים' }[c]))) : null;
    const into = p.interests.length ? listJoin(p.interests.map((i) => label('interests', i))) : null;
    const budget = { any: 'בכל תקציב', free: 'רק דברים בחינם', low: 'בתקציב ₪', mid: 'בתקציב ₪₪' }[p.budget];
    return html`${tok('when', when)}, ${durTok(p, w, duration)}, ${tok('transport', tr)},
      ${mood ? html`במצב רוח ${tok('moods', mood)}` : tok('moods', 'בכל מצב רוח', true)}, ${tok('company', comp || 'עם מי שבא', !comp)},
      בא לנו ${tok('interests', into || 'הכל', !into)}, ${tok('budget', budget, p.budget === 'any')}.`;
  },
};

export function renderDiscover() {
  const p = state.prefs;
  const d = state.data;
  const ctx = currentContext();
  const results = d.loading ? [] : ranked(ctx);
  const tooLate = lateForKids(ctx.window, p.company);
  const inRest = ctx.rest.some((r) => overlaps(ctx.window.start, ctx.window.end, r.start, r.end));
  const sources = new Set(results.map((r) => r.item.source)).size;
  const heb = hebDate(ctx.window.start, { year: false });
  const showMap = !d.loading && !tooLate && results.length > 0 && isMapView();

  return html`
  <section class="discover" aria-labelledby="h1">
    <div class="left">
      <div class="hero">
        <h1 id="h1">${raw(t('hero.title'))}</h1>
        <p class="plan">${SENTENCE[getLang()](p, ctx.window)}</p>
      </div>
      <div class="context" role="list" aria-label="${t('a11y.context')}">
        <span class="ctx" role="listitem"><b>🕒</b>${fmt.window(ctx.window, ctx.now)}${heb ? html` <small>${heb}</small>` : ''}</span>
        ${ctx.weather ? html`<span class="ctx ${ctx.weather.rainProb >= 55 ? 'warn' : ctx.weather.maxTemp >= 24 ? 'sun' : ''}" role="listitem"><b>${ctx.weather.icon}</b>${Math.round(ctx.weather.maxTemp)}° <small>${t('ctx.rain', { p: ctx.weather.rainProb })}</small></span>` : ''}
        ${ctx.holidays.slice(0, 2).map((h) => html`<span class="ctx festive" role="listitem"><b>${holidayIcon(h.title)}</b>${loc(h, 'title')}</span>`)}
        ${inRest ? html`<span class="ctx warn" role="listitem"><b>🚆</b>${t('ctx.shabbatNoTrains')}</span>` : ''}
      </div>
    </div>
    <div class="right" id="main">
      <div class="results-head" ${tooLate ? raw('hidden') : ''}>
        <h2>${d.loading ? t('results.loading') : results.length ? t('results.title') : t('results.none')}</h2>
        ${results.length ? html`<span class="count">${t(sources === 1 ? 'results.count1' : 'results.count', { n: results.length, s: sources })}</span>` : ''}
        ${results.length ? viewToggle() : ''}
        <button class="btn small shuffle" type="button" data-shuffle aria-label="${t('shuffle.aria')}"><span>↻</span> <span class="lbl">${t('shuffle')}</span></button>
      </div>
      ${showMap ? mapView(results) : ''}
      <div class="cards" id="cards" style="margin-top:12px" ${showMap ? raw('hidden') : ''}>
        ${d.loading ? [1, 2, 3, 4].map(() => html`<div class="skeleton"></div>`) :
          d.error && !d.items.length ? html`<div class="empty-state"><b>${t(d.error)}</b>${t('error.retry')}</div>` :
          tooLate ? html`<div class="empty-state late"><span class="moon" aria-hidden="true">🌙</span><b>${t('late.title')}</b>${t('late.body')}<br><br>
            <button class="btn primary small" data-late="tomorrow">${t('late.tomorrow')}</button> <button class="btn small" data-late="nokids">${t('late.noKids')}</button></div>` :
          !results.length ? html`<div class="empty-state"><b>${t('empty.title')}</b>${t('empty.body')}<br><br><button class="btn small" data-clear>${t('empty.clear')}</button></div>` :
          showMap ? '' : results.map((r, i) => card(r, i, { feature: i === 0 }))}
      </div>
    </div>
  </section>`;
}

const HOLIDAY_ICON = [[/chanukah|hanukkah/i, '🕎'], [/purim/i, '🎭'], [/pesach|passover/i, '🍷'], [/sukkot|simchat/i, '🌿'], [/shavuot/i, '🧀'], [/rosh hashana/i, '🍎'], [/yom kippur/i, '🕊️'], [/tu bishvat/i, '🌳'], [/lag baomer/i, '🔥'], [/tu b'av/i, '💞'], [/independence|haatzma/i, '🇮🇱'], [/family/i, '👨‍👩‍👧']];
export const holidayIcon = (title) => (HOLIDAY_ICON.find(([re]) => re.test(title)) || [0, '✨'])[1];
export { holidayName };

export function bindDiscover(root) {
  bindCards(root, (id) => last.results.find((r) => r.item.id === id));
  bindViewToggle(root);
  if (root.querySelector('[data-map]')) mountMap(root, last.results);
  root.addEventListener('click', (e) => {
    const pick = e.target.closest('[data-pick]')?.dataset.pick;
    if (pick) openPicker(pick);
    if (e.target.closest('[data-shuffle]')) setPrefs({ seed: (state.prefs.seed || 1) + 1 });
    const late = e.target.closest('[data-late]')?.dataset.late;
    if (late === 'tomorrow') setPrefs({ when: 'tomorrow', date: null, duration: 'noon' });
    if (late === 'nokids') setPrefs({ company: state.prefs.company.filter((c) => c !== 'kids') });
    if (e.target.closest('[data-clear]')) setPrefs({ moods: [], company: [], interests: [], budget: 'any', duration: 'halfday' });
  });
}

// ---------------- pickers ----------------
const PICKERS = {
  when: { list: WHEN, single: true },
  duration: { list: DURATION, single: true },
  transport: { list: TRANSPORT, single: true, hint: true },
  moods: { list: MOODS, hint: true },
  company: { list: COMPANY, hint: true },
  interests: { list: INTERESTS, hint: true },
  budget: { list: BUDGET, single: true },
};

export function openPicker(key) {
  const cfg = PICKERS[key];
  let draft = Array.isArray(state.prefs[key]) ? [...state.prefs[key]] : state.prefs[key];
  const isOn = (id) => (cfg.single ? draft === id : draft.includes(id));
  const title = t(`pick.${key}`);
  const ok = key === 'duration' ? new Set(availableDurations(state.prefs, new Date())) : null;
  const close = sheet(() => html`
    <div class="grab"></div>
    <div class="sheet-head"><h2>${title}</h2><button class="icon-btn" data-close aria-label="${t('close')}">✕</button></div>
    <div class="sheet-body">
      ${cfg.hint ? html`<p class="hint">${t(`pick.${key}.hint`)}</p>` : ''}
      <div class="opt-grid" role="${cfg.single ? 'radiogroup' : 'group'}">
        ${cfg.list.map((o) => {
          const off = ok && !ok.has(o.id);
          return html`<button type="button" class="opt" ${cfg.single ? raw('role="radio"') : ''} ${raw(cfg.single ? 'aria-checked' : 'aria-pressed')}="${String(isOn(o.id) && !off)}" data-opt="${o.id}" ${off ? raw('disabled') : ''}>${o.icon ? html`<span>${o.icon}</span>` : ''}${label(key, o.id)}${off ? html`<small class="passed">${t('pick.passed')}</small>` : ''}</button>`;
        })}
      </div>
      ${key === 'when' ? html`<label class="field">${t('pick.date')}<input type="date" data-date min="${dayKey(new Date())}" value="${state.prefs.date || ''}"></label>` : ''}
    </div>
    ${cfg.single ? '' : html`<div class="sheet-foot"><button class="btn" data-reset type="button">${t('anything')}</button><button class="btn primary" data-done type="button">${t('done')}</button></div>`}
  `, { label: title, onClose: () => { if (!cfg.single) setPrefs({ [key]: draft }); } });

  close.el.addEventListener('click', (e) => {
    const opt = e.target.closest('[data-opt]')?.dataset.opt;
    if (opt) {
      if (cfg.single) {
        if (key === 'when' && opt === 'date') { close.el.querySelector('[data-date]')?.showPicker?.(); close.el.querySelector('[data-date]')?.focus(); return; }
        setPrefs({ [key]: opt });
        close();
        return;
      }
      draft = draft.includes(opt) ? draft.filter((x) => x !== opt) : [...draft, opt];
      close.repaint();
    }
    if (e.target.closest('[data-reset]')) { draft = []; close(); }
    if (e.target.closest('[data-done]')) close(); // onClose applies the draft
  });
  close.el.addEventListener('change', (e) => {
    if (e.target.matches('[data-date]') && e.target.value) { setPrefs({ when: 'date', date: e.target.value }); close(); }
  });
}
