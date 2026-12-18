# Cost & Caching Methodology

**Last reviewed:** 2026-12-18

EuroInference compares the same AI model across European providers. Prices are public listings, Quality is deggo's Quality score (currently Quality {{DEGGO_QUALITY_VERSION}}, via [models.deggo.fyi](https://models.deggo.fyi/docs) — the version is read from the live feed at build time, never hardcoded), and EUR Value is EuroInference's own heuristic (Quality × affordabilityEU) mixing that Quality with *European* pricing. Deliberately, EUR Value is **not** deggo's own Value score or its per-task cost: those use deggo's non-EU reference pricing and are missing for many rated models, while a European price board must rank by what European inference actually costs — and show a Value for every rated model that has an EU price.

## What you see

* **Input / Output** — cheapest list price per 1M tokens.
* **Workload Cost** — what you'd actually pay for your token counts, with your caching settings. Cheapest offer wins.
* **Quality** — deggo Quality {{DEGGO_QUALITY_VERSION}} (0–100) via [models.deggo.fyi](https://models.deggo.fyi).
* **EUR Value** — quality per euro at list price: `Quality × affordability`, where `blended = (input + output)/2` *from the single cheapest EU offer* (the offer with minimal `(in+out)/2`; input and output are taken together, not mixed across providers) and `affordability = 1/(1+log10(1+blended·8)·0.45)` — `8` and `0.45` are heuristic scaling (log-dampened per Weber-Fechner) chosen to spread Value across our price range, not fitted to demand data. Higher = more quality for the money. Not affected by the workload sliders.
* **Pareto frontier** (chart above the table, below the filters) — no single score can know your hard requirements, so the chart plots the raw trade-off instead: Quality (up) against the same blended board price behind EUR Value (left = cheaper). Models on the line are *unbeatable* — nothing visible is both smarter and cheaper. Click any dot for the full provider comparison.

Switching EUR/USD only converts the displayed numbers — rankings stay on EUR prices.

Models without a Quality match show `?` and always sort *below* rated models in the Quality, EUR Value and Context columns — in both sort directions (unknown is not worst). Among themselves they are ordered newest first, then cheapest workload.

## Workload Cost in one line

```
p_eff = base·(1−s) + (s/R)·[w + (R−1)·r]
total = (p_eff·input + out·output) / 1,000,000
```

* `base` / `out` — list prices.
* `s` — share of input from cache (Chat 0%, RAG 40%, Coding Agent 93% — the default).
* `R` — how often a cached prompt is reused (2, 4, 8, 16, or ∞).
* `r` / `w` — provider's cache read / write price. If a rate isn't published, we use `base` (no discount) — unknown never means free.

Turn off *prompt caching* and `p_eff = base`.

## How to read the Pareto frontier

One number can never encode *your* constraints — a sovereignty requirement, a context minimum, a budget ceiling. The frontier chart therefore shows the trade-off itself, for exactly the models your filters currently show:

* **Left = cheaper, up = smarter.** Horizontal position is the blended list price `(input + output)/2` of the cheapest board-provider offer (per 1M tokens, log scale) — the same price behind EUR Value, so the chart and the Value column never disagree. The sovereignty buttons above the chart let you require individual criteria — EU provider & hosting, European/open-weights model, and a cycling inference-tier button (Global Inference → EU Data Centre Inference → EU-Sovereign Inference; Global Inference means no inference requirement — the cheapest board offer wherever it runs — the middle tier is the EU(US) badge tier, the last excludes it) — and each model is then priced at its cheapest offer meeting the enabled criteria, dropping out if it has none. The same buttons also narrow the table: only offers meeting the enabled criteria are shown and priced there (a model drops out when none qualify). With none enabled the chart uses the All-models basis above; with all enabled it is the *Strict EU* view (presets: *All models* / *Strict EU*). Strict EU is sparse by design: most European gateways route inference globally or via US sub-processors, and closed US models never qualify. (The modal badge's EU(US) vs EU-Sovereign distinction applies in full there; in the chart it enters only via the EU-Sovereign inference tier.)
* **The line is the shortlist.** A model on the solid line cannot be beaten on both axes by any other visible model. Dots below/right of it are *dominated* — hover one to see by whom. The shaded top-left box marks the better-than-median half on both axes.
* **Click any dot** to open the usual detail view (offers limited by your current filters, with cache rates and sovereignty rows).
* **In the table**, frontier models carry a ★ and a left accent bar, computed on the same criteria/tier basis as the chart, so the shortlist stays visible while you scroll the offers below the chart. The marking follows your current filters, like the chart.

## Caching in practice

Defaults are **Coding Agent 93% / R=16, on** (50k input / 500 output tokens). That now matches what 2026 production coding traces actually measure — roughly 93% cache-read, 5% cache-write, 1% fresh input and 1% output — instead of the older, more conservative agentic assumption (80% / R=8) it replaced. Our formula has no separate fresh/write shares, so R=16 puts the write share at `s/R ≈ 5.8%` and prices the remainder at base: close to the measured mix, deliberately a little conservative on the fresh share. This is why cache-*write* pricing matters so much in coding loops: when almost everything is a re-read, the occasional write can be half the input bill.

Per offer we show: **Priced** (rate published), **Supported, no rate**, **Not supported**, **Unknown**. Only *Priced* gives a discount.

## Where the numbers come from

Prices are fetched directly from the providers' own APIs twice daily from their public listings (Cortecs, EURouter, Mammouth, Mistral, etc.). Mistral `@regional` is 1.1×. Invalid rates are dropped.

Quality is deggo's published Quality {{DEGGO_QUALITY_VERSION}} (read from the feed's `scoring.qualityVersion` at build time). We don't store the raw benchmark tables and don't synthesize scores from sub-scores. Matching a score to a model is deliberate, not fuzzy: exact id, separator-insensitive identifier (`qwen3.7-plus` = `qwen3-7-plus`), then a unique suffix — ambiguous matches stay unrated instead of attaching a wrong score, and `config/deggo_slug_map.json` pins the known slug mismatches. Each score records how it matched; the detail view shows the slug and method.

Inside the detail view only, deggo's card-only cross-checks (CursorBench by Cursor, DeepSWE by Datacurve, Epoch ECI by Epoch AI under CC BY 4.0) are shown as reference values with source links. They let you sanity-check the synthesized Quality against single benchmarks and never enter rankings, EUR Value or the Pareto chart — see [Credits](credits.html) for attribution.

EUR Value is our heuristic calculation: we take the cheapest EU offer *as a whole* — the offer with minimal `(in+out)/2` in EUR, input and output taken together from that same offer — and apply the affordability curve above (heuristic, not an econometric model). We deliberately do not use deggo's own Value or per-task cost here: those are priced from deggo's reference (non-EU) rates and missing for many rated models, which would rank European offers by non-European prices and leave rated models without a Value.

The **OpenRouter** card in the detail view is a non-EU reference for comparison only — never used for rankings or costs.

## Sovereignty badges

Each provider card shows six rows — **Jurisdiction · Retention · Training · Hosting · Inference · Routing** — with a short badge plus a hover tooltip that quotes the source sentence from `config/sovereignty.json` (or a per-listing API signal). `? Unknown` means the provider doesn't publish that fact — we never fabricate it.

The **Training** and **Retention** quick filters in the filter panel narrow *offers* by these published policies (like the caching-only filter): a model stays when at least one offer qualifies, prices then come from qualifying offers only, and unknown policy never passes a restrictive filter. *No training only* is on by default — the page never shows a training-on-data offer unless you turn it off (the dropdowns and the Pareto-header toggle buttons stay in sync). Retention offers *Zero retention only* and *≤ 30/60/90 days* (zero-retention counts as within any day limit).

**Jurisdiction** — legal home of the gateway operator. `🇫🇷🇪🇺 France` / `🇳🇱🇪🇺 Netherlands` = EU member (GDPR, EU enforcement), `🇬🇧 United Kingdom` / `🇺🇸 United States` = non-EU. Flag + `🇪🇺` when `inEu: true`.

**Retention** — what happens to prompts/completions after the call. `✓ Zero-day` = provider states payload is processed in-memory only and not retained (e.g. Cortecs, EURouter, GreenPT API). `✗ Retained ≤ 30d` = kept for abuse-monitoring/billing (Mistral `30d` unless ZDR is activated, Mammouth `30d`). Per-model overrides come from the catalog when present (e.g. Requesty `data_retention_days`).

**Training** — whether your prompts are used to train models. `✓ No` = provider states no training on customer data (Cortecs, EURouter, GreenPT, Mistral, etc.). `✗ Possible` = depends on the routed upstream model (OpenRouter `true` — some endpoints train). Again, Requesty exposes `data_used_for_training` per model when present.

**Hosting** — where the *gateway/control plane* runs (not the model). `✓ EU` = EU data centre (e.g. Scaleway FR-PAR / NL-AMS, OVH FR, GCP Belgium). `✓ EU (US)` = EU-located but operated by a US hyperscaler (AWS Stockholm, Azure, GCP) — **CLOUD Act** may apply despite EU location. `Global` = worldwide (Requesty, OpenRouter). `✓ EU-Sovereign` = EU jurisdiction + EU hosting on non-US operator (e.g. Scaleway, OVHcloud). Tooltip cites the exact sentence and source.

**Inference** — where the *model itself* runs. `✓ EU` = EU-only (Cortecs, EURouter, GreenPT on Scaleway FR). `Global` = no commitment — prompt may leave the EU (Mammouth lists Fireworks US / xAI US, Eden AI `api.edenai.run` global, Opper `global` unless EU route selected, **Mistral global `api.mistral.ai` — no commitment, subprocessors include Google Cloud/Azure EU+US**). `✓ EU (US)` = EU region of a US provider (EU Bedrock/Vertex/Azure) — still under US law. `✓ EU-Sovereign` = the strict badge: **jurisdiction EU + hosting EU non-US + inference EU non-US + (European model OR open-weights hosted on non-US EU infra)**. Example: Mistral models on EU fleet qualify; the same model via a US host does not. The model-creator flag (`Mistral AI` = European, `Meta`/`Alibaba`/`DeepSeek` = open-weights) and `usInferenceRe` host signals are documented in `app.js`.

*Concrete example:* **Mistral AI** vs **Mistral AI Regional**. The global endpoint shows `Inference: Global` (tooltip: *“Global endpoint api.mistral.ai makes no region commitment; inference may run outside the EU (sub-processors include Google Cloud and Azure). Only api.eu.mistral.ai pins inference to the EU.”*). `Mistral AI Regional` shows `Inference: ✓ EU-Sovereign` (tooltip: *“Inference pinned to EU via api.eu.mistral.ai (1.1× surcharge); guarantees EU data residency.”*). Same company, same 30-day retention and no-training, but only the `api.eu.mistral.ai` offer is EU-Sovereign. Price reflects it (1.1×).

**Routing** — architecture. `Direct` = first-party fleet (Mistral). `Aggregator` = gateway in front of many upstream model providers (Mammouth, Cortecs, Eden AI, EURouter, GreenPT, Requesty, OpenRouter).

All sovereignty facts are resolved once at generation time (`unify.js: resolveOfferSovereignty()` + `SOVEREIGNTY_META`); the browser only merges the per-offer scalars with the shared `SOVEREIGNTY_META` sentences. Missing blocks stay `? Unknown` and badges never fall back to `EU` by default. Sources are linked in `config/sovereignty.json`; verify the provider's DPA/terms for binding commitments.

## Limits

Prices exclude VAT and are converted with the periodic ECB reference rate shown in the header (timestamp, typically twice daily — may lag live catalogs). Caching estimates depend on your prompts, assumptions (share/reuses), and the provider's TTL — only published positive rates reduce the estimate, unknown never means free, and formulas are documented above. Quality (deggo Quality {{DEGGO_QUALITY_VERSION}}) is a synthesized third-party benchmark and EUR Value is EuroInference's heuristic (Quality × affordabilityEU, `affordability=1/(1+log10(1+blended·8)·0.45)` over the cheapest EU blended `(input+output)/2`); neither is an official rating. Sovereignty badges summarize self-published provider policies and API signals (sources in `config/sovereignty.json`); omitted = unknown, not a certification — verify the provider's DPA and binding terms. The OpenRouter card is a non-EU reference for price comparison only, excluded from all rankings and calculations. Generic model facts are enriched when matched from [models.dev](https://models.dev) (MIT). Always check the provider's own pricing page, limits, privacy, and terms before buying. Data is provided on an 'as is' basis without warranties beyond mandatory statutory limits.
