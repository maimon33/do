// Cards, reasons and the detail sheet, shared by Discover, Calendar and Saved. All text goes through i18n.
import { html, raw, sheet, toast, gradient } from '../ui.js';
import { state, toggleSaved } from '../store.js';
import { KIND_ICON, CATEGORY_ICON } from '../../../shared/taxonomy.js';
import { eventSpan } from '../../../shared/time.js';
import { km } from '../../../shared/geo.js';
import { t, label, loc, fmt, holidayName, bPrefix, listJoin, getLang, tagLabel } from '../i18n.js';

export const iconOf = (it) => it.icon || CATEGORY_ICON[it.categories?.[0]] || KIND_ICON[it.kind] || '✨';
const MODE_ICON = { walk: '🚶', bike: '🛴', transit: '🚌', train: '🚆', car: '🚗' };
const iso = (s) => `⁨${s}⁩`; // keep a name in the other script from flipping the line

/** Reason {k, p, tone} from shared/rank.js -> text in the current language. */
export function reasonText(r) {
  const p = r.p || {};
  switch (r.k) {
    case 'travel': {
      const via = p.via ? ` · ${iso(loc(p.via[0], 'title'))} → ${iso(loc(p.via[1], 'title'))}` : '';
      return `${MODE_ICON[p.mode] || ''} ${fmt.min(p.minutes)}${via}`;
    }
    case 'startsAt': return p.withDay ? t('reason.startsOn', { day: fmt.date(p.time, { weekday: 'short' }), time: fmt.time(p.time) }) : t('reason.startsAt', { time: fmt.time(p.time) });
    case 'onUntil': return t('reason.onUntil', { date: fmt.date(p.date, { day: 'numeric', month: 'short' }) });
    case 'atCinema': {
      const name = loc(p.place, 'title');
      return getLang() === 'he' ? bPrefix(name) : t('reason.atCinema', { name });
    }
    case 'holiday': return holidayName(p.name);
    case 'openUntil': return t('reason.openUntil', { time: fmt.time(p.time) });
    case 'opensAt': return t('reason.opensAt', { time: fmt.time(p.time) });
    default: return t(`reason.${r.k}`, p);
  }
}

export const chips = (reasons) => (reasons?.length ? html`<div class="chips">${reasons.map((x) => html`<span class="chip ${x.tone || ''}">${reasonText(x)}</span>`)}</div>` : '');

/** Optional Hebrew calendar date, when the user turned it on in settings. */
export const hebDate = (d, opts) => (state.prefs.hebrewDates ? fmt.hebrewDate(d, opts) : '');

export function subtitleOf(it) {
  const he = getLang() === 'he';
  if (it.kind === 'event') {
    const s = eventSpan(it);
    const when = s ? (s.allDay ? (it.end ? t('sub.until', { date: fmt.date(it.end, { day: 'numeric', month: 'short' }) }) : fmt.date(s.start)) : fmt.dateTime(s.start)) : '';
    const where = loc(it, 'subtitle');
    const city = loc(it, 'city');
    const showCity = city && !(where && (where.includes(city) || (it.city && where.includes(it.city))));
    return [when, where && iso(where), showCity && iso(city)].filter(Boolean).join(' · ');
  }
  if (it.kind === 'idea') return loc(it, 'description') || label('interests', it.categories?.[0]) || t('sub.idea');
  if (it.kind === 'movie') return loc(it, 'subtitle') || t('sub.inCinemas');
  // places & food: city · (other-language name | cuisine | category)
  const city = loc(it, 'city');
  const cuisine = it.tags?.filter((x) => x !== 'kosher' && x !== 'wheelchair').slice(0, 2).map(tagLabel).join(' · ');
  const other = he ? null : it.subtitle; // English UI: the Hebrew name; Hebrew UI: no need for the English one
  return [city && iso(city), other ? iso(other) : he && cuisine ? cuisine : label('interests', it.categories?.[0])].filter(Boolean).join(' · ');
}

const tile = (it) => html`<div class="tile" style="--g:${gradient(it)}" aria-hidden="true">${it.image ? html`<img src="${it.image}" alt="" loading="lazy">` : iconOf(it)}</div>`;

export function card(r, i = 0, { feature = false } = {}) {
  const it = r.item || r;
  const saved = !!state.saved[it.id];
  const title = loc(it, 'title');
  return html`
  <article class="card${feature ? ' feature' : ''}" style="--i:${i}" data-open="${it.id}" tabindex="0" role="button" aria-label="${title}">
    ${tile(it)}
    <div class="body">
      ${feature ? html`<span class="kicker">${t('card.topPick')}</span>` : ''}
      <h3 dir="auto">${title}</h3>
      <div class="sub">${subtitleOf(it)}</div>
      ${chips(r.reasons)}
    </div>
    <button class="save" type="button" data-save="${it.id}" aria-pressed="${String(saved)}" aria-label="${saved ? t('card.unsave') : t('card.save')}">${saved ? '♥' : '♡'}</button>
  </article>`;
}

