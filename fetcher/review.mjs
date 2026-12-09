// AI review of fetched data: a spread-out sample of every source fetched this run goes to the model, which flags items
// that look wrong and rates the source. Report only (admin/data/review.json): published data is never changed.
// A per-run item cap bounds cost; failures never break a run.
import { extractJson } from './ai/json.mjs';

export const REVIEW_DEFAULTS = { enabled: true, maxItemsPerRun: 150, perSource: 30, tier: 'free' };
export const ISSUES = ['irrelevant', 'wrong-kind', 'duplicate', 'bad-date', 'bad-location', 'bad-translation', 'other'];

export function sample(items, n) {
  if (items.length <= n) return items;
  const step = items.length / n;
  return Array.from({ length: n }, (_, i) => items[Math.floor(i * step)]);
}

export function promptReview(batch, { source, today }) {
  return {
    system: 'You review listings fetched for a bilingual Hebrew/English things-to-do app in Israel. Reply with JSON only.',
    user: `Review a sample of items from the source "${source.name}" (adapter ${source.adapter}, kind ${source.kind}). Today is ${today}.
Flag only items with a real problem a user would notice:
- irrelevant: spam, ads, closed/private places, not something to do
- wrong-kind: the kind or categories clearly don't match the item
- duplicate: the same thing listed twice in this sample
- bad-date: in the past, impossible, or end before start
- bad-location: city/address clearly wrong or outside Israel
- bad-translation: the Hebrew (he) and English text don't match or read badly
- other: anything else clearly broken
Also rate the sample's overall quality 0–100 and sum it up in one short sentence.
Return {"score": 0-100, "summary": "...", "flags": [{"id": "...", "issue": "${ISSUES.join('|')}", "reason": "short reason"}]}.
ITEMS:
${JSON.stringify(batch)}`,
  };
}

const brief = (it, i) => ({
  id: String(i), kind: it.kind, title: it.title, he: it.he?.title, subtitle: it.subtitle,
  start: it.start, end: it.end, city: it.city, address: it.address, categories: it.categories,
  description: it.description?.slice(0, 200),
});

/** Review one source's items. -> { reviewed, score, summary, flags: [{ id, title, issue, reason }] } or null when over budget */
export async function reviewSource(source, items, { ai, budget, perSource = REVIEW_DEFAULTS.perSource, tier = 'free', today }) {
  const picked = sample(items, Math.min(perSource, budget.left));
  if (!picked.length) return null;
  budget.left -= picked.length;
  const out = extractJson(await ai.complete(promptReview(picked.map(brief), { source, today }), { task: 'review', tier, maxTokens: 4000 }));
  const flags = (out.flags || [])
    .map((f) => ({ item: picked[Number(f.id)], issue: ISSUES.includes(f.issue) ? f.issue : 'other', reason: String(f.reason || '').slice(0, 200) }))
    .filter((f) => f.item)
    .map(({ item, issue, reason }) => ({ id: item.id, title: item.title, issue, reason }));
  const score = Number(out.score);
  return { reviewed: picked.length, score: Number.isFinite(score) ? Math.max(0, Math.min(100, Math.round(score))) : null, summary: String(out.summary || '').slice(0, 300), flags };
}
