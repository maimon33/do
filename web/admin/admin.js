// do · admin — manage, score and monitor sources. Lives behind Cloudflare Access (/admin/*).
import { html, sheet, toast } from '../js/ui.js';
import { relTime } from '../../shared/time.js';
import { backendKind, readOnly, schedule, links, repoLabel, loadSources, saveSources, runFetch } from './backend.js';

const S = {
  registry: null, original: '', health: null, adapters: [], manifest: null, review: null, ops: null, discover: null,
  filter: { q: '', kind: 'all', status: 'all' }, busy: '', error: '',
};
const root = document.getElementById('admin');
const dirty = () => S.registry && JSON.stringify(S.registry) !== S.original;
const changes = () => {
  if (!S.registry) return 0;
  const before = new Map(JSON.parse(S.original).sources.map((s) => [s.id, JSON.stringify(s)]));
  const after = new Map(S.registry.sources.map((s) => [s.id, JSON.stringify(s)]));
  let n = 0;
  for (const [id, v] of after) if (before.get(id) !== v) n++;
  for (const id of before.keys()) if (!after.has(id)) n++;
  return n + (JSON.stringify(JSON.parse(S.original).defaults) !== JSON.stringify(S.registry.defaults) ? 1 : 0);
};

const getJson = async (url) => { const r = await fetch(url, { cache: 'no-store' }); if (!r.ok) throw new Error(`${r.status} ${url}`); return r.json(); };

async function load() {
  S.error = '';
  const [health, adapters, manifest, review, ops, discover] = await Promise.all([
    getJson('/admin/data/health.json').catch(() => null),
    getJson('/admin/data/adapters.json').catch(() => getJson('./adapters.json').catch(() => [])),
    getJson('/data/manifest.json').catch(() => null),
    getJson('/admin/data/review.json').catch(() => null),
    getJson('/admin/data/ops.json').catch(() => null),
    getJson('/admin/data/discover.json').catch(() => null),
  ]);
  Object.assign(S, { health, adapters, manifest, review, ops, discover });
  try {
    if (!dirty()) { S.registry = await loadSources(); S.original = JSON.stringify(S.registry); }
  } catch (e) { S.error = e.message; }
  render();
}

// ---------------- render ----------------
const STATUS = { ok: ['ok', 'Healthy'], empty: ['warn', 'No items'], error: ['bad', 'Failing'], skipped: ['muted', 'Not due'], disabled: ['off', 'Disabled'] };

