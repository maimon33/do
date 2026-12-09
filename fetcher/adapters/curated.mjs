// Your own lists, kept in the repo (data/curated/*.json) or at a URL. Items use the normal item shape.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

export default {
  id: 'curated',
  label: 'Curated list',
  description: 'Hand-picked ideas, places or events from a JSON file in the repo (data/curated/) or a URL.',
  kinds: ['idea', 'place', 'food', 'event'],
  configSchema: {
    file: { type: 'string', label: 'Repo file', default: 'data/curated/ideas.json' },
    url: { type: 'string', label: 'Or URL', default: '' },
  },
  async fetch(source, { http, root }) {
    const c = source.config || {};
    let data;
    if (c.url) data = await http.json(c.url, { fixture: c.fixture });
    else {
      if (!c.file || c.file.includes('..')) throw new Error('config.file must be a path inside the repo');
      data = JSON.parse(await readFile(join(root, c.file), 'utf8'));
    }
    const items = Array.isArray(data) ? data : data.items;
    if (!Array.isArray(items)) throw new Error('expected an array or {items: []}');
    return items.map((it, i) => ({ kind: 'idea', id: it.id || String(i), ...it }));
  },
};
