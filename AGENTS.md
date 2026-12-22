# Agent Notes

Tracked contributor and coding-agent working notes for this repo. Complements [`CONTRIBUTING.md`](CONTRIBUTING.md) (contribution process and PR checklist) and [`config/README.md`](config/README.md) (config schema). The public [`README.md`](README.md) stays user-facing; dev-only mechanics live here.

## Working Rules

- Inspect the existing code before editing.
- Preserve unrelated user changes in the worktree.
- Use `apply_patch` for manual edits.
- Do not edit `data.js` by hand; update the source logic (`scripts/update_data.js`, `unify.js`) or dictionaries (`config/`) instead.
- Enable the pre-commit hook once: `git config core.hooksPath scripts/hooks` (JS + `config/*.json` + staged `*.json` + `git diff --check`).
- Keep generated `data.js` changes separate from source/config changes when reviewing diffs.
- Before pushing, compare the generated timestamp in local `data.js` with `origin/main:data.js`; keep the newer version and discard the older one. Resolve this before staging other changes.
- CI auto-update pushes `Auto-update model data and exchange rates [skip ci]` to `main` directly via the `nichu42-auto-update` GitHub App bypass (data.js-only, main is protected; reusable `auto-update/data-cache` PR is fallback only). Fetch and rebase onto `origin/main` before pushing; any push to `main` triggers a fresh data regeneration run.
- Do not commit `.env` or expose API keys in logs, generated files, or comments.
- Treat `config/` as the contributor-maintained source of model aliases, slugs, display names, creators, and exclusions — **change a name/slug/label → `config/`**, **change a rule/heuristic → `unify.js`** (`getCleanModelId`, `regionBucketFromCode`, grouping). `config/sovereignty.json` additionally holds source-linked jurisdiction/retention/training/**hosting vs inference**/routing facts (`hosting` = gateway/control plane, `processing_region` = model inference; `EU-Sovereign` = `jurisdiction EU` + `hosting EU` non-US + `inference EU` non-US + European/open-weights on non-US EU infra); omitted blocks mean unknown — never fabricate or silently fill in. `config/creators.json`/`config/providers.json` are source of truth for `unify.js:CREATOR_NAMES`/`PROVIDER_DISPLAY_NAMES` (fallback hardcoded, overridden live from config in Node).
- Generic model facts (lab, modalities, reasoning, tool_call, weights, release, limits, description) are source of truth from `https://models.dev/models.json` (`MIT`) via `scripts/update_data.js` → `UNIFIED_MODELS[].modelsDev` (enriched when matched — verify via `data.js`); provider-specific pricing/limits/sovereignty stay per-provider — do not overwrite provider cost fields with `models.dev` values.

## Common Commands

```powershell
node scripts/update_data.js
node scripts/build_credits.js
node scripts/build_methodology.js
node scripts/build_privacy.js
node scripts/build_sitemap.js
node --test "scripts/**/*.test.js"
node scripts/validate_config.js
node scripts/check_invariants.js
node scripts/check_freshness.js
node scripts/check_links.js
node --check app.js
node --check unify.js
node --check scripts/update_data.js
node --check data.js
git diff --check
node -e "JSON.parse(require('fs').readFileSync('config/models.json','utf8'))"
```

For local Mistral API inspection, place `MISTRAL_API_KEY` in the gitignored root `.env`. Never print the key or commit `.env`.

### Run locally

```powershell
.\start.ps1                     # refresh data + rebuild docs + serve on :8080 (opens browser)
.\start.ps1 -SkipUpdate         # serve the checked-in cache, no network refresh
.\start.ps1 -SkipUpdate -Port 9090
```

```bash
./start.sh                      # Linux/macOS mirror of start.ps1
./start.sh --skip-update        # serve the checked-in cache, no network refresh
./start.sh --skip-update --port 9090 --no-browser
```

The launchers run the updater (needs `MISTRAL_API_KEY` in `.env` for the Mistral catalog), rebuild `credits/methodology/privacy.html`, then serve via `scripts/serve.js` (default `http://localhost:8080/`, override with `PORT`).

## CI Workflows

