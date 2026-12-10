import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deadSources, cleanReport, reviewReport, tryCandidate } from '../fetcher/maintain.mjs';
import { createHttp } from '../fetcher/http.mjs';

const now = new Date('2026-12-10T03:17:00Z');
const run = (daysAgo, ok, count) => ({ t: new Date(now - daysAgo * 864e5).toISOString(), ok, count });
const registry = { sources: [
  { id: 'dead', name: 'Dead', adapter: 'ical' },
  { id: 'empty', name: 'Empty', adapter: 'ical' },
  { id: 'recovered', name: 'Recovered', adapter: 'ical' },
  { id: 'fresh-fail', name: 'Fresh fail', adapter: 'ical' },
  { id: 'off', name: 'Off', adapter: 'ical', enabled: false },
  { id: 'weather', name: 'Weather', adapter: 'client' },
] };
const health = { sources: {
  dead: { error: 'HTTP 404', lastSuccess: '2026-11-01T00:00:00Z', history: [run(5, true, 9), run(2, false, 0), run(1, false, 0), run(0, false, 0)] },
  empty: { history: [run(2, true, 0), run(1, true, 0), run(0, true, 0)] },
  recovered: { history: [run(2, false, 0), run(1, true, 4), run(0, false, 0)] },
  'fresh-fail': { history: [run(0.2, false, 0), run(0.1, false, 0), run(0, false, 0)] },
  off: { history: [run(2, false, 0), run(1, false, 0), run(0, false, 0)] },
  weather: { history: [run(2, true, 0), run(1, true, 0), run(0, true, 0)] },
} };

test('deadSources: N bad runs spread over days; skips recovered, same-day bursts, disabled and client sources', () => {
  assert.deepEqual(deadSources(registry, health, { days: 3, now }).map((s) => s.id), ['dead', 'empty']);
});

test('cleanReport lists each dead source with its last error', () => {
  const md = cleanReport(deadSources(registry, health, { days: 3, now }), health, 3);
  assert.match(md, /\| `dead` \| Dead \| 2026-11-01 \| HTTP 404 \|/);
  assert.match(md, /\| `empty` \| Empty \| never \| returned no items \|/);
  assert.match(cleanReport([], health, 3), /No dead sources/);
});

test('reviewReport: only flagged sources, most flags first; empty when nothing flagged', () => {
  const md = reviewReport({ generatedAt: now.toISOString(), sources: {
    a: { reviewed: 5, score: 90, summary: 'fine', flags: [{ title: 'X', issue: 'bad-date', reason: 'past' }] },
    b: { reviewed: 5, score: 40, summary: 'poor', flags: [{ title: 'Y', issue: 'duplicate', reason: 'twice' }, { title: 'Z|z', issue: 'other', reason: 'r' }] },
    c: { reviewed: 5, score: 100, flags: [] },
  } });
  assert.ok(md.indexOf('`b`') < md.indexOf('`a`'));
  assert.ok(!md.includes('`c`'));
  assert.match(md, /\*\*Z\/z\*\*/);
  assert.equal(reviewReport({ sources: { c: { flags: [] } } }), '');
});

test('tryCandidate fetches through the adapter (fixtures) and reports errors instead of throwing', async () => {
  const http = createHttp({ fixtures: true, now });
  const ok = await tryCandidate({ id: 'cal', name: 'Cal', adapter: 'ical', kind: 'event', config: { url: 'https://example.org/x.ics' } }, { http, env: {}, now });
  const bad = await tryCandidate({ id: 'nope', name: 'Nope', adapter: 'ical', kind: 'event', config: { url: 'https://example.org/y.ics', fixture: 'missing.ics' } }, { http, env: {}, now });
  assert.equal(ok.error, undefined);
  assert.ok(ok.items.length > 0 && ok.items.every((i) => i.source === 'cal' && i.title));
  assert.equal(bad.items.length, 0);
  assert.ok(bad.error);
});