function render() {
  const h = S.health;
  const sources = S.registry?.sources || [];
  const hs = (id) => h?.sources?.[id] || {};
  const enabled = sources.filter((s) => s.enabled !== false);
  const failing = enabled.filter((s) => hs(s.id).status === 'error');
  const stale = enabled.filter((s) => hs(s.id).stale);
  const items = (S.manifest?.sources || []).reduce((n, s) => n + (s.count || 0), 0);
  const kinds = ['all', ...new Set(sources.map((s) => s.kind).filter(Boolean))];
  const q = S.filter.q.toLowerCase();
  const shown = sources.filter((s) => (S.filter.kind === 'all' || s.kind === S.filter.kind)
    && (S.filter.status === 'all' || (S.filter.status === 'problems' ? hs(s.id).status === 'error' || hs(s.id).stale || hs(s.id).status === 'empty' : s.enabled === false))
    && (!q || `${s.id} ${s.name} ${s.adapter}`.toLowerCase().includes(q)));

  root.innerHTML = String(html`
  <header class="bar">
    <a class="logo" href="/">do<i>.</i></a><span class="tag">admin</span>
    <span class="conn ${backendKind}">${backendKind === 'github' ? '🐙' : '🛠️'} ${repoLabel()}</span>
    <span class="grow"></span>
    ${readOnly ? html`<a class="btn ghost" href="${links.history}" target="_blank" rel="noopener">🕘 History</a><a class="btn ghost" href="${links.prs}" target="_blank" rel="noopener">🔀 Open PRs</a><a class="btn" href="${links.sources}" target="_blank" rel="noopener">🧰 Clean / discover / review</a><a class="btn" href="${links.fetch}" target="_blank" rel="noopener">▶ Run fetch</a><a class="btn primary" href="${links.edit}" target="_blank" rel="noopener">✏️ Edit on GitHub</a>` : html`
    <button class="btn" data-run ${S.busy ? 'disabled' : ''}>${S.busy === 'run' ? '⏳ Running…' : '▶ Run fetch'}</button>
    <button class="btn primary" data-save ${!dirty() || S.busy ? 'disabled' : ''}>${S.busy === 'save' ? '⏳ Saving…' : dirty() ? `💾 Save ${changes()} change${changes() === 1 ? '' : 's'}` : 'Saved'}</button>`}
  </header>
  <main>
    ${readOnly ? html`<section class="panel callout"><b>Read-only.</b> Sources live in git; changes arrive as pull requests (from the sources workflow) or edits on GitHub. Fetch runs <b>${schedule}</b> on GitHub Actions, or by hand from the workflow page. Only repository collaborators can run workflows.</section>` : ''}
    ${S.error ? html`<section class="panel callout bad"><b>Problem:</b> ${S.error}</section>` : ''}

    <section class="tiles">
      <div class="tile"><small>Sources</small><b>${enabled.length}<span>/${sources.length}</span></b><em>enabled</em></div>
      <div class="tile ${failing.length ? 'bad' : 'ok'}"><small>Failing</small><b>${failing.length}</b><em>${failing.length ? failing.map((s) => s.id).join(', ') : 'all good'}</em></div>
      <div class="tile ${stale.length ? 'warn' : ''}"><small>Stale</small><b>${stale.length}</b><em>past 3× schedule</em></div>
      <div class="tile"><small>Published items</small><b>${items.toLocaleString()}</b><em>${S.manifest ? `manifest ${relTime(S.manifest.generatedAt)}` : 'no manifest yet'}</em></div>
      <div class="tile"><small>Last run</small><b>${h ? relTime(h.run.startedAt) : '—'}</b><em>${h ? `${h.run.trigger} · ${(h.run.durationMs / 1000).toFixed(1)} s${h.run.fixtures ? ' · fixtures' : ''}` : 'never'}</em></div>
      ${aiTile(h?.run?.ai)}
    </section>

    ${runPanel()}
    ${aiPanel()}
    ${storagePanel()}
    ${discoverPanel()}
    ${reviewPanel()}

    ${!S.registry ? '' : html`<section class="panel">
      <div class="toolbar">
        <h2>Sources</h2>
        <input type="search" placeholder="Search…" value="${S.filter.q}" data-filter="q" aria-label="Search sources">
        <div class="seg">${kinds.map((k) => html`<button data-kind="${k}" aria-pressed="${String(S.filter.kind === k)}">${k}</button>`)}</div>
        <div class="seg">${[['all', 'All'], ['problems', 'Problems'], ['disabled', 'Disabled']].map(([k, l]) => html`<button data-status="${k}" aria-pressed="${String(S.filter.status === k)}">${l}</button>`)}</div>
        ${readOnly ? '' : html`<button class="btn" data-add>＋ Add source</button>`}
      </div>
      <div class="table" role="table" aria-label="Sources">
        <div class="tr th" role="row"><span>Source</span><span>On</span><span>Weight</span><span>Quality</span><span>Items</span><span>Last run</span><span>History</span><span></span></div>
        ${shown.map((s) => row(s, hs(s.id)))}
        ${!shown.length ? html`<p class="muted pad">No sources match.</p>` : ''}
      </div>
    </section>

    <section class="panel">
      <h2>Defaults</h2>
      <p class="muted">Area used by map sources without their own bbox, and the timezone for floating event times.</p>
      <div class="grid2">
        <label>Area name<input data-def="name" value="${S.registry?.defaults?.area?.name || ''}"></label>
        <label>Bbox [south, west, north, east]<input data-def="bbox" value="${JSON.stringify(S.registry?.defaults?.area?.bbox || [])}"></label>
        <label>Timezone<input data-def="timezone" value="${S.registry?.defaults?.timezone || ''}"></label>
      </div>
      <h3>AI translation</h3>
      <p class="muted">Fills whichever language a source didn't provide (English ↔ Hebrew) for sources set to translate. Results are cached, so each text is paid for once.</p>
      <div class="grid2">
        <label class="check"><input type="checkbox" data-def="tr.enabled" ${S.registry?.defaults?.translate?.enabled !== false ? 'checked' : ''}> Enabled</label>
        <label>Max items per run<input type="number" min="0" data-def="tr.maxItemsPerRun" value="${S.registry?.defaults?.translate?.maxItemsPerRun ?? 300}"></label>
        <label>Items per request<input type="number" min="1" max="50" data-def="tr.batchSize" value="${S.registry?.defaults?.translate?.batchSize ?? 25}"></label>
        <label>Tier<select data-def="tr.tier">${['free', 'premium'].map((t) => html`<option ${(S.registry?.defaults?.translate?.tier || 'free') === t ? 'selected' : ''}>${t}</option>`)}</select></label>
      </div>
    </section>
    `}
    <p class="muted foot">Weights are yours (0–100). Quality is measured each run: reliability 40% · freshness 25% · completeness 20% · volume 15%. The app ranks with weight × (0.5 + 0.5 × quality).</p>
  </main>`);
}