- `Validate` (every PR): hermetic — syntax, config schema, unit tests, invariants on committed data, generated docs in sync, no secret values, serve smoke test.
- `Update Model Data Cache` (2× daily, dispatch, config pushes): full refresh, then the invariant gate runs *before* commit so a bad scrape never lands on main/PR. Hands-off via `nichu42-auto-update` App: `APP_ID` (vars) + `APP_PRIVATE_KEY` (secrets) set and App in the `main-2` bypass list → direct push lands, no merge needed; otherwise reusable `auto-update/data-cache` PR. Checkout MUST use `persist-credentials: false` or the persisted GITHUB_TOKEN shadows the App token (GH013). Both this repo and `govalue` consume the same flow via the shared `nichu42/shared-workflows/actions/auto-commit@v4` (explicitly-scoped App token, direct push retried 3× with backoff before any PR fallback, superseded fallback PRs auto-closed by the next direct push) — fix publish bugs there once, not in inline copies. Opens `auto-update-failure` on hard failure (once, no repeat comments), closes on recovery. The network refresh is skipped on PRs (forks lack the key) — `Validate` covers those.
- `Link and freshness maintenance` (daily): `broken-link` / `data-stale` issues, opened once and closed on recovery.
- All jobs carry `timeout-minutes` so a hung fetch cannot burn runner minutes silently.
- A failed provider refresh drops that provider's data per policy (never preserved stale) — the board banner names the gap via `UPDATE_STATUS`.

## Data Configuration

Contributor-editable dictionaries are in `config/`:

- `models.json` is the model registry — `models` with per-model `display_name`/`creator`/`aliases`/`providers` (single format, sorted A–Z, `_help` inline docs; `-latest` via `models.dev`).
- `creators.json` — creator alias → pretty (global, substring match, sorted A–Z).
- `providers.json` — provider id → pretty badge (sorted A–Z).
- `mistral_pricing.json` (renamed from `mistral_models.json`) contains only Mistral pricing-page quirks: `aliases`/`api_aliases` + `excluded_prefixes` for OCR/embed/moderation products.
- `benchmark.json` — non-EU reference provider(s) for the detail modal (OpenRouter) plus excluded product suffixes (`:free`, `:batch`).
- `README.md` documents the JSON schema and contribution conventions.

Update these files instead of hardcoding provider-specific aliases in executable code. Prefer a narrow, explicit alias over a broad rule that could merge unrelated model families.

## Provider Policy

- Validate response shapes before serialization.
- Retry timeouts and HTTP failures with bounded backoff.
- Do not preserve stale provider data after a failed refresh.
- Keep native provider currencies when available.
- Exclude models without usable token pricing from the overview.
- Use the authenticated Mistral API for model IDs and metadata, and the public Mistral pricing pages for native USD/EUR prices.
- Keep regional Mistral entries as distinct offers with the documented regional premium; the 1.1x premium applies to cached-input rates too.
- Keep unknown context sizes visible when applying the minimum-context filter.

## Caching Policy

- Cache rates follow the same honesty rules as context sizes: unknown ≠ unsupported ≠ free. Only published rates reduce estimates; unknown support stays visible.
- Never fabricate cache rates. `scripts/update_data.js` drops invalid/non-positive cache values during generation; zero means "not offered" (EURouter sentinel), never free.
- The blended formula `p_eff = base·(1−s) + (s/R)·[w + (R−1)·r]` lives as constants in `app.js` (`CACHE_FORMULA_TEXT`, `CACHE_FORMULA_RULES`) and must stay mirrored in `METHODOLOGY.md`; regenerate `methodology.html` via `node scripts/build_methodology.js` after any change.
- Workload cost is computed per offer (input, output and cache rates of one provider together), never mixed across offers.
- Defaults: caching math on, Coding Agent preset s=93%, reuse R=16, 50k/500 tokens (2026 coding traces; write share ≈ s/R) — this replaced Agentic (s=80%, R=8) as the default and baked view, so `isDefaultBakedView()` and the updater's bake constants must stay Coding Agent. Calibration evidence is documented in METHODOLOGY.md.

## Scoring, Pareto & Docs Standards

