// Jewish & Israeli holidays, Shabbat candle-lighting and havdalah — Hebcal.com (CC BY 4.0). No key.
export default {
  id: 'hebcal',
  label: 'Hebcal holidays & Shabbat',
  description: 'Israeli holiday schedule, modern Israeli holidays, candle-lighting and havdalah times for a city.',
  kinds: ['holiday'],
  configSchema: {
    geonameid: { type: 'number', label: 'GeoNames city id', default: 293397, help: '293397 Tel Aviv · 281184 Jerusalem · 294801 Haifa · 295530 Beersheba' },
    days: { type: 'number', label: 'Days ahead', default: 120 },
    minor: { type: 'bool', label: 'Include minor holidays', default: true },
    lang: { type: 'select', label: 'Titles', default: 's', options: ['s', 'h', 'he-x-NoNikud'], help: 's = Sephardic transliteration, h = Hebrew' },
  },
  async fetch(source, { http, now }) {
    const c = { geonameid: 293397, days: 120, minor: true, lang: 's', ...source.config };
    const start = new Date(now); start.setDate(start.getDate() - 1);
    const end = new Date(now); end.setDate(end.getDate() + Number(c.days));
    const ymd = (d) => d.toISOString().slice(0, 10);
    const q = new URLSearchParams({
      v: '1', cfg: 'json', maj: 'on', min: c.minor ? 'on' : 'off', mod: 'on', nx: 'off', mf: 'on', ss: 'off', s: 'off',
      i: 'on', c: 'on', M: 'on', lg: c.lang, geo: 'geoname', geonameid: String(c.geonameid), start: ymd(start), end: ymd(end),
    });
    const data = await http.json(`https://www.hebcal.com/hebcal?${q}`, { fixture: 'hebcal.json' });
    return (data.items || []).map((it) => {
      const timed = it.date.includes('T');
      const tag = it.category === 'candles' ? 'candles' : it.category === 'havdalah' ? 'havdalah' : it.category;
      return {
        id: `${it.date}-${it.category}-${it.title}`,
        kind: 'holiday',
        title: it.title,
        description: it.memo,
        start: it.date,
        allDay: !timed,
        url: it.link,
        tags: [tag, it.subcat].filter(Boolean),
        he: it.hebrew ? { title: timed && (tag === 'candles' || tag === 'havdalah') ? `${it.hebrew} ${it.date.slice(11, 16)}` : it.hebrew } : undefined,
        extra: it.yomtov ? { yomtov: true } : undefined,
      };
    });
  },
};
