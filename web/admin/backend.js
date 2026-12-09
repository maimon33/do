// Where the admin reads and writes sources/sources.json, and how it triggers a fetch.
//   dev     → the local dev server (/__dev/*): writes the file, runs the fetcher in-process
//   github  → the GitHub API with a fine-grained token kept in this browser: commits the file
//             (the push starts .github/workflows/fetch.yml) and can dispatch the workflow directly.
const TOKEN_KEY = 'do:admin:github-token';
const cfg = window.DO_ADMIN || { backend: 'dev' };

export const backendKind = cfg.backend;
export const repoLabel = () => (cfg.backend === 'github' ? `${cfg.repo}@${cfg.branch}` : 'local dev server');
export const getToken = () => { try { return localStorage.getItem(TOKEN_KEY) || ''; } catch { return ''; } };
export const setToken = (t) => { try { t ? localStorage.setItem(TOKEN_KEY, t.trim()) : localStorage.removeItem(TOKEN_KEY); } catch { /* ignore */ } };
export const needsToken = () => cfg.backend === 'github' && !getToken();

const b64encode = (str) => { const bytes = new TextEncoder().encode(str); let bin = ''; bytes.forEach((b) => { bin += String.fromCharCode(b); }); return btoa(bin); };
const b64decode = (b64) => new TextDecoder().decode(Uint8Array.from(atob(b64.replace(/\n/g, '')), (c) => c.charCodeAt(0)));

async function gh(path, init = {}) {
  const res = await fetch(`https://api.github.com/repos/${cfg.repo}${path}`, {
    ...init,
    headers: { accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28', authorization: `Bearer ${getToken()}`, ...(init.body ? { 'content-type': 'application/json' } : {}) },
  });
  if (res.status === 204) return null;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`GitHub ${res.status}: ${data.message || res.statusText}`);
  return data;
}

let sha = null;

/** -> registry object */
export async function loadSources() {
  if (cfg.backend === 'dev') return (await (await fetch('/__dev/sources')).json()).content;
  const f = await gh(`/contents/${cfg.path}?ref=${encodeURIComponent(cfg.branch)}`);
  sha = f.sha;
  return JSON.parse(b64decode(f.content));
}

/** Persist the registry. Returns a human message. */
export async function saveSources(registry, message) {
  const text = `${JSON.stringify(registry, null, 2)}\n`;
  if (cfg.backend === 'dev') {
    const res = await fetch('/__dev/sources', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ content: registry }) });
    const data = await res.json();
    if (!res.ok) throw new Error((data.errors || [data.error]).join('\n'));
    return 'Saved to sources/sources.json';
  }
  const out = await gh(`/contents/${cfg.path}`, { method: 'PUT', body: JSON.stringify({ message, content: b64encode(text), sha, branch: cfg.branch }) });
  sha = out.content.sha;
  return `Committed ${out.commit.sha.slice(0, 7)}. The fetch workflow starts on push.`;
}

/** Run the fetcher now (all, or some source ids). */
export async function runFetch(only) {
  if (cfg.backend === 'dev') {
    const res = await fetch('/__dev/run', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ only: only || null, force: true }) });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'run failed');
    return `Fetched ${data.totals.items} items, ${data.totals.errors} errors`;
  }
  await gh(`/actions/workflows/${cfg.workflow}/dispatches`, { method: 'POST', body: JSON.stringify({ ref: cfg.branch, inputs: { only: (only || []).join(','), force: 'true' } }) });
  return 'Fetch workflow dispatched. Health updates when it finishes (~1–3 min).';
}

/** Recent workflow runs (github only). */
export async function recentRuns() {
  if (cfg.backend !== 'github' || !getToken()) return [];
  const data = await gh(`/actions/workflows/${cfg.workflow}/runs?per_page=5`);
  return (data.workflow_runs || []).map((r) => ({ id: r.id, status: r.status, conclusion: r.conclusion, event: r.event, at: r.created_at, url: r.html_url }));
}
