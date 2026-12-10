// sources/sources.json: the list of sources, kept in git. Changed by merging the sources workflow's PRs
// (.github/workflows/sources.yml) or by hand. Validation errors stop the run: a broken registry should never publish.
import { readFile } from 'node:fs/promises';
import { ADAPTERS } from './adapters/index.mjs';

export const ID_RE = /^[a-z0-9][a-z0-9-]{1,40}$/;

export function validateRegistry(reg) {
  const errors = [];
  if (!reg || typeof reg !== 'object') return ['registry is not an object'];
  if (!Array.isArray(reg.sources)) errors.push('sources must be an array');
  const ids = new Set();
  for (const [i, s] of (reg.sources || []).entries()) {
    const at = `sources[${i}]${s?.id ? ` (${s.id})` : ''}`;
    if (!s || typeof s !== 'object') { errors.push(`${at}: not an object`); continue; }
    if (!ID_RE.test(s.id || '')) errors.push(`${at}: id must be lowercase letters, digits, dashes`);
    if (ids.has(s.id)) errors.push(`${at}: duplicate id`);
    ids.add(s.id);
    if (!s.name) errors.push(`${at}: name is required`);
    if (!ADAPTERS[s.adapter]) errors.push(`${at}: unknown adapter "${s.adapter}"`);
    if (s.weight != null && !(s.weight >= 0 && s.weight <= 100)) errors.push(`${at}: weight must be 0-100`);
    if (s.everyHours != null && !(s.everyHours >= 0)) errors.push(`${at}: everyHours must be >= 0`);
    if (s.config != null && typeof s.config !== 'object') errors.push(`${at}: config must be an object`);
    if (s.translate != null && ![true, false, 'auto', 'on', 'off'].includes(s.translate)) errors.push(`${at}: translate must be auto | on | off`);
  }
  const tr = reg.defaults?.translate;
  if (tr != null && (typeof tr !== 'object' || (tr.maxItemsPerRun != null && !(tr.maxItemsPerRun >= 0)) || (tr.tier != null && !['free', 'premium'].includes(tr.tier)))) errors.push('defaults.translate: { enabled, maxItemsPerRun >= 0, batchSize, tier: free|premium }');
  const hz = reg.defaults?.horizonDays;
  if (hz != null && !(Number.isInteger(hz) && hz >= 14 && hz <= 30)) errors.push('defaults.horizonDays must be a whole number of days, 14-30');
  const bbox = reg.defaults?.area?.bbox;
  if (bbox && !(Array.isArray(bbox) && bbox.length === 4 && bbox.every(Number.isFinite))) errors.push('defaults.area.bbox must be [south, west, north, east]');
  return errors;
}

export async function loadRegistry(path) {
  const reg = JSON.parse(await readFile(path, 'utf8'));
  const errors = validateRegistry(reg);
  if (errors.length) throw new Error(`Invalid ${path}:\n  ${errors.join('\n  ')}`);
  reg.defaults = { timezone: 'Asia/Jerusalem', horizonDays: 30, ...reg.defaults };
  reg.sources = reg.sources.map((s) => ({ enabled: true, weight: 50, everyHours: 6, config: {}, ...s }));
  return reg;
}
