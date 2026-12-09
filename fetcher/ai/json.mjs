/** First balanced JSON object/array in a model reply (tolerates prose and ``` fences). From cookbook's prompts.js. */
export function extractJson(text) {
  const s = String(text || '').replace(/```(?:json)?/gi, '');
  const start = s.search(/[{[]/);
  if (start < 0) throw new Error('No JSON in model reply');
  const open = s[start], close = open === '{' ? '}' : ']';
  let depth = 0, inStr = false, esc = false;
  for (let i = start; i < s.length; i++) {
    const c = s[i];
    if (inStr) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false; continue; }
    if (c === '"') inStr = true;
    else if (c === open) depth++;
    else if (c === close && --depth === 0) return JSON.parse(s.slice(start, i + 1));
  }
  throw new Error('Unterminated JSON in model reply');
}
