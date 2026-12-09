// Settings sheet: language, location, Hebrew dates (optional), theme, install, data sources & attribution.
import { html, raw, sheet, toast } from '../ui.js';
import { state, setPrefs, CITIES, placeName, notify } from '../store.js';
import { pwaState, promptInstall } from '../pwa.js';
import { loadFiles, loadWeather } from '../data.js';
import { t, fmt, getLang, setLang, LANGS } from '../i18n.js';

export function setLocation(loc) {
  setPrefs({ location: loc });
  loadFiles().then(loadWeather);
}

export function useMyLocation() {
  if (!navigator.geolocation) return toast(t('loc.na'));
  toast(t('loc.finding'));
  navigator.geolocation.getCurrentPosition(
    (pos) => { setLocation({ label: 'My location', lat: pos.coords.latitude, lon: pos.coords.longitude, mode: 'gps' }); toast(t('loc.using')); },
    () => toast(t('loc.fail')),
    { enableHighAccuracy: false, timeout: 10000, maximumAge: 10 * 60e3 },
  );
}

/** Change language: saved on this device, re-renders everything. */
export function switchLang(l) {
  setLang(l);
  notify();
}

export function openSettings() {
  const close = sheet(() => {
    const p = state.prefs;
    const pwa = pwaState();
    const m = state.data.manifest;
    const lang = getLang();
    return html`
    <div class="grab"></div>
    <div class="sheet-head"><h2>${t('settings')}</h2><button class="icon-btn" data-close aria-label="${t('close')}">✕</button></div>
    <div class="sheet-body">
      <h3>${t('set.lang')}</h3>
      <div class="opt-grid" role="radiogroup" style="margin-top:10px">
        ${LANGS.map((l) => html`<button type="button" class="opt" role="radio" lang="${l.id}" aria-checked="${String(lang === l.id)}" data-lang="${l.id}"><span>${l.id === 'he' ? 'א' : 'A'}</span>${l.label}</button>`)}
      </div>
      <label class="check" style="margin-top:12px"><input type="checkbox" data-hebdates ${p.hebrewDates ? 'checked' : ''}> ${lang === 'he' ? 'להציג גם תאריך עברי' : 'Also show Hebrew calendar dates'}</label>

      <h3 style="margin-top:22px">${t('set.where')}</h3>
      <p class="hint">${raw(t('set.now', { loc: escapeHtml(placeName(p.location, lang, t('loc.mine'))), def: p.location.mode === 'default' ? t('set.default') : '' }))}</p>
      <button class="btn primary" type="button" data-gps>${t('set.gps')}</button>
      <label class="field">${t('set.city')}
        <select data-city>
          <option value="">—</option>
          ${CITIES.map((c) => html`<option value="${c.label}" ${p.location.label === c.label ? 'selected' : ''}>${lang === 'he' ? c.he : c.label}</option>`)}
        </select>
      </label>

      <h3 style="margin-top:22px">${t('set.look')}</h3>
      <div class="opt-grid" role="radiogroup" style="margin-top:10px">
        ${[['auto', '🌗'], ['light', '☀️'], ['dark', '🌙']].map(([id, ic]) => html`<button type="button" class="opt" role="radio" aria-checked="${String(p.theme === id)}" data-theme="${id}"><span>${ic}</span>${t(`theme.${id}`)}</button>`)}
      </div>

      <h3 style="margin-top:22px">${t('set.app')}</h3>
      ${pwa.installed ? html`<p class="hint">${t('set.installed')}</p>`
        : pwa.canPrompt ? html`<p class="hint">${t('set.installHint')}</p><button class="btn accent" type="button" data-install>${t('set.install')}</button>`
        : pwa.iosHint ? html`<p class="hint">${raw(t('set.ios'))}</p>`
        : html`<p class="hint">${t('set.browser')}</p>`}

      <h3 style="margin-top:22px">${t('set.sources')}</h3>
      <p class="hint">${m ? t('set.updated', { rel: fmt.rel(m.generatedAt) }) : t('set.notLoaded')}</p>
      ${(m?.sources || []).map((s) => html`<div class="fact"><span>${s.stale ? '⚠️' : '•'}</span><div dir="auto">${s.name}${s.count ? html` <small>${t('set.items', { n: s.count.toLocaleString(lang === 'he' ? 'he-IL' : 'en-GB') })}${s.stale ? t('set.stale') : ''}</small>` : ''}${s.attribution ? html`<small dir="ltr">${s.attribution}</small>` : ''}</div></div>`)}
      <p class="attrib">do ${window.DO_CONFIG?.version || ''} · <a href="/admin/">${t('set.admin')}</a></p>
    </div>`;
  }, { label: t('settings') });

  close.el.addEventListener('click', async (e) => {
    const l = e.target.closest('[data-lang]')?.dataset.lang;
    if (l) { switchLang(l); close.repaint(); close.el.setAttribute('aria-label', t('settings')); }
    if (e.target.closest('[data-gps]')) { close(); useMyLocation(); }
    const th = e.target.closest('[data-theme]')?.dataset.theme;
    if (th) { setPrefs({ theme: th }); applyTheme(); close.repaint(); }
    if (e.target.closest('[data-install]')) { await promptInstall(); close.repaint(); }
  });
  close.el.addEventListener('change', (e) => {
    if (e.target.matches('[data-city]') && e.target.value) {
      const c = CITIES.find((x) => x.label === e.target.value);
      setLocation({ label: c.label, lat: c.lat, lon: c.lon, mode: 'city' });
      close.repaint();
    }
    if (e.target.matches('[data-hebdates]')) setPrefs({ hebrewDates: e.target.checked });
  });
}

const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function applyTheme() {
  const th = state.prefs.theme;
  if (th === 'auto') document.documentElement.removeAttribute('data-theme');
  else document.documentElement.dataset.theme = th;
}