const usd = (n) => (n == null ? '—' : n === 0 ? '$0' : `~$${n < 0.01 ? n.toFixed(4) : n.toFixed(2)}`);

function aiTile(ai) {
  if (!ai) return html`<div class="tile"><small>AI</small><b>—</b><em>no run yet</em></div>`;
  const on = ai.free?.configured || ai.premium?.configured;
  const tr = ai.translate || {};
  return html`<div class="tile ${!on ? 'warn' : ''}" title="${Object.entries(ai.usage?.byModel || {}).map(([m, u]) => `${m}: ${u.calls} calls, ${u.tokensIn}/${u.tokensOut} tokens`).join('\n')}">
    <small>AI (last run)</small><b>${on ? usd(ai.usage?.cost) : 'off'}</b>
    <em>${on ? `${ai.free?.model || ai.premium?.model} · ${tr.translated || 0} translated · ${tr.pending || 0} waiting${ai.usage?.errors ? ` · ${ai.usage.errors} errors` : ''}` : 'set ANTHROPIC_API_KEY'}</em></div>`;
}

function translateLine(s, h) {
  const t = h.translation;
  if (!t || s.enabled === false) return '';
  const parts = [t.translated && `${t.translated} translated`, t.cached && `${t.cached} from cache`, t.pending && `${t.pending} waiting`, t.failed && `${t.failed} failed`].filter(Boolean);
  return parts.length ? html`<small class="ailine">🌐 ${parts.join(' · ')}</small>` : '';
}

function row(s, h) {
  const [tone, label] = STATUS[s.enabled === false ? 'disabled' : h.status] || ['muted', 'Never run'];
  const hist = h.history || [];
  const max = Math.max(1, ...hist.map((r) => r.count || 0));
  const score = h.autoScore;
  const ad = S.adapters.find((a) => a.id === s.adapter);
  return html`
  <div class="tr ${s.enabled === false ? 'off' : ''}" role="row">
    <span class="name"><i class="dot ${tone}" title="${label}"></i><span><b>${s.name}</b><small><code>${s.id}</code> · ${ad?.label || s.adapter}${s.everyHours ? ` · every ${s.everyHours} h` : ''}${ad?.mode === 'client' ? ' · live in app' : ''}</small>
      ${h.error && s.enabled !== false ? html`<small class="err">⚠ ${h.error}</small>` : ''}
      ${(h.warnings || []).map((w) => html`<small class="warnline">${w}</small>`)}
      ${translateLine(s, h)}</span></span>
    <span><label class="switch"><input type="checkbox" data-toggle="${s.id}" ${s.enabled !== false ? 'checked' : ''} ${readOnly ? 'disabled' : ''} aria-label="Enable ${s.name}"><i></i></label></span>
    <span class="weight"><input type="range" min="0" max="100" step="5" value="${s.weight ?? 50}" data-weight="${s.id}" aria-label="Weight for ${s.name}"><output>${s.weight ?? 50}</output></span>
    <span>${score == null ? html`<span class="muted">—</span>` : html`<span class="score"><i style="width:${score}%" class="${score >= 75 ? 'ok' : score >= 50 ? 'warn' : 'bad'}"></i></span><small>${score} · ${h.successRate == null ? '' : `${Math.round(h.successRate * 100)}% ok`}${h.completeness != null ? ` · ${Math.round(h.completeness * 100)}% complete` : ''}</small>`}</span>
    <span class="num">${(h.count ?? 0).toLocaleString()}</span>
    <span>${h.lastRun ? relTime(h.lastRun) : '—'}<small>${h.durationMs != null ? `${h.durationMs} ms` : ''}${h.lastSuccess && h.status === 'error' ? ` · ok ${relTime(h.lastSuccess)}` : ''}</small></span>
    <span class="spark" aria-label="Last ${hist.length} runs">${hist.slice(-24).map((r) => html`<i class="${r.ok ? 'ok' : 'bad'}" style="height:${r.ok ? Math.max(12, Math.round(((r.count || 0) / max) * 100)) : 100}%" title="${new Date(r.t).toLocaleString()} · ${r.ok ? `${r.count} items` : r.err || 'error'}"></i>`)}</span>
    <span class="acts"><button class="btn small" data-edit="${s.id}">${readOnly ? 'View' : 'Edit'}</button>${readOnly ? '' : html`<button class="btn small ghost" data-runone="${s.id}" title="Fetch this source now">▶</button>`}</span>
  </div>`;
}

