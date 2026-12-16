# AI_STATE

## Purpose & stack
- "do": find things to do. Mobile-first PWA + desktop layout; admin for sources at `/admin/`.
- Node 22 ESM, no framework; esbuild bundle; static S3 website + Cloudflare (DNS, cache, Zero Trust Access on `/admin`).
- Data pipeline: GitHub Actions `fetch.yml` (daily 03:17 UTC, on sources/fetcher/curated push, manual dispatch) → `out/` → bucket; then `sources.yml clean` on the scheduled run. Public repo = free Actions minutes.

## Key files
- `shared/rank.js` — recommendation engine (filters + weighted score + diversity)
- `fetcher/run.mjs` — fetch/normalize/tile/health/publish
- `sources/sources.json` — the registry, source of truth in git (Israel bbox default; Hebcal Tel Aviv; OSM culture/outdoors/active/food/stations; TMDB IL; Claude ideas; curated; Ticketmaster + iCal template disabled)
- `web/js/views/discover.js` — plan sentence + pickers + results
- `web/admin/admin.js`, `web/admin/backend.js` — admin UI; edits via the dev server locally, read-only in production (reads sources.json from raw.githubusercontent.com, links to GitHub)
- `fetcher/maintain.mjs` — clean / discover / review commands behind `.github/workflows/sources.yml`
- `fetcher/review.mjs` — AI review of fetched data (report only → `admin/data/review.json`)
- `terraform/main.tf` — infra for this app (state key `platform/prod/do.tfstate`)

