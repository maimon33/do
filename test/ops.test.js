import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ops } from '../fetcher/ops.mjs';
import { discoverJson } from '../fetcher/maintain.mjs';

const health = (t) => ({ run: { startedAt: t, trigger: 'schedule', durationMs: 1000, totals: { items: 10, errors: 1 }, ai: { usage: { calls: 2, tokensIn: 100, tokensOut: 50, cost: 0.01 } } } });
const listing = { Contents: [{ Key: 'index.html', Size: 100 }, { Key: 'data/s/a.json', Size: 5000 }, { Key: 'data/s/b.json', Size: 7000 }, { Key: 'admin/data/health.json', Size: 300 }] };

test('ops: storage per prefix, largest data files, run link, rolling history', () => {
  const env = { GITHUB_SERVER_URL: 'https://github.com', GITHUB_REPOSITORY: 'o/r', GITHUB_RUN_ID: '9', GITHUB_SHA: 'abc' };
  const first = ops(health('2026-12-10T03:17:00Z'), listing, null, env);
  assert.deepEqual(first.storage.prefixes, { app: { objects: 1, bytes: 100 }, data: { objects: 2, bytes: 12000 }, admin: { objects: 1, bytes: 300 } });
  assert.deepEqual(first.storage.largest.map((o) => o.key), ['data/s/b.json', 'data/s/a.json']);
  assert.equal(first.run.url, 'https://github.com/o/r/actions/runs/9');
  assert.deepEqual(first.history[0], { t: '2026-12-10T03:17:00Z', trigger: 'schedule', ms: 1000, items: 10, errors: 1, aiCalls: 2, tokensIn: 100, tokensOut: 50, aiCost: 0.01, url: first.run.url });
  const second = ops(health('2026-12-11T03:17:00Z'), listing, first, {});
  assert.equal(second.history.length, 2);
  assert.equal(ops(health('2026-12-11T03:17:00Z'), listing, second, {}).history.length, 2, 'the same run is not counted twice');
});

test('discoverJson: added feeds with samples, rejected with reasons, AI usage', () => {
  const src = { id: 'x', name: 'X', adapter: 'ical', kind: 'event', config: { url: 'https://x/feed.ics' }, notes: 'n' };
  const d = discoverJson({ added: [{ src, items: [{ title: 'A', start: '2026-12-20T18:00:00Z' }] }], rejected: [{ c: { name: 'Y', config: { url: 'https://y' } }, why: 'returned no items' }], usage: { calls: 1, tokensIn: 5, tokensOut: 6, cost: 0.2, byModel: {} }, now: new Date('2026-12-13T04:00:00Z') });
  assert.equal(d.added[0].url, 'https://x/feed.ics');
  assert.deepEqual(d.added[0].sample, [{ title: 'A', start: '2026-12-20T18:00:00Z' }]);
  assert.deepEqual(d.rejected, [{ name: 'Y', url: 'https://y', why: 'returned no items' }]);
  assert.equal(d.ai.cost, 0.2);
});
