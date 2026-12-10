// AI engine for the fetcher — same shape as maimon33/cookbook's api/src/ai.js:
//   pluggable providers (anthropic Messages API, any OpenAI-compatible /chat/completions),
//   two tiers with a fallback chain, usage + cost accounting.
//
//   premium request -> premium provider -> free provider
//   free request    -> free provider    (-> premium only with { upgrade: true })
//
// Env (all optional except a key):
//   ANTHROPIC_API_KEY                      shared by any tier whose provider is anthropic
//   AI_FREE_PROVIDER / AI_FREE_MODEL / AI_FREE_BASE_URL / AI_FREE_API_KEY
//   AI_PREMIUM_PROVIDER / AI_PREMIUM_MODEL / AI_PREMIUM_BASE_URL / AI_PREMIUM_API_KEY
//   AI_TIMEOUT_MS (default 90000)
// With only ANTHROPIC_API_KEY set: free = claude-haiku-5-5, premium = claude-sonnet-5-5 (cookbook's defaults).
// In fixtures mode a local provider answers from test/fixtures/ (no network, no key).
import { readFile } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tokenCost } from './prices.mjs';

const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'test', 'fixtures');

function anthropic({ baseUrl, apiKey, model }, timeoutMs) {
  // `tools` takes Anthropic server tools (e.g. web search); a server-tool turn that pauses is resumed (pause_turn).
  return async ({ system, user }, { maxTokens = 4000, tools }) => {
    const messages = [{ role: 'user', content: user }];
    const total = { in: 0, out: 0, text: '' };
    for (let attempt = 0, turns = 0; ; attempt++) {
      const res = await fetch(`${baseUrl || 'https://api.anthropic.com'}/v1/messages`, {
        method: 'POST',
        signal: AbortSignal.timeout(timeoutMs),
        headers: { 'content-type': 'application/json', 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' },
        body: JSON.stringify({ model, max_tokens: maxTokens, system, messages, ...(tools ? { tools } : {}) }),
      });
      const data = await res.json().catch(() => ({}));
      if ((res.status === 429 || res.status === 529 || res.status >= 500) && attempt < 2) { await sleep(2000 * (attempt + 1)); continue; }
      if (!res.ok) throw new Error(`anthropic ${res.status}: ${data?.error?.message || res.statusText}`);
      total.in += data.usage?.input_tokens || 0; total.out += data.usage?.output_tokens || 0;
      total.text += (data.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('');
      if (data.stop_reason === 'refusal') throw new Error(`anthropic refused (${data.stop_details?.category || 'no category'})`);
      if (data.stop_reason === 'pause_turn' && ++turns < 5) { messages.push({ role: 'assistant', content: data.content }); attempt = -1; continue; }
      return { text: total.text, model, ...total };
    }
  };
}

function openaiCompatible({ baseUrl, apiKey, model }, timeoutMs) {
  return async ({ system, user }, { maxTokens = 4000 }) => {
    const res = await fetch(`${baseUrl.replace(/\/$/, '')}/chat/completions`, {
      method: 'POST',
      signal: AbortSignal.timeout(timeoutMs),
      headers: { 'content-type': 'application/json', ...(apiKey ? { authorization: `Bearer ${apiKey}` } : {}) },
      body: JSON.stringify({ model, temperature: 0.2, max_tokens: maxTokens, messages: [{ role: 'system', content: system }, { role: 'user', content: user }] }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`${new URL(baseUrl).hostname} ${res.status}: ${data?.error?.message || res.statusText}`);
    return { text: data.choices?.[0]?.message?.content || '', model, in: data.usage?.prompt_tokens || 0, out: data.usage?.completion_tokens || 0 };
  };
}

// Offline stand-in: canned replies per task, translations from a small dictionary.
function fixtureProvider() {
  return async ({ user }, { task }) => {
    if (task === 'translate') {
      const dict = JSON.parse(await readFile(join(FIXTURES, 'ai-translations.json'), 'utf8'));
      const to = /TARGET: (he|en)/.exec(user)?.[1];
      const items = JSON.parse(user.slice(user.indexOf('ITEMS:') + 6));
      const out = items.map((it) => {
        const o = { id: it.id };
        for (const f of ['title', 'subtitle', 'description', 'address']) if (it[f] && dict[to]?.[it[f]]) o[f] = dict[to][it[f]];
        return o;
      });
      return { text: JSON.stringify({ items: out }), model: 'fixture', in: user.length / 4 | 0, out: 50 };
    }
    const f = JSON.parse(await readFile(join(FIXTURES, `anthropic-${task}.json`), 'utf8'));
    return { text: f.content.map((b) => b.text).join(''), model: 'fixture', in: 500, out: 900 };
  };
}

function tierConfig(env, tier) {
  const T = tier.toUpperCase();
  let provider = env[`AI_${T}_PROVIDER`] || '';
  let model = env[`AI_${T}_MODEL`] || (tier === 'free' ? env.AI_MODEL : '') || '';
  if (!provider && env.ANTHROPIC_API_KEY) provider = 'anthropic';
  if (provider === 'anthropic' && !model) model = tier === 'free' ? 'claude-haiku-5-5' : 'claude-sonnet-5-5';
  const apiKey = env[`AI_${T}_API_KEY`] || (provider === 'anthropic' ? env.ANTHROPIC_API_KEY || '' : '');
  return { provider, model, apiKey, baseUrl: env[`AI_${T}_BASE_URL`] || '' };
}

function makeProvider(p, timeoutMs) {
  if (!p.provider || !p.model) return null;
  if (p.provider === 'anthropic') return p.apiKey ? anthropic(p, timeoutMs) : null;
  if (p.provider === 'openai') return p.baseUrl ? openaiCompatible(p, timeoutMs) : null;
  throw new Error(`Unknown AI provider "${p.provider}" (use anthropic | openai)`);
}

export function createAi({ env = process.env, fixtures = false, log = () => {} } = {}) {
  const timeoutMs = Number(env.AI_TIMEOUT_MS) || 90_000;
  const cfg = { free: tierConfig(env, 'free'), premium: tierConfig(env, 'premium') };
  const providers = fixtures
    ? { free: fixtureProvider(), premium: fixtureProvider() }
    : { free: makeProvider(cfg.free, timeoutMs), premium: makeProvider(cfg.premium, timeoutMs) };
  const usage = { calls: 0, errors: 0, tokensIn: 0, tokensOut: 0, cost: 0, byModel: {}, byTask: {}, lastError: null };

  function record(task, r) {
    usage.calls++;
    usage.tokensIn += r.in; usage.tokensOut += r.out;
    const c = tokenCost(r.model, r.in, r.out) || 0;
    usage.cost += c;
    const m = (usage.byModel[r.model] ||= { calls: 0, tokensIn: 0, tokensOut: 0, cost: 0 });
    m.calls++; m.tokensIn += r.in; m.tokensOut += r.out; m.cost += c;
    const t = (usage.byTask[task] ||= { calls: 0, cost: 0 });
    t.calls++; t.cost += c;
  }

  /** -> reply text. Throws when every provider in the chain failed. */
  async function complete(prompt, { tier = 'free', task = 'misc', maxTokens, upgrade = false, tools } = {}) {
    const chain = tier === 'premium' ? ['premium', 'free'] : upgrade ? ['free', 'premium'] : ['free'];
    let last = null;
    for (const name of chain) {
      const fn = providers[name];
      if (!fn) continue;
      try {
        const r = await fn(prompt, { task, maxTokens, tools });
        record(task, r);
        return r.text;
      } catch (e) {
        last = e;
        usage.errors++;
        usage.lastError = String(e.message || e).slice(0, 200);
        log(`ai ${name} ${task} failed: ${e.message}`);
      }
    }
    throw last || new Error('No AI provider is configured (set ANTHROPIC_API_KEY)');
  }

  const describe = (name) => ({ configured: !!providers[name], provider: fixtures ? 'fixture' : cfg[name].provider || null, model: providers[name] ? (fixtures ? 'fixture' : cfg[name].model) : null });
  return {
    complete,
    available: () => !!(providers.free || providers.premium),
    status: () => ({ free: describe('free'), premium: describe('premium') }),
    usage: () => ({ ...usage, cost: Math.round(usage.cost * 10000) / 10000 }),
  };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
