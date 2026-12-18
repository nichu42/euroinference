# EuroInference

<p align="center">
  <img src="assets/logo_250px.webp" alt="EuroInference logo" width="150">
</p>

<p align="center">
  <strong>Compare LLM models, prices, context windows, and provider availability across European AI infrastructure.</strong>
</p>

<p align="center">
  <a href="https://euroinference.eu">Live dashboard</a>
  &nbsp; | &nbsp;
  <a href="https://github.com/nichu42/euroinference/issues">Issues</a>
  &nbsp; | &nbsp;
  <a href="LICENSE">AGPL-3.0</a>
</p>

<p align="center">
  <a href="https://github.com/nichu42/euroinference/actions/workflows/update_data.yml"><img src="https://github.com/nichu42/euroinference/actions/workflows/update_data.yml/badge.svg" alt="Update model data workflow"></a>
  <a href="https://github.com/nichu42/euroinference/blob/main/LICENSE"><img src="https://img.shields.io/badge/license-AGPL--3.0-blue.svg" alt="AGPL-3.0 license"></a>
  <a href="https://nodejs.org/"><img src="https://img.shields.io/badge/Node.js-18%2B-339933.svg?logo=node.js&logoColor=white" alt="Node.js 18 or newer"></a>
</p>

EuroInference is a static, browser-based comparison dashboard for people evaluating model access through European AI providers. It combines provider catalogs, pricing, context limits, capabilities, and availability into one searchable view without sending dashboard input to an application backend.

> [!WARNING]
> **Prices and model information are informational estimates, not quotations.** Data is normalized from public catalogs and converted via periodic ECB rates; displayed IDs/prices/limits may not match the provider's live catalog verbatim — mismatches can occur due to aliasing, differing field definitions, conversion, or timing — and may exclude VAT/surcharges or lag live catalogs. Heuristics (caching, Quality/Value, sovereignty) are estimates, not certifications. This is a private, best-effort community project: all data is provided “as is”, without warranty of accuracy, completeness or timeliness beyond mandatory statutory limits. Always verify with the provider before deployment. See [Methodology](METHODOLOGY.md) and the footer disclaimer for full details. Not affiliated with any provider.

## Contents

