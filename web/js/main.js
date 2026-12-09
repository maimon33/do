// App shell: header (with language switch), routes (#/, #/calendar, #/saved), bottom nav, render loop.
import { html, toast } from './ui.js';
import { state, subscribe, setPrefs, placeName } from './store.js';
import { loadCatalog, loadWeather } from './data.js';
import { initPwa } from './pwa.js';
import { renderDiscover, bindDiscover } from './views/discover.js';
import { renderCalendar, bindCalendar } from './views/calendar.js';
import { renderSaved, bindSaved } from './views/saved.js';
import { openSettings, applyTheme, switchLang } from './views/settings.js';
import { t, getLang, applyLang, registerLists, LANGS } from './i18n.js';
import { INTERESTS, MOODS, COMPANY, TRANSPORT, WHEN, DURATION, BUDGET } from '../../shared/taxonomy.js';

registerLists({ interests: INTERESTS, moods: MOODS, company: COMPANY, transport: TRANSPORT, when: WHEN, duration: DURATION, budget: BUDGET });

const ROUTES = {
  discover: { path: '#/', icon: '✨', render: renderDiscover, bind: bindDiscover },
  calendar: { path: '#/calendar', icon: '🗓️', render: renderCalendar, bind: bindCalendar },
  saved: { path: '#/saved', icon: '♥', render: renderSaved, bind: bindSaved },
};

const routeFromHash = () => (location.hash.startsWith('#/calendar') ? 'calendar' : location.hash.startsWith('#/saved') ? 'saved' : 'discover');

function navLinks(mobile) {
  return Object.entries(ROUTES).map(([id, r]) => html`<a href="${r.path}" ${state.route === id ? 'aria-current="page"' : ''}>${mobile ? html`<span aria-hidden="true">${r.icon}</span>` : ''}${t(`nav.${id}`)}</a>`);
}

let app;
function render() {
  const r = ROUTES[state.route];
  const lang = getLang();
  const other = LANGS.find((l) => l.id !== lang);
  const where = placeName(state.prefs.location, lang, t('loc.mine'));
  const shell = document.createElement('div');
  shell.innerHTML = String(html`
    <header class="top">
      <a class="logo" href="#/" aria-label="${t('a11y.home')}"><bdi dir="ltr">do<i>.</i></bdi></a>
      <nav class="desk-nav" aria-label="${t('a11y.main')}">${navLinks(false)}</nav>
      <button class="pill" type="button" data-settings aria-label="${t('a11y.location', { loc: where })}">📍 ${where}</button>
      <button class="icon-btn lang" type="button" data-lang="${other.id}" lang="${other.id}" aria-label="${other.label}" title="${other.label}">${other.short}</button>
      <button class="icon-btn" type="button" data-settings aria-label="${t('settings')}">⚙︎</button>
    </header>
    <div class="view"></div>
    <nav class="nav" aria-label="${t('a11y.main')}">${navLinks(true)}</nav>`);
  const view = shell.querySelector('.view');
  view.innerHTML = String(r.render());
  r.bind(view, render);
  shell.querySelector('.top').addEventListener('click', (e) => {
    if (e.target.closest('[data-settings]')) openSettings();
    const l = e.target.closest('[data-lang]')?.dataset.lang;
    if (l) switchLang(l);
  });
  app.replaceChildren(...shell.childNodes);
}

export async function start() {
  app = document.getElementById('app');
  applyLang();
  applyTheme();
  const q = new URLSearchParams(location.search);
  if (['now', 'today', 'tonight', 'tomorrow', 'weekend'].includes(q.get('when'))) setPrefs({ when: q.get('when') });
  state.route = routeFromHash();
  addEventListener('hashchange', () => { state.route = routeFromHash(); render(); scrollTo({ top: 0 }); });
  subscribe(render);
  render();
  initPwa({ onUpdate: (apply) => toast(t('update.ready'), { action: t('update.reload'), onAction: apply, ms: 15000 }) });
  await loadCatalog();
  loadWeather();
  setInterval(() => { loadWeather(); render(); }, 10 * 60e3);
}
