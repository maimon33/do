// Where the admin reads and writes the sources registry, and how it triggers a fetch.
//   dev    → the local dev server (/__dev/*): writes sources/sources.json, runs the fetcher in-process
//   worker → /admin/api/* (Cloudflare Worker behind Access): reads/writes admin/config/sources.json in S3 and keeps
//            a snapshot of every save; starts the fetcher Lambda (do-fetch) on demand.
const cfg = window.DO_ADMIN || { backend: 'dev' };

export const backendKind = cfg.backend;
export const repoLabel = () => (cfg.backend === 'worker' ? 'S3 · admin/config/sources.json' : 'local dev server');

async function api(path, init = {}) {
  const res = await fetch(`/admin/api${path}`, { ...init, headers: init.body ? { 'content-type': 'application/json' } : {} });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${res.status}: ${data.error || res.statusText}`);
  return data;
}

/** -> registry object */
export async function loadSources() {
  if (cfg.backend === 'dev') return (await (await fetch('/__dev/sources')).json()).content;
  return api('/sources');
}

/** Persist the registry. Returns a human message. */
export async function saveSources(registry) {
  const text = `${JSON.stringify(registry, null, 2)}\n`;
  if (cfg.backend === 'dev') {
    const res = await fetch('/__dev/sources', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ content: registry }) });
    const data = await res.json();
    if (!res.ok) throw new Error((data.errors || [data.error]).join('\n'));
    return 'Saved to sources/sources.json';
  }
  await api('/sources', { method: 'PUT', body: text });
  return 'Saved.';
}

/** Run the fetcher now (all, or some source ids). */
export async function runFetch(only) {
  if (cfg.backend === 'worker') {
    await api('/fetch', { method: 'POST', body: JSON.stringify({ only: only || [] }) });
    return 'Fetch started. Health and the AI review update when it finishes (~2–5 min).';
  }
  const res = await fetch('/__dev/run', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ only: only || null, force: true }) });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'run failed');
  return `Fetched ${data.totals.items} items, ${data.totals.errors} errors`;
}

/** Saved snapshots, newest first: [{ name, at, size }]. Worker only. */
export const listHistory = () => api('/history');

/** -> registry object of one snapshot */
export const loadSnapshot = (name) => api(`/history/${encodeURIComponent(name)}`);