- [Highlights](#highlights)
- [Live dashboard](#live-dashboard)
- [How the comparison works](#how-the-comparison-works)
- [Contributing](#contributing)
- [Privacy and security](#privacy-and-security)
- [Credits and license](#credits-and-license)

## Highlights

- Compare model families across Cortecs, Eden AI, EURouter, GreenPT, Mammouth AI, Mistral AI, Mistral AI Regional, Opper AI, and Requesty AI.
- Group provider-specific IDs into normalized model families and creator names.
- Switch between EUR and USD views using the generated Frankfurter/ECB reference rate.
- Sort by **Quality Score** (from [models.deggo.fyi](https://models.deggo.fyi/docs); the scoring version is read from the feed at build time into `DEGGO_META`, see [Methodology](METHODOLOGY.md); models without a quality match always sort below rated ones, newest first) and **EUR Value Score** (Quality × EU affordability over cheapest EU blended *list price*: `(input + output)/2` from the single cheapest EU offer, same offer — not workload- or cache-adjusted, higher is better; `affordability = 1/(1+log10(1+blended·8)·0.45)`; deliberately our own EU-priced heuristic, not deggo's Value/per-task cost).
- Explore the **Pareto frontier** chart above the table: Quality vs. the same blended board price, with sovereignty criterion buttons (provider/hosting, inference tier, model type) that filter the chart *and* the table; ★ marks frontier models in the table; click any dot for the model details.
- Search and filter by model, creator, provider, minimum context window, release date, deduplication (latest 2 per family), input/output price, caching-capable providers, and training/retention policies (no-training only — on by default; zero retention or ≤30/60/90 days — per offer, unknown never passes).
- Estimate the cost of a representative workload with configurable input and output token counts.
- Model prompt-caching economics in the workload estimate with configurable cached-input share and reuse assumptions (Chat/RAG/Coding Agent presets — Coding Agent 93% is the default); filter for caching-capable providers ([methodology](METHODOLOGY.md)).
- Inspect provider offers, context limits, capabilities, modalities, regions, and additional model metadata (weights, release date via models.dev when matched) plus Quality (deggo), EUR Value (EuroInference heuristic) and card-only independent cross-checks (CursorBench/DeepSWE/Epoch ECI via deggo, reference only) in the detail modal.
- Answer the same data-sovereignty questions on every offer — jurisdiction, retention, training, hosting vs inference, routing — `✓ EU`/`EU (US)`/`EU-Sovereign`/`Global` short badges with `CLOUD Act` nuance, unknown kept visible ([methodology](METHODOLOGY.md)).
- Show one greyed-out non-EU reference offer (OpenRouter) in the detail modal when available, purely for price comparison; it is excluded from all rankings, filters, and estimates.
- Keep the page fast and predictable by shipping a generated `data.js` cache instead of querying provider APIs at page load.
- Show an update warning when a provider refresh failed instead of silently presenting stale records as current.
- Enrich generic model facts (lab, modalities, reasoning, tool call, weights, release date, limits, description) via the [models.dev](https://models.dev) `MIT` catalog when matched.

## Live dashboard

Open the hosted version at **[euroinference.eu](https://euroinference.eu)**.

The dashboard is a static site. Search terms, filters, currency selection, workload assumptions, sorting, and the light/dark theme are handled in your browser. The selected theme is the only preference persisted by the page, under the `euroinference-theme` local storage key.

## How the comparison works

The repository contains two separate parts:

1. `index.html`, `styles.css`, `unify.js` (shared unification engine), `app.js`, and the generated `data.js` render the browser dashboard.
2. `scripts/update_data.js` fetches provider catalogs and pricing, validates response shapes, normalizes model records, and — via the shared `unify.js` engine — groups, prunes and annotates everything into a pre-unified `UNIFIED_MODELS` list, so the browser only filters, converts and renders.

The updater currently collects:

| Source | Purpose |
| --- | --- |
| [models.dev](https://models.dev) | Provider-agnostic model facts (unified name, lab, modalities, reasoning, tool call, weights, description) — `MIT`, baked into `UNIFIED_MODELS[].modelsDev` |
| [models.deggo.fyi](https://models.deggo.fyi/docs) | Readable benchmarks — Quality Score (synthesized, build-time version in `DEGGO_META`) — used with permission, baked into `UNIFIED_MODELS[].deggo` + `DEGGO_META`, plus card-only cross-checks (CursorBench/DeepSWE/Epoch ECI) in the detail modal; **EUR Value** is our own `Quality × affordabilityEU` over the cheapest EU offer `(in+out)/2` (only synthesized Quality, not raw benchmark tables; deliberately not deggo's Value/per-task cost) |
| Frankfurter | EUR/USD reference exchange rate |
| Mammouth AI | Public model catalog and token pricing |
| Cortecs | OpenAI-compatible model catalog and pricing |
| Eden AI | Model catalog, capabilities, regions, and pricing |
| Opper AI | Model catalog, capabilities, regions, and pricing |
| EURouter | Model catalog, tags, provider offers, and pricing |
| GreenPT | Model catalog and EUR pricing via public `/v1/pricing` |
| Requesty AI | Model catalog, capabilities, retention, and pricing |
| Mistral AI | Authenticated model catalog plus public USD/EUR pricing pages |
| OpenRouter | Non-EU reference offers for the detail modal comparison only (excluded from rankings) |

Provider data is intentionally normalized for comparison. Model names, creator labels, token prices, currencies, context sizes, and capabilities do not necessarily use identical source fields or definitions. Missing or unknown values should be treated as unknown, not as a guarantee that a provider does not support a feature. The generated `data.js` cache is refreshed twice daily.

## Contributing

Bug reports, documentation improvements, configuration fixes, and focused code changes are welcome. Please read [`CONTRIBUTING.md`](CONTRIBUTING.md) and [`CODE_OF_CONDUCT.md`](CODE_OF_CONDUCT.md) first.

Contributor setup, commands, checks, and CI behavior live in [`AGENTS.md`](AGENTS.md); the config schema is documented in [`config/README.md`](config/README.md).

- [Report a bug](https://github.com/nichu42/euroinference/issues/new?template=bug_report.md)
- [Request a feature](https://github.com/nichu42/euroinference/issues/new?template=feature_request.md)
- [Open a pull request](https://github.com/nichu42/euroinference/compare)

Please do not use public issues for security vulnerabilities. See [`SECURITY.md`](SECURITY.md).

## Privacy and security

The dashboard has no account system, analytics, advertising, telemetry, or application backend. The page reads the generated cache and keeps comparison inputs in the browser. Loading the hosted site still creates ordinary connection logs at the static host or CDN, and external provider links are governed by their own operators.

- [`PRIVACY.md`](PRIVACY.md) contains the legal notice and privacy policy; the same policy is available in the hosted [`privacy.html`](privacy.html) page.
- [`SECURITY.md`](SECURITY.md) explains coordinated vulnerability reporting.

`privacy.html` is generated from `PRIVACY.md` (build commands: [`AGENTS.md`](AGENTS.md)).

The [Cost & Caching Methodology](METHODOLOGY.md) documents every price and cache calculation, the per-provider data mapping, fallback rules for missing cache rates, and the calibration of the default caching assumptions. The hosted page is [`methodology.html`](methodology.html), generated from `METHODOLOGY.md`.

## Credits and license

See [`CREDITS.md`](CREDITS.md) for provider, exchange-rate, font, and project-artwork attributions.

EuroInference is free and open-source software licensed under the [GNU Affero General Public License v3.0](LICENSE). Provider names, logos, model names, prices, and other third-party marks remain the property of their respective owners.