// ---------------- editor ----------------
function blankConfig(adapterId) {
  const a = S.adapters.find((x) => x.id === adapterId);
  return Object.fromEntries(Object.entries(a?.configSchema || {}).map(([k, f]) => [k, f.default ?? null]));
}

function openEditor(existingId) {
  const isNew = !existingId;
  let src = isNew ? { id: '', name: '', adapter: S.adapters[0]?.id || 'ical', kind: '', enabled: true, weight: 50, everyHours: 12, config: {} }
    : structuredClone(S.registry.sources.find((s) => s.id === existingId));
  if (isNew) { src.config = blankConfig(src.adapter); src.kind = S.adapters.find((a) => a.id === src.adapter)?.kinds?.[0] || 'event'; }
  let rawMode = false;

  const field = (k, f, v) => {
    const id = `cfg-${k}`;
    const help = f.help ? html`<small>${f.help}</small>` : '';
    if (f.type === 'bool') return html`<label class="check"><input type="checkbox" data-cfg="${k}" data-type="bool" ${v ? 'checked' : ''}> ${f.label}${help}</label>`;
    if (f.type === 'select') return html`<label for="${id}">${f.label}<select id="${id}" data-cfg="${k}" data-type="select">${f.options.map((o) => html`<option ${String(v) === String(o) ? 'selected' : ''}>${o}</option>`)}</select>${help}</label>`;
    if (f.type === 'list') return html`<label for="${id}">${f.label}<textarea id="${id}" rows="${Math.min(8, Math.max(2, (v || []).length + 1))}" data-cfg="${k}" data-type="list">${(v || []).join('\n')}</textarea>${help}</label>`;
    if (f.type === 'json') return html`<label for="${id}">${f.label}<textarea id="${id}" rows="3" class="mono" data-cfg="${k}" data-type="json">${v == null ? '' : JSON.stringify(v, null, 1)}</textarea>${help}</label>`;
    if (f.type === 'text') return html`<label for="${id}">${f.label}<textarea id="${id}" rows="3" data-cfg="${k}" data-type="text">${v || ''}</textarea>${help}</label>`;
    return html`<label for="${id}">${f.label}<input id="${id}" ${f.type === 'number' ? 'type="number" step="any"' : ''} data-cfg="${k}" data-type="${f.type}" value="${v ?? ''}" placeholder="${f.default ?? ''}">${help}</label>`;
  };

  const close = sheet(() => {
    const ad = S.adapters.find((a) => a.id === src.adapter);
    return html`
    <form class="editor" data-editor novalidate>
      <div class="sheet-head"><h2>${isNew ? 'Add source' : src.name}</h2><button type="button" class="btn ghost small" data-raw>${rawMode ? 'Form' : '{ } JSON'}</button><button type="button" class="icon" data-close aria-label="Close">✕</button></div>
      <div class="sheet-body">
      ${rawMode ? html`<textarea class="mono raw" rows="22" data-rawjson>${JSON.stringify(src, null, 2)}</textarea>` : html`
        <div class="grid2">
          <label>Name<input data-f="name" value="${src.name}" required></label>
          <label>Id<input data-f="id" value="${src.id}" ${isNew ? '' : 'readonly'} pattern="[a-z0-9][a-z0-9-]{1,40}" placeholder="lowercase-with-dashes"></label>
          <label>Adapter<select data-f="adapter" ${isNew ? '' : 'disabled'}>${S.adapters.map((a) => html`<option value="${a.id}" ${a.id === src.adapter ? 'selected' : ''}>${a.label}</option>`)}</select></label>
          <label>Kind<select data-f="kind">${[...new Set([...(ad?.kinds || []), src.kind].filter(Boolean))].map((k) => html`<option ${k === src.kind ? 'selected' : ''}>${k}</option>`)}</select></label>
          <label>Weight <output>${src.weight ?? 50}</output><input type="range" min="0" max="100" step="5" data-f="weight" value="${src.weight ?? 50}"></label>
          <label>Fetch every (hours)<input type="number" min="0" data-f="everyHours" value="${src.everyHours ?? 6}"><small>0 = every run</small></label>
          <label>AI translation <select data-f="translate">${[['auto', 'Auto (events, ideas, movies, holidays)'], ['on', 'On — translate missing he/en'], ['off', 'Off']].map(([v, l]) => html`<option value="${v}" ${String(src.translate ?? 'auto') === v || (v === 'on' && src.translate === true) || (v === 'off' && src.translate === false) ? 'selected' : ''}>${l}</option>`)}</select></label>
          <label class="check"><input type="checkbox" data-f="enabled" ${src.enabled !== false ? 'checked' : ''}> Enabled</label>
        </div>
        ${ad ? html`<p class="muted">${ad.description}${ad.needsEnv?.length ? html` Needs secret <code>${ad.needsEnv.join(' or ').replace('|', ' or ')}</code> (GitHub → Settings → Secrets → Actions).` : ''}${ad.needsAi ? html` Uses the AI engine (<code>ANTHROPIC_API_KEY</code>).` : ''}</p>` : ''}
        <h3>Configuration</h3>
        <div class="grid1">${Object.entries(ad?.configSchema || {}).map(([k, f]) => field(k, f, src.config?.[k]))}</div>
        <h3>Credits</h3>
        <div class="grid2">
          <label>Attribution<input data-f="attribution" value="${src.attribution || ''}" placeholder="Shown in the app's settings and item details"></label>
          <label>Homepage<input data-f="homepage" value="${src.homepage || ''}"></label>
        </div>
        <label>Notes<textarea rows="2" data-f="notes">${src.notes || ''}</textarea></label>`}
      </div>
      <div class="sheet-foot">
        ${isNew || readOnly ? '' : html`<button type="button" class="btn danger" data-delete>Delete</button><button type="button" class="btn" data-dup>Duplicate</button>`}
        <span class="grow"></span>
        <button type="button" class="btn" data-close>${readOnly ? 'Close' : 'Cancel'}</button>
        ${readOnly ? '' : html`<button type="submit" class="btn primary">${isNew ? 'Add' : 'Apply'}</button>`}
      </div>
    </form>`;
  }, { label: 'Edit source', className: 'side' });

  const collect = () => {
    const f = close.el;
    if (rawMode) { src = JSON.parse(f.querySelector('[data-rawjson]').value); return; }
    for (const el of f.querySelectorAll('[data-f]')) {
      const k = el.dataset.f;
      src[k] = el.type === 'checkbox' ? el.checked : el.type === 'range' || el.type === 'number' ? Number(el.value) : el.value.trim() || undefined;
    }
    src.config ||= {};
    for (const el of f.querySelectorAll('[data-cfg]')) {
      const k = el.dataset.cfg, t = el.dataset.type;
      if (t === 'bool') src.config[k] = el.checked;
      else if (t === 'list') src.config[k] = el.value.split('\n').map((x) => x.trim()).filter(Boolean);
      else if (t === 'json') src.config[k] = el.value.trim() ? JSON.parse(el.value) : null;
      else if (el.value.trim() === '') delete src.config[k]; // blank = adapter default
      else if (t === 'number') src.config[k] = Number(el.value);
      else src.config[k] = el.value.trim();
    }
  };

  close.el.addEventListener('input', (e) => { if (e.target.type === 'range') e.target.previousElementSibling.value = e.target.value; });
  close.el.addEventListener('change', (e) => {
    if (e.target.dataset.f === 'adapter') { src.adapter = e.target.value; src.config = blankConfig(src.adapter); src.kind = S.adapters.find((a) => a.id === src.adapter)?.kinds?.[0]; close.repaint(); }
  });
  close.el.addEventListener('click', (e) => {
    try {
      if (e.target.closest('[data-raw]')) { collect(); rawMode = !rawMode; close.repaint(); }
      if (e.target.closest('[data-delete]') && confirm(`Delete "${src.name}"? Its published data is removed on the next run.`)) {
        S.registry.sources = S.registry.sources.filter((s) => s.id !== existingId); close(); render();
      }
      if (e.target.closest('[data-dup]')) {
        collect(); const copy = structuredClone(src); copy.id = `${src.id}-copy`; copy.name = `${src.name} (copy)`; copy.enabled = false;
        S.registry.sources.push(copy); close(); render(); openEditor(copy.id);
      }
    } catch (err) { toast(`Invalid: ${err.message}`); }
  });
  close.el.addEventListener('submit', (e) => {
    e.preventDefault();
    try { collect(); } catch (err) { return toast(`Invalid JSON: ${err.message}`); }
    if (!/^[a-z0-9][a-z0-9-]{1,40}$/.test(src.id || '')) return toast('Id: lowercase letters, digits and dashes');
    if (!src.name) return toast('Name is required');
    if (isNew && S.registry.sources.some((s) => s.id === src.id)) return toast('That id is taken');
    for (const k of Object.keys(src)) if (src[k] === undefined) delete src[k];
    if (isNew) S.registry.sources.push(src);
    else S.registry.sources = S.registry.sources.map((s) => (s.id === existingId ? src : s));
    close();
    render();
    toast(`${isNew ? 'Added' : 'Updated'} — remember to Save`);
  });
}