/** Wire clicks on cards inside `root`. lookup(id) -> {item, reasons, travel} */
export function bindCards(root, lookup) {
  root.addEventListener('click', (e) => {
    const save = e.target.closest('[data-save]');
    if (save) {
      e.stopPropagation();
      const r = lookup(save.dataset.save);
      if (!r) return;
      toast(toggleSaved(r.item || r) ? t('toast.saved') : t('toast.removed'));
      return;
    }
    const open = e.target.closest('[data-open]');
    if (open) { const r = lookup(open.dataset.open); if (r) openDetail(r); }
  });
  root.addEventListener('keydown', (e) => {
    if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('[data-open]')) { e.preventDefault(); e.target.click(); }
  });
}

const FORMAT_TAGS = ['imax', '4dx', '3d', 'vip', 'screenx'];

/** Upcoming screenings by day (first 4 days); a time links to booking when the source gives one. */
function showtimesBlock(it) {
  const now = Date.now();
  const days = new Map();
  for (const s of it.showtimes) {
    const at = new Date(s.at);
    if (at < now) continue;
    const k = at.toDateString();
    if (!days.has(k)) { if (days.size === 4) break; days.set(k, []); }
    days.get(k).push(s);
  }
  if (!days.size) return '';
  const label = (s) => [fmt.time(s.at), ...(s.tags || []).filter((x) => FORMAT_TAGS.includes(x)).map((x) => x.toUpperCase()), s.tags?.includes('dubbed') ? t('show.dubbed') : ''].filter(Boolean).join(' · ');
  return html`<div class="showtimes"><h3>${t('show.title')}</h3>
    ${[...days.values()].map((list) => html`<div class="st-day"><b>${fmt.date(list[0].at, { weekday: 'short', day: 'numeric', month: 'short' })}</b><div class="chips">
      ${list.map((s) => (s.url ? html`<a class="chip info" href="${s.url}" target="_blank" rel="noopener">${label(s)}</a>` : html`<span class="chip">${label(s)}</span>`))}</div></div>`)}
    ${it.showtimes.some((s) => s.url) ? html`<small>${t('show.book')}</small>` : ''}</div>`;
}

