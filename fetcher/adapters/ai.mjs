// Idea pool written by an AI model: things to do that no API lists ("bake sufganiyot", "sunset at a
// viewpoint"), in English and Hebrew. Runs in the fetcher through the shared AI engine (fetcher/ai/engine.mjs),
// never per user, so cost is a few calls a week.
import { INTERESTS, MOODS, COMPANY } from '../../shared/taxonomy.js';
import { extractJson } from '../ai/json.mjs';

const SYSTEM = 'You write short, concrete, upbeat suggestions for things to do, in English and natural Israeli Hebrew. Reply with JSON only.';

export default {
  id: 'ai',
  label: 'AI idea generator',
  description: 'Generates a pool of tagged activity ideas in English + Hebrew, aware of the season and upcoming holidays.',
  kinds: ['idea'],
  needsAi: true,
  configSchema: {
    count: { type: 'number', label: 'Ideas per run', default: 40 },
    focus: { type: 'text', label: 'Extra instructions', default: 'People living in Israel. Mix at-home, nearby-outdoor and family ideas. Include a few tied to upcoming holidays.' },
    tier: { type: 'select', label: 'AI tier', default: 'free', options: ['free', 'premium'], help: 'free = fast/cheap model, premium = stronger model (falls back to free)' },
  },
  async fetch(source, { ai, now, peek }) {
    const c = { count: 40, tier: 'free', ...source.config };
    if (!ai?.available()) throw new Error('no AI provider configured (set ANTHROPIC_API_KEY)');
    const holidays = [...new Set(peek('holiday').filter((h) => h.allDay && !h.tags?.includes('candles')).map((h) => `${h.title} (${h.start})`))].slice(0, 12);
    const user = `Today is ${now.toISOString().slice(0, 10)}. Write ${c.count} varied ideas of things to do.
${c.focus || ''}
Upcoming holidays: ${holidays.join('; ') || 'none'}.

Return a JSON array. Each element:
{"title": short imperative (max 8 words), "description": one or two sentences,
 "title_he": the same title in natural, idiomatic Israeli Hebrew (no niqqud), "description_he": the description in Hebrew,
 "categories": subset of ${JSON.stringify(INTERESTS.map((i) => i.id))} (use "home" for at-home ideas),
 "moods": subset of ${JSON.stringify(MOODS.map((m) => m.id))}, "audience": subset of ${JSON.stringify(COMPANY.map((m) => m.id))} (empty = anyone),
 "indoor": true|false|null, "price": 0-3, "duration": minutes,
 "slot": [fromHour, toHour] — hours of the day when it makes sense (24h clock; toHour may pass 24, e.g. [20, 26] for late night), "holidays": [holiday names it fits, e.g. "Chanukah"], "weather": "sun"|"hot"|null, "icon": one emoji}`;
    const text = await ai.complete({ system: SYSTEM, user }, { task: 'ideas', tier: c.tier, maxTokens: 12000 });
    const ideas = extractJson(text);
    if (!Array.isArray(ideas)) throw new Error('model did not return a JSON array');
    return ideas.map(({ title_he: th, description_he: dh, ...i }) => ({ ...i, kind: 'idea', id: i.title, he: { title: th, description: dh } }));
  },
};
