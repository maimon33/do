# Sources

Every source is one entry in `sources/sources.json`:

```json
{ "id": "osm-culture", "name": "OSM — museums…", "adapter": "overpass", "kind": "place",
  "enabled": true, "weight": 65, "everyHours": 168, "config": { … }, "attribution": "…", "homepage": "…", "notes": "…" }
```

- **weight** (0–100) is your judgement. **autoScore** (0–100) is measured every run: reliability 40% (last 20 runs),
  freshness 25% (last success vs. `everyHours`), completeness 20% (useful fields per item), volume 15%.
- **everyHours**: the fetch runs every 3 h, but skips a source that succeeded more recently than this. 0 = every run.
- A failing source keeps serving its last good data (marked stale) and shows its error in the admin.

## Adapters

| adapter | what | needs |
|---|---|---|
| `hebcal` | Israeli holidays, candle-lighting, havdalah for a city (GeoNames id) | — |
| `overpass` | OpenStreetMap features by tag filter inside a bbox (places, food, stations) | — |
| `ical` | any public `.ics` feed (venue, Google Calendar, Meetup group) | — |
| `json` | any JSON API with a field map (`itemsPath`, `map`), `${env.KEY}` in url/headers | optional secret |
| `tmdb` | now playing + upcoming movies for a region | `TMDB_API_KEY` or `TMDB_TOKEN` |
| `ticketmaster` | Discovery API events by country | `TICKETMASTER_API_KEY` |
| `curated` | a JSON list in `data/curated/` (or a URL) | — |
| `ai` | AI-written idea pool in English + Hebrew (season + upcoming holidays aware) | AI engine (`ANTHROPIC_API_KEY`) |
| `client` | live API the phone calls (weather); fetcher only monitors it | — |

## Hebrew

Items may carry Hebrew text in `he: { title, subtitle, description, address, city }`; the app shows it when the UI is in Hebrew
and falls back to the main fields otherwise. Overpass fills it from `name:he` (or a Hebrew `name`), Hebcal from `hebrew`,
TMDB from a second `he-IL` pass, the AI adapter from `title_he`/`description_he`, curated files directly, and the json adapter
through map targets like `"he.title": "name_he"`.

## AI translation

After every fetch, `fetcher/translate.mjs` fills the language a source didn't give:
English-only text gets Hebrew (`he.*`), Hebrew-only text (a Hebrew source) gets English in the main fields.
Fields: `title`, `subtitle`, `description`, `address`.

- **Which sources:** each source's `translate`: `auto` (default — events, ideas, movies, holidays), `on`, or `off`.
  Places and food are off by default (proper names, thousands of rows); switch a source on in the admin if you want it.
- **Cost control:** `defaults.translate` in `sources.json` (admin → Defaults): `enabled`, `maxItemsPerRun` (default 300),
  `batchSize` (25 per request), `tier` (`free` = Haiku). Whatever doesn't fit waits for the next run.
- **Cache:** `admin/data/translations.json` in the bucket (behind Access), keyed by target language + source text.
  A text is paid for once; entries unused for 120 days are dropped; a text the model fails on twice is not retried.
- **Engine:** `fetcher/ai/engine.mjs`, the same design as cookbook's `api/src/ai.js`: `anthropic` or any
  OpenAI-compatible provider, `free`/`premium` tiers with a fallback chain, tokens and estimated cost recorded per run
  (admin → AI tile, and the fetch job summary). The idea generator (`ai` adapter) uses the same engine.
- Offline (`--fixtures`), a stand-in model answers from `test/fixtures/ai-translations.json`.

## Adding a source

From the admin: **＋ Add source** → pick an adapter → fill the form → **Add** → **Save** (commits, fetch runs).
By hand: edit `sources/sources.json`, push. Secrets go in GitHub → Settings → Secrets and variables → Actions.

New kind of source? Write an adapter (`fetcher/adapters/x.mjs`), register it, add a fixture under `test/fixtures/` and a test.

## Candidates worth adding (check terms and endpoints first)

- **Tel Aviv-Yafo open data** (opendatasource.tel-aviv.gov.il): DigiTel events, cinemas, galleries, parks; needs a developer key from their API portal → `json` adapter.
- **data.gov.il** (CKAN): national datasets, e.g. nature reserves and heritage sites → `json` with `itemsPath: result.records`.
- **Venue calendars**: many theatres, museums and clubs publish `.ics` or Google Calendar feeds → `ical` with a fixed `venue`.
- **Meetup groups**: `https://www.meetup.com/<group>/events/ical/` → `ical`.
- **Israel Nature and Parks Authority / KKL** site lists → `curated` or `json`.
- **More OSM**: `["tourism"="camp_site"]`, `["leisure"="dog_park"]`, `["amenity"="planetarium"]`, `["sport"="climbing"]`.
