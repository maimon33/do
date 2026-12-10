// Markdown summary of a fetch run (admin/data/health.json + ops.json) for the GitHub job page.
import { readFile } from 'node:fs/promises';

const secs = (ms) => (ms == null ? '—' : ms < 60e3 ? `${(ms / 1e3).toFixed(1)} s` : `${Math.floor(ms / 60e3)}m ${Math.round((ms % 60e3) / 1e3)}s`);
const cell = (s) => String(s).replace(/\|/g, '/').replace(/\s+/g, ' ').slice(0, 160);
const usd = (n) => `$${(n || 0).toFixed(4)}`;

export function summary(h, ops) {
  const { run } = h;
  const all = Object.entries(h.sources);
  const disabled = all.filter(([, s]) => s.status === 'disabled').map(([id]) => id);
  const active = all.filter(([, s]) => s.status !== 'disabled');
  const failed = active.filter(([, s]) => s.status === 'error').length;
  const ai = run.ai || {}, t = ai.translate || {}, u = ai.usage || {};
  const tasks = Object.entries(u.byTask || {}).map(([k, v]) => `${k} ${usd(v.cost)}`).join(', ');

  const rows = active.map(([id, s]) => {
    const ran = s.lastRun === run.startedAt;
    const icon = !ran ? '⏭️' : s.status === 'error' ? '❌' : s.stale || s.warnings?.some((w) => !/outside the \d+-day window/.test(w)) ? '⚠️' : '✅';
    const tr = s.translation ? `${s.translation.translated + s.translation.cached} / ${s.translation.pending}` : '';
    const notes = [!ran && 'not due', s.error, s.stale && 'kept previous files', ...(s.warnings || [])].filter(Boolean).join('; ');
    return `| ${icon} | ${id} | ${s.count ?? 0} | ${ran ? secs(s.durationMs) : ''} | ${s.autoScore ?? '—'} | ${tr} | ${cell(notes)} |`;
  });

  return [
    `### Fetch (${run.trigger}${run.fixtures ? ', fixtures' : ''}): ${run.totals?.items ?? 0} items in ${secs(run.durationMs)}, ${failed ? `${failed} of ${active.length} sources failed` : `all ${active.length} sources ok`}`,
    '',
    `**AI:** ${ai.free?.model || 'off'} / ${ai.premium?.model || 'off'} · ${u.calls || 0} calls${u.errors ? ` (${u.errors} errors)` : ''} · ~${usd(u.cost)}${tasks ? ` (${tasks})` : ''} · translated ${t.translated || 0}, from cache ${t.cached || 0}, waiting ${t.pending || 0}`,
    '',
    '| | Source | Items | Time | Score | Translated / waiting | Notes |',
    '|---|---|--:|--:|--:|--:|---|',
    ...rows,
    ...(disabled.length ? ['', `Disabled: ${disabled.join(', ')}`] : []),
    ...(ops?.storage ? ['', `**S3:** ${ops.storage.objects} objects, ${(ops.storage.bytes / 1e6).toFixed(1)} MB (${Object.entries(ops.storage.prefixes).map(([k, v]) => `${k} ${(v.bytes / 1e6).toFixed(1)} MB`).join(', ')})`] : []),
  ].join('\n');
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const dir = process.argv[2] || 'out/admin/data';
  const ops = await readFile(`${dir}/ops.json`, 'utf8').then(JSON.parse).catch(() => null);
  console.log(summary(JSON.parse(await readFile(`${dir}/health.json`, 'utf8')), ops));
}