export function openDetail(r) {
  const it = r.item || r;
  const src = state.data.sourceById?.[it.source];
  const dist = it.lat != null ? km(state.prefs.location, it) : null;
  const span = it.start ? eventSpan(it) : null;
  const geo = it.lat != null ? `${it.lat},${it.lon}` : null;
  const title = loc(it, 'title');
  const desc = loc(it, 'description');
  const place = loc(it, 'address') || loc(it, 'city');
  const q = encodeURIComponent([it.title, it.address || it.city].filter(Boolean).join(' '));
  const longDate = { weekday: 'long', day: 'numeric', month: 'long' };
  const withHeb = (d, s) => { const h = hebDate(d); return h ? `${s} · ${h}` : s; };
  const facts = [
    span && it.kind !== 'movie' && ['🗓️',
      span.allDay
        ? (it.end ? `${fmt.date(span.start, { day: 'numeric', month: 'short' })} – ${fmt.date(it.end, { day: 'numeric', month: 'short' })}` : withHeb(span.start, fmt.date(span.start, longDate)))
        : withHeb(span.start, fmt.dateTime(span.start, { ...longDate, hour: '2-digit', minute: '2-digit', hour12: false })),
      span.allDay ? '' : t('detail.untilTime', { t: fmt.time(span.end) })],
    it.kind === 'movie' && it.start && !it.showtimes && ['🎞️', t('detail.release', { date: fmt.date(it.start, { day: 'numeric', month: 'long', year: 'numeric' }) }),
      r.travel?.at ? t('detail.nearestCinema', { name: loc(r.travel.at, 'title') }) : t('detail.showtimes')],
    (place || dist != null) && ['📍', place || t('detail.onMap'),
      dist != null ? [t('detail.away', { d: fmt.km(dist) }), r.travel ? t('detail.about', { m: fmt.min(r.travel.minutes), mode: t(`mode.${r.travel.mode}`) }) : ''].filter(Boolean).join(' · ') : ''],
    it.hours && ['🕒', t('detail.hours'), it.hours],
    (it.price != null || it.duration) && ['🎫', [fmt.price(it.price), fmt.approx(it.duration)].filter(Boolean).join(' · '), it.price == null ? t('detail.priceUnknown') : ''],
    it.audience?.length && ['👥', t('detail.goodFor', { list: listJoin(it.audience.map((a) => (getLang() === 'he' ? label('company', a) : label('company', a).toLowerCase()))) }), ''],
    it.indoor != null && [it.indoor ? '🏠' : '🌤️', it.indoor ? t('detail.indoors') : t('detail.outdoors'), ''],
  ].filter(Boolean);
  const savedLabel = () => (state.saved[it.id] ? t('detail.saved') : t('detail.save'));

  const dlg = sheet(() => html`
    <div class="detail">
      <div class="detail-hero" style="--g:${gradient(it)}">${it.image ? html`<img src="${it.image}" alt="">` : iconOf(it)}
        <button class="icon-btn close" data-close aria-label="${t('close')}">✕</button></div>
      <div class="sheet-body">
        <h2 dir="auto">${title}</h2>
        <div class="sub">${subtitleOf(it)}</div>
        ${chips(r.reasons)}
        ${desc ? html`<p dir="auto">${desc}</p>` : ''}
        ${it.showtimes ? showtimesBlock(it) : ''}
        <div class="facts">${facts.map(([ic, a, b]) => html`<div class="fact"><span aria-hidden="true">${ic}</span><div dir="auto">${a}${b ? html`<small>${b}</small>` : ''}</div></div>`)}</div>
        <div class="actions">
          ${geo ? html`<a class="btn primary" href="https://waze.com/ul?ll=${geo}&navigate=yes" target="_blank" rel="noopener">🚗 Waze</a>
                       <a class="btn" href="https://www.google.com/maps/dir/?api=1&destination=${geo}" target="_blank" rel="noopener">🗺️ ${t('detail.maps')}</a>`
            : it.kind !== 'idea' && it.kind !== 'movie' ? html`<a class="btn" href="https://www.google.com/maps/search/?api=1&query=${raw(q)}" target="_blank" rel="noopener">🗺️ ${t('detail.findOnMap')}</a>` : ''}
          ${it.url ? html`<a class="btn" href="${it.url}" target="_blank" rel="noopener">🔗 ${t('detail.website')}</a>` : ''}
          <button class="btn" type="button" data-act="ics">🗓️ ${t('detail.addToCal')}</button>
          <button class="btn" type="button" data-act="share">↗ ${t('detail.share')}</button>
          <button class="btn ${state.saved[it.id] ? 'accent' : ''}" type="button" data-act="save">${savedLabel()}</button>
        </div>
        ${src?.attribution ? html`<p class="attrib">${t('detail.source', { name: iso(src.name) })} <bdi>${src.attribution}</bdi></p>` : ''}
      </div>
    </div>`, { label: title });

  dlg.el.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-act]');
    const act = btn?.dataset.act;
    if (act === 'save') { const on = toggleSaved(it); btn.textContent = savedLabel(); btn.classList.toggle('accent', on); }
    if (act === 'ics') downloadIcs(it, span, title, desc);
    if (act === 'share') {
      const text = `${title}${place ? ` — ${place}` : ''}`;
      const url = it.url || (geo ? `https://www.google.com/maps/search/?api=1&query=${geo}` : location.href);
      if (navigator.share) navigator.share({ title, text, url }).catch(() => {});
      else { await navigator.clipboard?.writeText(`${text}\n${url}`); toast(t('toast.copied')); }
    }
  });
}

function downloadIcs(it, span, title, desc) {
  const start = span && !span.allDay ? span.start : nextSlot();
  const end = span && !span.allDay ? span.end : new Date(start.getTime() + (it.duration || 90) * 60e3);
  const f = (d) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const escTxt = (s) => String(s || '').replace(/([,;\\])/g, '\\$1').replace(/\n/g, '\\n');
  const where = loc(it, 'address') || loc(it, 'city');
  const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//do//EN', 'BEGIN:VEVENT', `UID:${f(new Date())}-${Math.random().toString(36).slice(2)}@do`, `DTSTAMP:${f(new Date())}`,
    `DTSTART:${f(start)}`, `DTEND:${f(end)}`, `SUMMARY:${escTxt(title)}`, where ? `LOCATION:${escTxt(where)}` : '',
    it.lat != null ? `GEO:${it.lat};${it.lon}` : '', `DESCRIPTION:${escTxt([desc, it.url].filter(Boolean).join('\n'))}`, 'END:VEVENT', 'END:VCALENDAR'].filter(Boolean).join('\r\n');
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([ics], { type: 'text/calendar' })), download: `${title.replace(/[^\p{L}\p{N} ]+/gu, '').slice(0, 40) || 'plan'}.ics` });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
const nextSlot = () => { const d = new Date(); d.setMinutes(d.getMinutes() < 30 ? 30 : 60, 0, 0); return d; };