- **EUR Value stays ours, EU-priced:** `Quality × affordabilityEU` over the cheapest EU offer's `(in+out)/2`, baked in `scripts/update_data.js`. Never use deggo's `priceValue`/`costPerTask` for rankings — they price from non-EU reference rates and are missing for many rated models. `scripts/check_invariants.js` fails if either field is baked into `data.js`.
- **Deggo version is data, not copy:** read `scoring.qualityVersion` into `DEGGO_META` at generation (`app.js: deggoQualityLabel()`); never hardcode `Quality vN` in UI/docs text — `METHODOLOGY.md`/`CREDITS.md` use the `{{DEGGO_QUALITY_VERSION}}` token replaced by their builders from committed `data.js`.
- **Training/retention quick filters** narrow offers per published sovereignty policy via `getActiveOffers` (model drops when no offer qualifies; unknown never passes; zero-retention satisfies ≤N-days). *No training only* is ON by default (`onlyNoTraining=true`, dropdown preselected, Pareto-header button pressed; "Remove all filters" clears it like the other default-on toggles). Dropdowns in the filter panel plus synced toggle buttons in the Pareto header (`syncPrivacyQuickButtons`; retention button toggles zdr↔any, dropdown keeps le30/60/90). When either is active, baked fast paths are off (`isDefaultBakedView`) and Pareto pricing uses the cheapest still-active offer.
- **Unknowns sort last:** in Quality/EUR Value/Context sorts, models without a quality match (or known context) always sort below known ones in both directions (unknown ≠ worst/0); among unknowns and ties, newest release first, then workload, then name (`newestFirstCompare` in `app.js`). Never reintroduce `-Infinity` sentinels (NaN comparator for unrated pairs).
- **Deggo-only naming, card-only exception:** UI/docs say "deggo Quality" generically; only the modal's verbatim cross-check block names Cursor / Datacurve / Epoch AI (CC BY 4.0), with source links from the deggo payload. Cross-checks never enter rankings, EUR Value or the Pareto chart.
- **Pareto placement:** above the table, directly below the filter panel (collapsible, default open) — with hundreds of paginated rows a below-table chart is unreachable. Vanilla SVG, theme variables only, `data-theme-step`, `Pareto frontier` heading with ELI5 `<abbr>` tooltip, preset buttons first (All models / Strict EU), separator, then per-criterion toggle buttons (`PARETO_CRITERIA` in `app.js`: EU provider & hosting [jurisdiction+hosting atomics grouped], EU/open-weights model) plus a cycling inference-tier button (Global Inference → EU Data Centre Inference → EU-Sovereign Inference, permanently highlighted since a tier is always selected; internal tier key for Global is `any`) — Strict EU preset = both toggles on + sovereign tier, All models = all off + Global tier; there are intentionally no standalone non-US-operator buttons (operator signal only enters via the sovereign inference tier; the six atomics in `euSovereignFlags` must stay equivalent to `isSovereign` when ANDed), median sweet-spot box (clamp 34–68%, hidden when empty), single solid frontier line, frontier models marked in-table by left accent bar + ★ on the current criteria/tier basis; the criteria/tier/preset buttons also narrow table offers via `getActiveOffers` (baked paths off while any is active; "Remove all filters" resets them too), no duplicated filter bar (the chart follows the main filters in place). Label cap: frontier always, non-frontier capped when >40 points (hover/focus names every dot).
- **Audience-first docs:** plain-English explanation before formulas in `METHODOLOGY.md`; keep the best-effort "as is" disclaimer (README/METHODOLOGY/footer) in sync when it changes.

## Theme & Styling Policy

- Dynamic markup rendered by `app.js` must not hardcode hex colors. Use theme variables: `--text-main` / `--text-muted` / `--text-dark` for text, `--savings-color` / `--eu-yellow` for accents, `--border-color` for borders. Hardcoded inline colors break one of the two themes.
- The legacy `[style*="color:#fff"]` attribute-selector overrides in `styles.css` are fragile — do not add to them; use classes plus explicit `:root[data-theme="light"]` rules instead.
- Accent palette per theme: dark = EU yellow (`#FFCC00` family), light = sky-blue family (`#0284c7` / `#0369a1` / `#075985`). Never introduce brown/gold text accents in light mode (explicit user decision, 2026-08-24).
- Every new animation needs a `prefers-reduced-motion` guard: CSS `@media (prefers-reduced-motion: no-preference)` block or a JS `matchMedia` check before animating.
- Modal provider cards must keep row alignment across cards: fixed section order (badge → slug → prices → cache → limits → features → sovereignty), min-height classes (`.modal-card-slug`, `.modal-card-cache`, `.modal-card-limits`, `.modal-card-sovereignty`), variable extras (aliases, alt IDs, infra) rendered last.
- Theme switching animates via the View Transitions API (circular wipe from the toggle) with a staggered `[data-theme-step]` fade fallback; new top-level sections should carry `data-theme-step` to join the fallback.
- Table rows use `content-visibility:auto` + `contain-intrinsic-size:auto 52px` (`styles.css:2087`) to skip offscreen layout.

## Performance & Rendering Policy

- Table is paginated: `PAGE 80` initial `tbody.innerHTML` + sentinel `<tr id="table-sentinel">` + `IntersectionObserver` `rootMargin 800px` loading `60` more on scroll (`app.js:1400` `renderTableChunked`). `window._tableObserver`/`window._loadAllTableRows` exposed for `END`/`#data-notice` anchor flush (loads all remaining synchronously before jump) — keeps native `END` and disclaimer button working.
- `scheduleRender()` and `applyFiltersAndRender()` defer when `document.hidden` (`_deferredRender`) and cancel `_renderRaf`/`_renderTimeout`/`scheduleRender._raf` + observer on `visibilitychange` (`app.js:3081`) to avoid hidden-tab queue burst that froze system 10-15s on tab return.
- `appendChunk` yields via `performance.now()>8ms` → `setTimeout+rAF` to keep main thread responsive.
- Slugs are single-line `white-space:nowrap` + `text-overflow:ellipsis` (`app.js:2445`, `styles.css:1579`) — copy via button (`navigator.clipboard.writeText`) shows full `rawModelId`.
- EU pin: when `inference==eu` requires special slug (`@eu`, `@regional`), `unify.js:975` keeps EU survivor only and `app.js:2446` shows full `rawModelId` with `(EU pin required)` hint so sovereignty badge below is truthful.