const mb = (b) => (b >= 1e6 ? `${(b / 1e6).toFixed(1)} MB` : `${Math.round((b || 0) / 1e3)} KB`);
const kTok = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(2)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}k` : String(n || 0));
const dur = (ms) => (ms == null ? '—' : ms < 60e3 ? `${(ms / 1e3).toFixed(1)} s` : `${Math.floor(ms / 60e3)}m ${Math.round((ms % 60e3) / 1e3)}s`);
const since = (days) => (S.ops?.history || []).filter((r) => Date.now() - Date.parse(r.t) < days * 864e5);

function runPanel() {
  const h = S.health;
  if (!h) return '';
  const all = Object.values(h.sources);
  const ran = all.filter((s) => s.lastRun === h.run.startedAt);
  const count = (st) => ran.filter((s) => s.status === st).length;
  const runs = (S.ops?.history || []).slice(-14).reverse();
  return html`<section class="panel">
    <div class="toolbar"><h2>Last run</h2><span class="muted">${new Date(h.run.startedAt).toLocaleString()} · ${h.run.trigger}${h.run.fixtures ? ' · fixtures' : ''}</span>
      ${S.ops?.run?.url ? html`<a class="btn small ghost" href="${S.ops.run.url}" target="_blank" rel="noopener">GitHub run ↗</a>` : ''}
      ${S.ops?.run?.sha ? html`<code class="muted">${S.ops.run.sha.slice(0, 7)}</code>` : ''}</div>
    <div class="tiles">
      <div class="tile"><small>Duration</small><b>${dur(h.run.durationMs)}</b><em>${ran.length} of ${all.filter((s) => s.status !== 'disabled').length} sources fetched</em></div>
      <div class="tile"><small>Items</small><b>${(h.run.totals?.items ?? 0).toLocaleString()}</b><em>${h.run.totals?.enabled ?? '—'} enabled sources</em></div>
      <div class="tile ${count('error') ? 'bad' : 'ok'}"><small>Results</small><b>${count('ok')}<span> ok</span></b><em>${count('error')} failed · ${count('empty')} empty · ${all.filter((s) => s.stale).length} stale</em></div>
    </div>
    ${runs.length ? html`<h3>Recent runs</h3><table class="mini"><thead><tr><th>When</th><th>Trigger</th><th>Duration</th><th>Items</th><th>Errors</th><th>AI calls</th><th>Tokens in / out</th><th>AI cost</th><th></th></tr></thead><tbody>
      ${runs.map((r) => html`<tr><td>${relTime(r.t)}</td><td>${r.trigger}</td><td>${dur(r.ms)}</td><td>${r.items.toLocaleString()}</td><td class="${r.errors ? 'err' : ''}">${r.errors}</td><td>${r.aiCalls}</td><td>${kTok(r.tokensIn)} / ${kTok(r.tokensOut)}</td><td>${usd(r.aiCost)}</td><td>${r.url ? html`<a href="${r.url}" target="_blank" rel="noopener">↗</a>` : ''}</td></tr>`)}
    </tbody></table>` : ''}
  </section>`;
}

function aiPanel() {
  const ai = S.health?.run?.ai;
  if (!ai) return '';
  const u = ai.usage || {}, tr = ai.translate || {}, rv = ai.review || {};
  const sum = (rs, k) => rs.reduce((n, r) => n + (r[k] || 0), 0);
  const d7 = since(7), d30 = since(30);
  return html`<section class="panel">
    <div class="toolbar"><h2>AI usage</h2><span class="muted">free tier: <b>${ai.free?.model || 'off'}</b> (${ai.free?.provider || '—'}) · premium tier: <b>${ai.premium?.model || 'off'}</b> (${ai.premium?.provider || '—'}) · set with repo variables AI_FREE_MODEL / AI_PREMIUM_MODEL</span></div>
    <div class="tiles">
      <div class="tile"><small>Last run</small><b>${usd(u.cost)}</b><em>${u.calls || 0} calls · ${kTok(u.tokensIn)} in / ${kTok(u.tokensOut)} out${u.errors ? ` · ${u.errors} errors` : ''}</em></div>
      <div class="tile"><small>Last 7 days</small><b>${usd(sum(d7, 'aiCost'))}</b><em>${d7.length} runs · ${kTok(sum(d7, 'tokensIn') + sum(d7, 'tokensOut'))} tokens</em></div>
      <div class="tile"><small>Last 30 days</small><b>${usd(sum(d30, 'aiCost'))}</b><em>${d30.length} runs · fetch only${S.discover?.ai ? ` · last discover ${usd(S.discover.ai.cost)}` : ''}</em></div>
      <div class="tile ${tr.pending ? 'warn' : ''}"><small>Translation</small><b>${tr.translated || 0}<span> done</span></b><em>${tr.cached || 0} from cache · ${tr.pending || 0} waiting · ${tr.failed || 0} failed · max ${tr.maxItemsPerRun ?? '—'}/run</em></div>
      <div class="tile"><small>Review</small><b>${rv.reviewed || 0}<span> items</span></b><em>${rv.flagged || 0} flagged · max ${rv.maxItemsPerRun ?? '—'}/run</em></div>
    </div>
    <div class="grid2">
      <table class="mini"><thead><tr><th>Model</th><th>Calls</th><th>Tokens in</th><th>Tokens out</th><th>Cost</th></tr></thead><tbody>
        ${Object.entries(u.byModel || {}).map(([m, v]) => html`<tr><td><code>${m}</code></td><td>${v.calls}</td><td>${kTok(v.tokensIn)}</td><td>${kTok(v.tokensOut)}</td><td>${usd(v.cost)}</td></tr>`)}
      </tbody></table>
      <table class="mini"><thead><tr><th>Task</th><th>Calls</th><th>Cost</th></tr></thead><tbody>
        ${Object.entries(u.byTask || {}).map(([t, v]) => html`<tr><td>${t}</td><td>${v.calls}</td><td>${usd(v.cost)}</td></tr>`)}
      </tbody></table>
    </div>
    ${u.lastError ? html`<p class="err">Last AI error: ${u.lastError}</p>` : ''}
  </section>`;
}

function storagePanel() {
  const st = S.ops?.storage;
  if (!st) return '';
  return html`<section class="panel">
    <div class="toolbar"><h2>Storage (S3)</h2><span class="muted">bucket after the last publish · ${relTime(S.ops.generatedAt)}</span></div>
    <div class="tiles">
      <div class="tile"><small>Total</small><b>${mb(st.bytes)}</b><em>${st.objects} objects</em></div>
      ${Object.entries(st.prefixes).map(([k, v]) => html`<div class="tile"><small>${k === 'app' ? 'app (deploy)' : `${k}/`}</small><b>${mb(v.bytes)}</b><em>${v.objects} objects</em></div>`)}
    </div>
    <h3>Largest data files</h3>
    <table class="mini"><tbody>${st.largest.map((o) => html`<tr><td><code>${o.key}</code></td><td>${mb(o.bytes)}</td></tr>`)}</tbody></table>
  </section>`;
}

function discoverPanel() {
  const d = S.discover;
  return html`<section class="panel">
    <div class="toolbar"><h2>Discover</h2><span class="muted">${d ? `${relTime(d.generatedAt)} · ` : ''}weekly, Sundays 04:00 UTC · Claude searches the web for public iCal/JSON feeds; working ones arrive as a PR, disabled</span>
      ${links.prs ? html`<a class="btn small ghost" href="${links.prs}" target="_blank" rel="noopener">Open PRs ↗</a>` : ''}</div>
    ${!d ? html`<p class="muted">No discover run yet.</p>` : html`
      <p>${d.added.length ? `${d.added.length} new feed${d.added.length === 1 ? '' : 's'} proposed` : 'No new working feeds found'} · ${d.rejected.length} rejected · AI ${usd(d.ai?.cost)} (${d.ai?.calls || 0} calls, ${kTok((d.ai?.tokensIn || 0) + (d.ai?.tokensOut || 0))} tokens)</p>
      ${d.added.map((a) => html`<details><summary><b>${a.name}</b> · <code>${a.id}</code> · ${a.adapter} · ${a.kind} · ${a.items} items</summary>
        <p><a href="${a.url}" target="_blank" rel="noopener">${a.url}</a><br><span class="muted">${a.notes}</span></p>
        <ul>${a.sample.map((i) => html`<li>${i.title}${i.start ? ` · ${i.start.slice(0, 10)}` : ''}</li>`)}</ul></details>`)}
      ${d.rejected.length ? html`<details><summary class="muted">${d.rejected.length} rejected</summary><ul>${d.rejected.map((r) => html`<li>${r.name} — <span class="muted">${r.url || 'no url'}: ${r.why}</span></li>`)}</ul></details>` : ''}`}
  </section>`;
}

function reviewPanel() {
  const r = S.review;
  if (!r) return '';
  const all = Object.entries(r.sources || {});
  const flagged = all.filter(([, v]) => v.flags.length).sort(([, a], [, b]) => b.flags.length - a.flags.length);
  return html`<section class="panel">
    <div class="toolbar"><h2>AI review</h2><span class="muted">${all.length} source${all.length === 1 ? '' : 's'} reviewed · ${relTime(r.generatedAt)} · report only, published data is not changed</span></div>
    ${flagged.length ? flagged.map(([id, v]) => html`<details><summary><b>${id}</b> · ${v.flags.length} flagged of ${v.reviewed} · score ${v.score ?? '—'} · <span class="muted">${v.summary}</span></summary>
      <ul>${v.flags.map((f) => html`<li><b>${f.title}</b> — ${f.issue}: ${f.reason}</li>`)}</ul></details>`) : html`<p class="muted">Nothing flagged.</p>`}
  </section>`;
}

// ---------------- events ----------------
root.addEventListener('click', async (e) => {
  const t = e.target.closest('button');
  if (!t) return;
  if (t.dataset.kind) { S.filter.kind = t.dataset.kind; render(); }
  if (t.dataset.status) { S.filter.status = t.dataset.status; render(); }
  if (t.dataset.edit) openEditor(t.dataset.edit);
  if (t.hasAttribute('data-add')) openEditor(null);
  if (t.hasAttribute('data-run') || t.dataset.runone) {
    if (dirty() && !confirm('You have unsaved changes; the fetch uses the saved sources. Run anyway?')) return;
    S.busy = 'run'; render();
    try { toast(await runFetch(t.dataset.runone ? [t.dataset.runone] : null), { ms: 6000 }); } catch (err) { toast(`Run failed: ${err.message}`, { ms: 8000 }); }
    S.busy = ''; await load();
  }
  if (t.hasAttribute('data-save')) {
    S.busy = 'save'; render();
    try {
      const out = await saveSources(S.registry);
      S.original = JSON.stringify(S.registry);
      toast(out, { ms: 6000 });
      if (backendKind === 'dev') { S.busy = 'run'; render(); await runFetch(null); }
    } catch (err) { toast(`Save failed: ${err.message}`, { ms: 10000 }); }
    S.busy = ''; await load();
  }
});
root.addEventListener('change', (e) => {
  const el = e.target;
  if (el.dataset.toggle) { const s = S.registry.sources.find((x) => x.id === el.dataset.toggle); s.enabled = el.checked; render(); }
  if (el.dataset.weight) { const s = S.registry.sources.find((x) => x.id === el.dataset.weight); s.weight = Number(el.value); render(); }
  if (el.dataset.def) {
    const d = S.registry.defaults ||= {};
    d.area ||= {};
    try {
      if (el.dataset.def.startsWith('tr.')) {
        const k = el.dataset.def.slice(3);
        d.translate = { ...d.translate, [k]: el.type === 'checkbox' ? el.checked : el.type === 'number' ? Number(el.value) : el.value };
      } else if (el.dataset.def === 'bbox') d.area.bbox = JSON.parse(el.value);
      else if (el.dataset.def === 'name') d.area.name = el.value;
      else d.timezone = el.value;
      render();
    } catch { toast('Bbox must be JSON like [29.45, 34.25, 33.35, 35.9]'); }
  }
});
root.addEventListener('input', (e) => {
  if (e.target.dataset.weight) e.target.nextElementSibling.value = e.target.value;
  if (e.target.dataset.filter === 'q') { S.filter.q = e.target.value; const pos = e.target.selectionStart; render(); const i = root.querySelector('[data-filter=q]'); i.focus(); i.setSelectionRange(pos, pos); }
});
addEventListener('beforeunload', (e) => { if (dirty()) e.preventDefault(); });

load();
setInterval(() => { if (!S.busy && !document.querySelector('dialog[open]')) load(); }, 60_000);
