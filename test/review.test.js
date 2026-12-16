import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sample, reviewSource } from '../fetcher/review.mjs';
import { normalizeItem } from '../shared/schema.js';
import { run } from '../fetcher/run.mjs';
import { fixtureNow } from './now.js';

const items = Array.from({ length: 10 }, (_, i) => normalizeItem({ kind: 'event', title: `Item ${i}`, id: String(i) }, { source: 's' }));
const src = { id: 's', name: 'S', adapter: 'json', kind: 'event' };
const reply = (obj) => ({ calls: 0, available: () => true, async complete() { this.calls++; return JSON.stringify(obj); } });

test('sample spreads across the list and never exceeds n', () => {
  assert.deepEqual(sample(items, 3).map((i) => i.title), ['Item 0', 'Item 3', 'Item 6']);
  assert.equal(sample(items, 50).length, 10);
});

test('reviewSource maps flags to real items, clamps score, normalizes issues, spends budget', async () => {
  const ai = reply({ score: 140, summary: 'ok', flags: [{ id: '1', issue: 'duplicate', reason: 'twice' }, { id: '2', issue: 'weird' }, { id: '99', issue: 'other' }] });
  const budget = { left: 4 };
  const r = await reviewSource(src, items, { ai, budget, perSource: 30, today: '2026-12-10' });
  assert.equal(r.reviewed, 4);
  assert.equal(budget.left, 0);
  assert.equal(r.score, 100);
  assert.deepEqual(r.flags.map((f) => [f.title, f.issue]), [['Item 2', 'duplicate'], ['Item 5', 'other']]);
  assert.equal(await reviewSource(src, items, { ai, budget, today: '2026-12-10' }), null, 'no budget → no call');
  assert.equal(ai.calls, 1);
});

test('fixtures run writes admin/data/review.json and records review usage', async () => {
  const out = await mkdtemp(join(tmpdir(), 'do-review-'));
  const { health } = await run({ fixtures: true, now: fixtureNow(), out, force: true, log: () => {} });
  const review = JSON.parse(await readFile(join(out, 'admin', 'data', 'review.json'), 'utf8'));
  const reviewed = Object.values(review.sources);
  assert.ok(reviewed.length > 0, 'some sources reviewed');
  assert.ok(reviewed.every((r) => r.score === 80 && r.flags.length === 1 && r.flags[0].reason === 'fixture flag'));
  assert.equal(health.run.ai.review.flagged, reviewed.length);
  assert.ok(health.run.ai.usage.byTask.review.calls >= reviewed.length);
});

test('a failing model never breaks the run', async () => {
  const out = await mkdtemp(join(tmpdir(), 'do-review-'));
  const ai = { available: () => true, status: () => ({}), usage: () => ({}), async complete() { throw new Error('down'); } };
  const { health } = await run({ fixtures: true, now: fixtureNow(), out, force: true, ai, log: () => {} });
  assert.ok(health.run.ai.review.failed > 0);
});
