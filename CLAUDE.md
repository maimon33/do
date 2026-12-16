# do — Agent Guide

Phone-first PWA that suggests things to do. Fully static: S3 bucket `do.maimons.dev` behind Cloudflare (eu-central-1).
External sources are fetched by GitHub Actions (`fetch.yml`, daily), not a server. See also `AI_STATE.md`.

## Layout
- `shared/` — pure ESM used by BOTH the fetcher (Node) and the client (bundled): `taxonomy.js` (interests, moods, transport, OSM tag rules), `schema.js` (item shape + `normalizeItem`), `time.js` (windows; weekend = Fri+Sat), `geo.js` (travel estimates), `rank.js` (the engine).
- `fetcher/` — `run.mjs` (CLI + `run()`), `ai/engine.mjs` (cookbook-style AI providers/tiers/usage), `translate.mjs` (AI he↔en fill, cached, capped), `registry.mjs` (validates `sources/sources.json`), `health.mjs` (autoScore), `http.mjs` (fixtures mode), `adapters/*.mjs`, `lib/ics.mjs`.
- `sources/sources.json` — the source registry, in git. Changed through PRs from `.github/workflows/sources.yml` (clean / discover) or by hand; `/admin` is read-only in production.
- `data/curated/*.json` — hand-written items (curated adapter).
- `web/` — client (vanilla JS, no framework): `js/main.js` shell + hash routes, `js/views/*`, `js/data.js` (catalog + weather), `sw.js`, `app.css`.
- Results map (`js/views/map.js`, pure grouping in `js/mappoints.js`): List/Map switch on Discover and Saved (`prefs.resultsView`). Leaflet is lazy-loaded through `js/lib/leaflet.js` (its own chunk; build uses esbuild `splitting`), CSS via `@import` at the top of `app.css`; the dev server serves `/node_modules/leaflet/`. Tiles: CARTO Voyager / Dark Matter (attribution must stay visible); CARTO needs a key → `MAP_API_KEY` (Actions variable in CI, `.env` locally) → `DO_CONFIG.mapKey` → `?key=` on tile URLs. It is public by design; it is restricted by domain in CARTO's dashboard, never committed. Pins group results within ~10 m; movies sit at their suggested cinema; the map container is `dir="ltr"`. `web/admin/` — admin UI (`backend.js` = dev server, or read-only from GitHub).
- `fetcher/summary.mjs` — markdown run summary (health.json → the fetch job's GitHub summary page).
- `fetcher/ops.mjs` — after publishing, fetch.yml lists the bucket and writes `admin/data/ops.json` (GitHub run link, S3 objects/bytes per prefix, last 60 runs with AI calls/tokens/cost). `maintain.mjs discover --json` writes `admin/data/discover.json`. Both feed admin panels (Last run, AI usage, Storage, Discover).
- `fetcher/maintain.mjs` — clean / discover / review (used by `sources.yml`; discover is scheduled weekly, Sun 04:00 UTC). `fetcher/review.mjs` — AI review (report only → `admin/data/review.json`).
- `scripts/build.mjs` (esbuild → `dist/`), `scripts/dev.mjs` (dev server + `/__dev/*` admin API).
- `Dockerfile`, `docker-compose.yml`, `docker/nginx.conf` — local dev/test/preview in containers.
- `test/` — `node --test`; `test/fixtures/` = recorded API responses with date placeholders (`{{date:+1}}`, `{{ics:+0T2100}}`, `{{fri:T1617}}`) + `demo-sources.json` (fixtures-only sources).
- `terraform/` — bucket, Cloudflare DNS, Access app on `/admin`, bucket write policy for the GitHub role, flexible-SSL config rule.

## Conventions
- Adapters return raw objects; `normalizeItem` is the only gate into published data. Never publish secrets: keys come from env (`${env.X}` in json adapter config).
- New adapter: add `fetcher/adapters/x.mjs` with `{ id, label, description, kinds, needsEnv, configSchema, fetch }`, register in `adapters/index.mjs`, add a fixture + test. The admin builds its form from `configSchema`.
- Published data is Israel-only and near-term: `run.mjs#inWindow` keeps dated items not yet over and starting within `defaults.horizonDays` (14–30, default 30; movies exempt from the past check), `inArea` drops coordinates outside `defaults.area.bbox`.
- Cinema showtimes: `planet` (Quickbook JSON, booking link per screening; also Rav-Hen via `path: rh`, tenant 10104), `hotcinema` (JSON per theater) and `seret` (seret.co.il HTML, windows-1255, all cities × 7 days; skips Planet cinemas, places cinemas at the city centre from `shared/places.js`; disabled — 403 from GitHub runners). Events: `leaan` (leaan.co.il page data). One `movie` item per film per cinema with `showtimes: [{at, url?, tags?}]`; `rank.js` picks the first reachable screening that ends in the window. Adapters that make many requests use `eachLimit` and `warn()`: partial failures are warnings, total failure or an unrecognised page is an error.
- Shabbat times (Hebcal candles/havdalah) are fetched but never shown; they only feed `restPeriods` (no trains/buses, shop-hours warning). Holidays are shown.
- A failing source keeps its previous files (`stale: true` in the manifest); CI fails only when every enabled source fails.
- Sources with > 1500 geo items are split into 0.5° tiles; the client loads tiles within ~60 km.
- Ranking must stay pure/synchronous (runs on phones). Israel rules: weekend Fri–Sat; no trains/buses when the outing starts inside Shabbat/yom tov (Hebcal candles→havdalah).
- Bucket layout: `/data/*` public (fetch.yml), `/admin/*` behind Access, everything else from deploy.yml. deploy.yml must never delete `data/` or `admin/data/`.
- Workflows: manual runs only for collaborators with write access (guard step); never add `pull_request_target` or comment-triggered jobs that see secrets.
- The repo is public, so Actions logs, job summaries, PRs and issues are public (the owner's choice; it stays public). Never print anything sensitive there: no keys or tokens, no URLs carrying them (`http.mjs` errors name only the hostname; keep it that way), no personal data. Detailed or private stats belong in `admin/data/*` (behind Cloudflare Access), not in the GitHub summary.
- Escape all HTML through `html```; `raw()` only for trusted strings.
- **Languages (en + he, RTL):** every UI string lives in `web/js/i18n.js` (`STRINGS.en` / `STRINGS.he`, same keys and `{params}` — a test enforces it); taxonomy labels in `LABELS.he`. The choice is stored in `localStorage['do:lang']` (first visit follows the browser) and sets `<html lang dir>`. `shared/rank.js` returns reasons as `{ k, p, tone }`; `views/common.js#reasonText` words them. Item text in Hebrew comes from sources as `item.he.{title,subtitle,description,address,city}` (niqqud stripped by `normalizeItem`); read item text with `loc(item, field)`. CSS uses logical properties (`margin-inline-*`, `inset-inline-*`, `text-align: start`); arrows that must mirror get `.flip`. Wrap mixed-script fragments in `\u2068…\u2069` or `<bdi>`, time ranges in `\u2066…\u2069`.
- AI translation runs after fetching, per source policy (`translate: auto|on|off`, auto = event/idea/movie/holiday). Cache: `admin/data/translations.json`. Budget: `defaults.translate.maxItemsPerRun`. Never fail a run on AI errors. Any new AI use goes through `ai.complete(prompt, { task, tier })` so usage and cost are recorded.
- Every event gets a city (`fetcher/run.mjs#withCity`, `shared/places.js`): canonical `city`, Hebrew `he.city`, and the lowercase English name as a tag. From the source's city, else address/venue text (en/he aliases), else size-weighted nearest city centre.
- Time awareness lives in `shared/hours.js` (OSM `opening_hours` → else `item.slot` typical hours) and `rank.js` (`lateForKids`, bedtime 20:30). New place types need a `slot` in `OSM_RULES`; ideas should carry `slot` (AI prompt asks for it).
- Hebrew calendar dates are an optional setting (`prefs.hebrewDates`, off by default) via `fmt.hebrewDate` (gematria).

## Commands
The owner runs everything through Docker (prefer these over bare npm in docs and instructions):
`docker compose up` · `LIVE=1 docker compose up` · `docker compose run --rm test` · `docker compose run --rm app npm run fetch -- --fixtures` ·
`docker compose --profile preview up --build preview` (nginx, :8080).
Dockerfile targets: `dev` (bind-mounted repo, `node --watch-path=scripts --watch-path=fetcher --watch-path=shared scripts/dev.mjs`; every start rebuilds the sample data), `test`, `build`, `preview`. Changing `docker-compose.yml` or the Dockerfile needs `docker compose up --build --force-recreate`.
`node_modules` lives in an anonymous volume so the container's Linux esbuild never mixes with the host's.
Plain npm equivalents: `npm run dev` · `npm test` · `npm run fetch[:fixtures]` · `npm run build [-- --with-data]`
