// Where the admin reads the sources list, and (dev only) how it saves and runs.
//   dev    → the local dev server (/__dev/*): edits sources/sources.json, runs the fetcher in-process
//   github → read-only: reads sources/sources.json from the public repo. Changes arrive as PRs from
//            .github/workflows/sources.yml or edits on GitHub; fetches run in .github/workflows/fetch.yml.
const cfg = window.DO_ADMIN || { backend: 'dev' };

export const backendKind = cfg.backend;
export const readOnly = cfg.backend !== 'dev';
export const schedule = cfg.schedule || '';
export const repoLabel = () => (cfg.backend === 'github' ? `${cfg.repo}@${cfg.branch}` : 'local dev server');
const gh = `https://github.com/${cfg.repo}`;
export const links = cfg.backend === 'github' ? {
  edit: `${gh}/edit/${cfg.branch}/${cfg.path}`,
  history: `${gh}/commits/${cfg.branch}/${cfg.path}`,
  fetch: `${gh}/actions/workflows/fetch.yml`,
  sources: `${gh}/actions/workflows/sources.yml`,
  prs: `${gh}/pulls?q=is%3Apr+is%3Aopen+label%3Asources`,
} : {};

/** -> registry object */
export async function loadSources() {
  if (cfg.backend === 'dev') return (await (await fetch('/__dev/sources')).json()).content;
  const res = await fetch(`https://raw.githubusercontent.com/${cfg.repo}/${cfg.branch}/${cfg.path}`, { cache: 'no-store' });
  if (!res.ok) throw new Error(`GitHub ${res.status}: could not read ${cfg.path}`);
  return res.json();
}

/** Persist the registry (dev only). Returns a human message. */
export async function saveSources(registry) {
  const res = await fetch('/__dev/sources', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ content: registry }) });
  const data = await res.json();
  if (!res.ok) throw new Error((data.errors || [data.error]).join('\n'));
  return 'Saved to sources/sources.json';
}

/** Run the fetcher now (dev only; all, or some source ids). */
export async function runFetch(only) {
  const res = await fetch('/__dev/run', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ only: only || null, force: true }) });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'run failed');
  return `Fetched ${data.totals.items} items, ${data.totals.errors} errors`;
}
