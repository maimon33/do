// HTTP for adapters: timeouts, two retries on network errors / 429 / 5xx, a polite User-Agent, and a fixtures mode
// (`--fixtures`) that answers from test/fixtures/ so everything runs offline.
import { readFile } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), '..', 'test', 'fixtures');
const UA = 'do-app/0.1 (+https://do.maimons.dev; things-to-do aggregator)';

// Fixture placeholders keep demo data "upcoming": {{date:+2}} -> 2026-12-11, {{ics:+1T1930}} -> 20261210T193000,
// {{iso:+1T1930}} -> 2026-12-10T19:30:00 (local, no zone), {{fri:T1617}} / {{sat:T1717}} -> coming Shabbat
export function expandDates(text, now = new Date()) {
  const day = (off) => { const d = new Date(now); d.setDate(d.getDate() + Number(off)); return d; };
  const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  return text
    .replace(/\{\{date:([+-]\d+)\}\}/g, (_, o) => ymd(day(o)))
    .replace(/\{\{ymd:([+-]\d+)\}\}/g, (_, o) => ymd(day(o)).replace(/-/g, ''))
    .replace(/\{\{ics:([+-]\d+)T(\d{2})(\d{2})\}\}/g, (_, o, h, m) => `${ymd(day(o)).replace(/-/g, '')}T${h}${m}00`)
    .replace(/\{\{dmy:([+-]\d+)\}\}/g, (_, o) => ymd(day(o)).split('-').reverse().join('/'))
    .replace(/\{\{iso:([+-]\d+)T(\d{2})(\d{2})\}\}/g, (_, o, h, m) => `${ymd(day(o))}T${h}:${m}:00`)
    // {{fri:T1617}} -> the coming Friday (today if Friday) at 16:17 local; {{sat:...}} -> the Saturday after it
    .replace(/\{\{(fri|sat):T(\d{2})(\d{2})\}\}/g, (_, w, h, m) => { const add = (5 - now.getDay() + 7) % 7 + (w === 'sat' ? 1 : 0); return `${ymd(day(now.getDay() === 6 && w === 'sat' ? 0 : add))}T${h}:${m}:00`; });
}

export function createHttp({ fixtures = false, timeoutMs = 30_000, now = new Date(), log = () => {} } = {}) {
  async function raw(url, { method = 'GET', headers = {}, body, fixture, timeout = timeoutMs, encoding = 'utf-8' } = {}) {
    if (fixtures) {
      if (!fixture) throw new Error(`no fixture for ${new URL(url).hostname} (fixtures mode)`);
      return { status: 200, text: expandDates(await readFile(join(FIXTURES, fixture), 'utf8'), now) };
    }
    for (let attempt = 0; ; attempt++) {
      const wait = (why) => { log(`retry ${why} ${new URL(url).hostname}`); return new Promise((r) => setTimeout(r, 2000 * (attempt + 1))); };
      let res, text;
      try {
        res = await fetch(url, { method, headers: { 'user-agent': UA, accept: '*/*', ...headers }, body, signal: AbortSignal.timeout(timeout) });
        text = new TextDecoder(encoding).decode(await res.arrayBuffer());
      } catch (e) {
        if (attempt < 2) { await wait(e.name || 'network'); continue; }
        throw new Error(`${e.name === 'TimeoutError' ? 'timeout' : e.message} from ${new URL(url).hostname}`);
      }
      if ((res.status === 429 || res.status >= 500) && attempt < 2) { await wait(res.status); continue; }
      if (!res.ok) throw new Error(`HTTP ${res.status} from ${new URL(url).hostname}: ${text.slice(0, 160).replace(/\s+/g, ' ')}`);
      return { status: res.status, text };
    }
  }
  return {
    fixtures,
    text: async (url, opts) => (await raw(url, opts)).text,
    json: async (url, opts) => {
      const t = (await raw(url, opts)).text;
      try { return JSON.parse(t); } catch { throw new Error(`invalid JSON from ${new URL(url).hostname}`); }
    },
  };
}

/** Run fn over list with at most `limit` in flight; failures are collected, not thrown. */
export async function eachLimit(list, limit, fn) {
  const errors = [];
  let i = 0;
  const worker = async () => { while (i < list.length) { const x = list[i++]; try { await fn(x); } catch (e) { errors.push({ x, error: e }); } } };
  await Promise.all(Array.from({ length: Math.min(limit, list.length) }, worker));
  return errors;
}