## Decisions
- Terraform needs >= 1.10 (S3 lockfile); the zone is SSL strict, so `cloudflare_ruleset.ssl_flexible` sets flexible for this host only and is the zone's single `http_config_settings` ruleset (add other hosts' config rules there). The S3 bucket was created outside Terraform and imported.
- Static-only first (user's choice); the maimons-infra EC2 host is the fallback if a server is ever needed (e.g. per-user AI, private APIs, write endpoints).
- Everything runs on GitHub Actions (owner's choice after trying a Worker + Lambda; both removed 2026-12-10). Production admin is read-only: no tokens in the browser; sources change only through git (PRs from `sources.yml` or manual edits). History = git history of sources.json.
- `sources.yml` (manual: clean | discover | review; clean also after the daily fetch): clean → PR setting `enabled: false` on sources bad (failed or 0 items) in their last N runs spread over ≥ N-1 days; discover → Claude premium tier + `web_search_20260318` proposes iCal/JSON feeds, each must return ≥1 normalized item, added `enabled: false` with notes; review → issue from review.json. Branch `bot/sources-<action>` is force-pushed while its PR is open; a new PR also opens an alert issue assigned to the owner. Requires repo setting "Allow GitHub Actions to create pull requests" (on). Workflow-token PRs don't trigger CI.
- Manual workflow runs are limited to collaborators with write access: GitHub enforces it for workflow_dispatch; a guard step re-checks `collaborators/<actor>/permission`. No `pull_request_target` / comment triggers anywhere, so fork PRs never see secrets.
- AI review (`fetcher/review.mjs`): after translation, a spread sample (30/source, 150/run, `defaults.review` overrides) of each source fetched OK goes to the model; flags + score + summary in `admin/data/review.json`, shown in the admin. Report only, never changes published data.
- Weather is a "client" source: the phone calls Open-Meteo; the fetcher only health-checks it.
- AI runs only in CI (never per user) through `fetcher/ai/engine.mjs` (cookbook design: free = claude-haiku-5-5, premium = claude-sonnet-5-5 with only ANTHROPIC_API_KEY; AI_FREE_*/AI_PREMIUM_* overrides). Used by the idea generator and by translation (he↔en fill, cached in admin/data/translations.json, 300 items/run cap).
- Local dev runs in Docker (owner's preference): compose `app` (dev, :5173), `test`, `preview` (nginx, :8080).
- UI in English and Hebrew (RTL), switch in the header and settings, saved on the device. Hebrew item text from OSM `name:he`/Hebrew `name`, Hebcal `hebrew`, TMDB `he-IL`, Claude (`title_he`), curated `he` fields. Hebrew calendar dates are opt-in.

## Known issues / not verified
- overpass-api.de refuses AWS IPs (probed from Lambda 2026-12-10); fine from GitHub Actions. Don't move fetching to AWS without a proxy.
- External APIs were not reachable from the build sandbox: adapters are tested against fixtures only. First live run will tell (admin health page).
- Opening hours are shown raw (OSM `opening_hours`), not parsed; "day"-only places are hidden after 19:00 instead.
- Movies have no showtimes (TMDB has none); a movie is suggested with the nearest reachable cinema.
- Docker image not built in the sandbox (Docker Hub blocked there); the CI `docker` job is its first real build.
- Ticketmaster coverage for Israel unknown (disabled).
- Admin UI is English only.
- iCal / Ticketmaster events have no Hebrew text unless the feed itself is Hebrew; the json adapter can map `he.*` fields.

## Open items
- Real Israeli event feeds (municipal open data, venue iCal feeds, Meetup groups) — add via admin.
- Opening-hours parsing; better transit (GTFS) estimates; share-a-plan links.

## Session Log
### 2026-12-09 — v0.1 MVP
- Built shared engine, fetcher with 9 adapters, PWA (discover/calendar/saved/settings), admin, CI, Terraform, tests (24).

### 2026-12-09 — Docker for local dev
- Dockerfile (dev/test/build/preview targets), docker-compose.yml, docker/nginx.conf, .dockerignore; CI builds the test and preview images.

### 2026-12-09 — Hebrew
- `web/js/i18n.js` (strings, labels, Hebrew sentence grammar, formatters, gematria), all views translated, RTL CSS, Rubik for Hebrew headings.
- Engine reasons became keys; sources now publish `he` text; curated ideas translated; tests for string parity and Hebrew content.

### 2026-12-09 — AI translation + RTL alignment
- AI engine ported from cookbook (providers, tiers, usage/cost), translation step with cache/budget/negative cache, admin AI tile + per-source setting, fixture model for offline runs.
- Text alignment follows the UI direction (mixed-script titles no longer align by their own script); Hebrew hero on one line.

### 2026-12-09 — Time awareness
- `shared/hours.js`: OSM opening_hours subset + typical hours (`slot`) per place type and per idea; ranking needs enough open time after travel; "open till" chip.
- Kids: nothing starting after 20:00, plans end 20:30; late → "tomorrow morning?" screen. Passed "till noon/evening" options are disabled; a stale choice searches till midnight and says so.

### 2026-12-09 — First deploy
- Repo pushed to github.com/maimon33/do; Terraform applied (bucket imported, DNS, Access on /admin, flexible-SSL config rule for the 525).
- Only Cloudflare secrets are set; TMDB/Anthropic/Ticketmaster secrets still to add (fetch sources that need them fail until then).

### 2026-12-10 — Admin API Worker, sources registry in S3
- Admin saves/loads via `worker/admin-api.mjs` (Terraform-deployed; workers.dev off); fetch.yml downloads the registry from S3; GitHub token/dispatch removed from the admin.
- Open: history listing reads one ListObjectsV2 page (first 1000 snapshots); after 1000 saves it needs pagination or pruning.

### 2026-12-10 — Fetcher moved to Lambda; AI review
- Lambda `do-fetch` + Scheduler + SSM params (Terraform); Worker `POST /admin/api/fetch`; admin Run fetch / per-source ▶ back, save starts a fetch, AI review panel.
- GitHub Actions no longer fetches; `fetch.yml` = test + deploy Lambda code (+ forced run), manual dispatch invokes the Lambda.
- Open: SSM values must be set by the owner (until then: no AI, TMDB/Ticketmaster fail, no Cloudflare purge). GitHub secrets for the old fetch (ANTHROPIC/TMDB/…) are now unused.

### 2026-12-10 — Back to GitHub Actions; sources maintenance workflow
- Destroyed Lambda, Scheduler, SSM params, Worker, IAM user/roles (Terraform); deleted `admin/config/` from S3. sources.json in git is the source of truth again; fetch.yml fetches daily.
- New `sources.yml` (clean/discover/review → PR + alert issue), `fetcher/maintain.mjs`; AI engine's Anthropic provider takes server tools and resumes `pause_turn`.
- Open: ANTHROPIC_API_KEY / TMDB / Ticketmaster GitHub secrets must be added by the owner (discover and AI review need the Anthropic key).

### 2026-12-10 — Israel-only, 30-day window, Shabbat times hidden
- Fetcher drops dated items outside now..now+`defaults.horizonDays` (default 30, allowed 14–30) and geo items outside the Israel bbox; counts appear as a source warning.
- Calendar/planner no longer show candle-lighting/havdalah (owner: no religious times); they still drive the Shabbat transit rule. All holidays kept.

### 2026-12-10 — Cinema showtimes (Planet + Seret)
- New adapters `planet` (planetcinema.co.il Quickbook API, tenant 10100; Rav-Hen tenant 10104 returned 404) and `seret` (movieTable.asp per city/day). Sources `planet-il`, `seret-il`, daily, 7 days. Live run: 237 + 806 items, ~90 s (Seret is ~440 POSTs at concurrency 3).
- Cinema City's site sits behind a bot check: deliberately not scraped; its cinemas come through Seret.
- `http.mjs`: two retries with backoff on network errors/timeouts/429/5xx, `encoding` option, `eachLimit`. Adapters get `warn()`.
- Paid alternative if scraping breaks: AMODB (~$3–5/mo, 5 chains) — not built.
- Fixed detail-sheet hero: portrait posters overflowed the 180px banner (pre-existing for TMDB too).

### 2026-12-10 — Seret off; Rav-Hen, Hot Cinema, Leaan added
- `seret-il` disabled: seret.co.il answers 403 to GitHub Actions runners (works from Israeli IPs).
- `planet` adapter now takes `path` + `brand`: Rav-Hen is the same Quickbook API at `rav-hen.co.il/rh/…`, tenant 10104 (source `ravhen-il`, 2 cinemas).
- New `hotcinema` adapter (source `hotcinema-il`): homepage → theater ids + posters, `/tickets/TheaterEvents2?theatreid=N` per theater; booking `/order?theaterId&eventId`. No coordinates in the API → city centre. Dubbed = family; `IsPreformance` (sic) rows are stand-up nights → `kind: event`.
- New `leaan` adapter (source `leaan-il`): leaan.co.il homepage `__NEXT_DATA__` → `initialState.search.events` (~280 events: music, stand-up, theatre/lectures, kids, sport). Skips sold-out, subscriptions and anything spanning > 2 days (season tickets). Small towns not in `shared/places.js` have no coordinates.
- Checked and not built: Cinema City (Wix; screenings load through session-bound backend calls behind a bot check), Barby (`/api/*` 403), Lev (cascading per-film dropdown requests — possible, fragile), Tel Aviv/Jerusalem cinematheques (HTML only), Eventim/Go-out/Zappa (no response), Kupat/Smarticket (no public listing data). None of the venue WordPress sites run The Events Calendar REST API.
- Open: all of the above were verified from an Israeli IP only; the first GitHub run decides whether they're geo-blocked like Seret.

### 2026-12-10 — Fetch job summary
- `fetcher/summary.mjs` renders the GitHub job summary from `out/admin/data/health.json`: run totals, AI models/calls/cost per task/translation backlog, and per source status, items, time, score, translated/waiting, notes (error, stale, warnings, not due). Disabled sources are listed in one line. ⚠️ means stale or a real warning (window drops don't count).

### 2026-12-10 — Admin ops panels; weekly discover
- New `fetcher/ops.mjs` (fetch.yml step "Run and storage stats", after Publish): `aws s3api list-objects-v2` + health.json → `admin/data/ops.json` (run URL/sha, storage per prefix data/admin/app + 5 largest data files, rolling 60-run history). History survives because fetch.yml syncs admin/data down before running.
- `sources.yml` runs on a schedule (Sun 04:00 UTC; schedule defaults the action to discover). Discover now configures AWS and uploads `admin/data/discover.json` (added feeds + samples, rejected + reasons, AI usage). Its GitHub summary is the same report.md as the PR body.
- Admin: panels Last run (tiles + recent runs table with GitHub links), AI usage (tier models, last run/7d/30d cost, per model tokens, per task, translation/review), Storage (S3), Discover. 7/30-day AI cost covers fetch runs only; discover cost is shown separately.
- GitHub fetch summary gains an S3 line.
- Decision: the repo stays public (owner, 2026-12-10). Actions logs and summaries are public: never print secrets, key-bearing URLs or personal data there (rule in CLAUDE.md).

### 2026-12-14 — Results map
- List/Map switch on Discover and Saved (`prefs.resultsView`, saved on the device). Map: Leaflet 1.9 (lazy chunk, ~150 KB, not in the main bundle), CARTO tiles (light/dark follow the theme), your location as a blue dot, one pin per spot (count badge when several results share it, top pick outlined in accent), tapping a pin shows that spot's cards under the map; ideas without a place are counted under the map.
- New: `web/js/views/map.js`, `web/js/mappoints.js` (+ `test/map.test.js`), `web/js/lib/leaflet.js`; build now uses esbuild code splitting + `.png` file loader (Leaflet CSS images).
- Not verified: real tiles (CARTO blocked in the sandbox; pins/layout checked in Chromium, en/he, mobile/desktop). CARTO's free basemaps are for non-commercial use with attribution; switch the `TILES` URLs in map.js if that changes.
- Docker: `leaflet` is a new dependency → `docker compose up --build --force-recreate` once.

