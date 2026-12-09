// Movies in Israeli cinemas — TMDB "now playing" + "upcoming" for a region, in English and Hebrew.
// Needs TMDB_API_KEY (v3 key) or TMDB_TOKEN (v4 read token). Attribution required by TMDB terms.
export default {
  id: 'tmdb',
  label: 'TMDB movies in cinemas',
  description: 'Now playing and upcoming movies for a region (posters, ratings, genres), with Hebrew titles and overviews.',
  kinds: ['movie'],
  needsEnv: ['TMDB_API_KEY|TMDB_TOKEN'],
  configSchema: {
    region: { type: 'string', label: 'Region (ISO 3166-1)', default: 'IL' },
    language: { type: 'string', label: 'Main language', default: 'en-US' },
    hebrew: { type: 'bool', label: 'Also fetch Hebrew titles & overviews (he-IL)', default: true },
    pages: { type: 'number', label: 'Pages per list', default: 2 },
  },
  async fetch(source, { http, env }) {
    const c = { region: 'IL', language: 'en-US', hebrew: true, pages: 2, ...source.config };
    const key = env.TMDB_API_KEY, token = env.TMDB_TOKEN;
    if (!key && !token && !http.fixtures) throw new Error('set TMDB_API_KEY or TMDB_TOKEN');
    const headers = token ? { authorization: `Bearer ${token}` } : {};
    const base = 'https://api.themoviedb.org/3';

    async function pull(language) {
      const he = language.startsWith('he');
      const sfx = he ? '-he' : '';
      const qs = (extra) => new URLSearchParams({ language, ...(key ? { api_key: key } : {}), ...extra });
      const genres = new Map(((await http.json(`${base}/genre/movie/list?${qs({})}`, { headers, fixture: `tmdb-genres${sfx}.json` })).genres || []).map((g) => [g.id, g.name]));
      const movies = new Map();
      for (const list of ['now_playing', 'upcoming']) {
        for (let page = 1; page <= c.pages; page++) {
          const data = await http.json(`${base}/movie/${list}?${qs({ region: c.region, page: String(page) })}`, { headers, fixture: `tmdb-${list}${sfx}.json` });
          for (const m of data.results || []) if (!movies.has(m.id)) movies.set(m.id, { ...m, list });
          if (page >= (data.total_pages || 1)) break;
        }
      }
      return { genres, movies };
    }

    const main = await pull(c.language);
    const heb = c.hebrew && !c.language.startsWith('he') ? await pull('he-IL').catch(() => null) : null;
    const subtitle = (m, genres) => [m.release_date?.slice(0, 4), (m.genre_ids || []).map((id) => genres.get(id)).filter(Boolean).slice(0, 2).join(' · '), m.vote_count > 20 ? `★ ${m.vote_average.toFixed(1)}` : null].filter(Boolean).join(' · ');

    return [...main.movies.values()].map((m) => {
      const g = (m.genre_ids || []).map((id) => main.genres.get(id)).filter(Boolean);
      const family = g.includes('Animation') || g.includes('Family');
      const h = heb?.movies.get(m.id);
      return {
        id: String(m.id),
        kind: 'movie',
        title: m.title,
        subtitle: subtitle(m, main.genres),
        description: m.overview,
        image: m.poster_path ? `https://image.tmdb.org/t/p/w342${m.poster_path}` : undefined,
        url: `https://www.themoviedb.org/movie/${m.id}`,
        start: m.release_date || undefined,
        allDay: true,
        categories: ['cinema', ...(family ? ['family'] : [])],
        moods: ['chill', 'cozy', ...(g.includes('Romance') ? ['romantic'] : []), ...(g.includes('Action') || g.includes('Adventure') ? ['adventurous'] : []), ...(g.includes('Comedy') ? ['social'] : [])],
        audience: family ? ['kids', 'partner', 'friends', 'solo'] : m.adult ? ['partner', 'friends', 'solo'] : undefined,
        adult: m.adult || undefined,
        indoor: true,
        duration: 140,
        price: 2,
        tags: [m.list === 'upcoming' ? 'upcoming' : 'now playing', ...g],
        he: h ? { title: h.title !== m.title ? h.title : undefined, description: h.overview || undefined, subtitle: subtitle(h, heb.genres) } : undefined,
        extra: { rating: m.vote_average, votes: m.vote_count, list: m.list },
      };
    });
  },
};