## SEO Policy

- `index.html` head is hand-maintained (no builder): title ≤ ~65 chars, meta description 140–155 chars, canonical, `robots` with `max-image-preview:large`, OG/Twitter `summary_large_image` with `assets/social-preview.png` (1200×630 PNG) + width/height/type, `favicon.ico` + webp icon + apple-touch + `manifest.webmanifest`. Keep social title/description in sync with the head. The Organization/Article `logo` stays `assets/logo_1000px.webp` (org logo ≠ share card).
- `index.html` JSON-LD `@graph` = WebSite + WebApplication + Organization (`#organization`, 1000px logo, sameAs GitHub) + FAQPage. FAQPage questions must exactly match the visible `.seo-faq` `<details>` summaries — update both together.
- Crawlable body (the dashboard table is JS-rendered, so crawlers only see this): `.seo-intro` (H2 + provider list + methodology/credits/privacy links) + `.seo-faq` (5 `<details>`) + `<noscript>` fallback; new top-level sections carry `data-theme-step`. The provider list (Cortecs, Eden AI, EURouter, GreenPT, Mammouth AI, Mistral AI + Regional, Opper AI, Requesty AI; OpenRouter as non-EU reference) must stay in sync with `config/providers.json` + `config/benchmark.json` — update `index.html` intro/FAQ/JSON-LD and `llms.txt` together when providers change.
- Never nest extra elements/text inside `h1.brand-title`: its gradient `background-clip:text` + `drop-shadow` filter paints descendant text visibly straight through `.visually-hidden` clipping (ghosted wordmark, reproduced headless). Screen-reader/SEO suffixes go as siblings — e.g. the `.visually-hidden` span inside the brand link but outside the `h1`.
- `.seo-*`/`.visually-hidden` styles use theme variables only (no hex), same rule as the Theme policy.
- CSS cache-buster `styles.css?v=YYYYMMDD` is hardcoded in `index.html`, `404.html`, and `scripts/build_{credits,methodology,privacy}.js` — bump all five together after any `styles.css` change, then regenerate the three docs.
- Builder head template (all three `build_*.js`): per-page 140–155-char description, OG/Twitter share card `assets/social-preview.png` + dimensions, `summary_large_image`, favicon.ico + manifest, Article `author`/`publisher` Organization + `mainEntityOfPage`. After template edits regenerate via the three build scripts; `Validate` fails on out-of-sync html. The auto-update workflow commits `credits/methodology/privacy.html` + `sitemap.xml` only — `index.html` / `404.html` / `llms.txt` / `manifest.webmanifest` ship via normal PRs.
- Static SEO files: `404.html` (branded, `noindex`, never in sitemap), `assets/social-preview.png` (checked-in 1200×630 share card — regenerate only on rebrand: python3 + Pillow + system Noto Sans over `assets/logo_1000px.webp`, dark navy `#0b1020` + EU-yellow accents), `llms.txt` (absolute URLs, keep docs links + provider list current), `manifest.webmanifest` (description mirrors the meta description; icons 100/250/500/1000), `sitemap.xml` via `node scripts/build_sitemap.js` (4 content pages only — never add `404.html`), `robots.txt` minimal (`Allow: /` + sitemap line).
- `scripts/serve.js`: keep `MIME_TYPES` in sync when adding new static extensions (`.txt` / `.xml` / `.webmanifest` present); missing paths fall back to `404.html` with 404 status.

## Verification Notes

- Pricing/caching logic can be verified headlessly: in Node, stub `document` (`readyState: 'loading'`, `getElementById` → null, `querySelectorAll` → []) and `window`/`localStorage`, then `require` unify.js as global `EuroUnify`, eval `data.js` + `app.js` together, call `loadExchangeRate()` / `fetchModels()` and assert getter outputs against the worked examples in `METHODOLOGY.md`. Grouping/unification runs at generation time (updater + unify.js) — there is no browser-side `processAndUnifyModels` anymore.
- Stress-test getter changes across all unified models × {cache math on/off} × {caching filter on/off} × {EUR/USD} — this combination matrix caught nothing less, and everything since.
- After updater changes, check generated coverage counts (models with read/write rates per provider) before and after regeneration.
- After pricing/caching changes, regenerate `methodology.html` via `node scripts/build_methodology.js` and re-verify the worked examples against app output.
