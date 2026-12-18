const fs = require('fs');
const path = require('path');
const envPath = path.join(__dirname, '../.env');
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (match && !process.env[match[1]]) process.env[match[1]] = match[2].replace(/^['"]|['"]$/g, '');
  }
}
const configDir = path.join(__dirname, '../config');
const mistralModelMap = JSON.parse(fs.readFileSync(path.join(configDir, 'mistral_pricing.json'), 'utf8'));
const modelRegistry = JSON.parse(fs.readFileSync(path.join(configDir, 'models.json'), 'utf8'));
const creatorsMap = JSON.parse(fs.readFileSync(path.join(configDir, 'creators.json'), 'utf8'));
const providersMap = JSON.parse(fs.readFileSync(path.join(configDir, 'providers.json'), 'utf8'));
const benchmarkMap = JSON.parse(fs.readFileSync(path.join(configDir, 'benchmark.json'), 'utf8'));
const sovereigntyMap = JSON.parse(fs.readFileSync(path.join(configDir, 'sovereignty.json'), 'utf8'));
const EuroUnify = require('../unify');

// Human-friendly registry: config/models.json holds models with per-model aliases;
// config/creators.json and config/providers.json hold global maps.
// Keys starting with '_' are inline docs and ignored.
function _stripDocKeys(obj) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return null;
  const out = {};
  let has = false;
  for (const [k, v] of Object.entries(obj)) {
    if (k.startsWith('_')) continue;
    out[k] = v;
    has = true;
  }
  return has ? out : null;
}
const _creatorMap = _stripDocKeys(creatorsMap) || {};

// Helpers for EUR Value pipeline calc (quality × affordabilityEU, no browser calc)
// Treat 0 / non-positive as “no pricing” (like app.js positiveRate) — avoids free-tier 0 skewing cheapest blended to 0
function getOfferInputCostEUR(providerId, offer, rate) {
  if (!offer) return null;
  if (providerId === 'cortecs') {
    const v = offer.pricing?.input_token;
    return Number.isFinite(v) && v > 0 ? v : null;
  }
  if (providerId === 'mammouth') {
    const v = offer.model_info?.input_cost_per_token;
    return Number.isFinite(v) && v > 0 ? (v * 1000000) / rate : null;
  }
  if (providerId === 'mistral' || providerId === 'mistral-regional') {
    if (!offer.pricing) return null;
    if (Number.isFinite(offer.pricing.input_token_eur) && offer.pricing.input_token_eur > 0) return offer.pricing.input_token_eur;
    const usd = offer.pricing.input_token;
    return Number.isFinite(usd) && usd > 0 ? usd / rate : null;
  }
  if (providerId === 'edenai') {
    const v = offer.pricing?.input_cost_per_token;
    return Number.isFinite(v) && v > 0 ? (v * 1000000) / rate : null;
  }
  if (providerId === 'opper') {
    const v = Array.isArray(offer.pricing?.input) ? offer.pricing.input[0] : null;
    return Number.isFinite(v) && v > 0 ? v / rate : null;
  }
  if (providerId === 'eurouter') {
    if (!offer.pricing || offer.pricing.prompt === undefined) return null;
    const cur = offer.pricing.currency || 'EUR';
    const val = parseFloat(offer.pricing.prompt) * 1000000;
    if (!Number.isFinite(val) || val <= 0) return null;
    return cur === 'EUR' ? val : val / rate;
  }
  if (providerId === 'greenpt') {
    const v = offer.pricing?.promptToken;
    return Number.isFinite(v) && v > 0 ? v : null;
  }
  if (providerId === 'requesty') {
    const v = offer.input_price;
    return Number.isFinite(v) && v > 0 ? (v * 1000000) / rate : null;
  }
  if (providerId === 'openrouter') {
    const v = offer.pricing?.prompt;
    return Number.isFinite(v) && v > 0 ? (v * 1000000) / rate : null;
  }
  return null;
}
function getOfferOutputCostEUR(providerId, offer, rate) {
  if (!offer) return null;
  if (providerId === 'cortecs') {
    const v = offer.pricing?.output_token;
    return Number.isFinite(v) && v > 0 ? v : null;
  }
  if (providerId === 'mammouth') {
    const v = offer.model_info?.output_cost_per_token;
    return Number.isFinite(v) && v > 0 ? (v * 1000000) / rate : null;
  }
  if (providerId === 'mistral' || providerId === 'mistral-regional') {
    if (!offer.pricing) return null;
    if (Number.isFinite(offer.pricing.output_token_eur) && offer.pricing.output_token_eur > 0) return offer.pricing.output_token_eur;
    const usd = offer.pricing.output_token;
    return Number.isFinite(usd) && usd > 0 ? usd / rate : null;
  }
  if (providerId === 'edenai') {
    const v = offer.pricing?.output_cost_per_token;
    return Number.isFinite(v) && v > 0 ? (v * 1000000) / rate : null;
  }
  if (providerId === 'opper') {
    const v = Array.isArray(offer.pricing?.output) ? offer.pricing.output[0] : null;
    return Number.isFinite(v) && v > 0 ? v / rate : null;
  }
  if (providerId === 'eurouter') {
    if (!offer.pricing || offer.pricing.completion === undefined) return null;
    const cur = offer.pricing.currency || 'EUR';
    const val = parseFloat(offer.pricing.completion) * 1000000;
    if (!Number.isFinite(val) || val <= 0) return null;
    return cur === 'EUR' ? val : val / rate;
  }
  if (providerId === 'greenpt') {
    const v = offer.pricing?.completionToken;
    return Number.isFinite(v) && v > 0 ? v : null;
  }
  if (providerId === 'requesty') {
    const v = offer.output_price;
    return Number.isFinite(v) && v > 0 ? (v * 1000000) / rate : null;
  }
  if (providerId === 'openrouter') {
    const v = offer.pricing?.completion;
    return Number.isFinite(v) && v > 0 ? (v * 1000000) / rate : null;
  }
  return null;
}
function getOfferCacheRatesEUR(providerId, offer, rate) {
  let read = null, write = null;
  if (providerId === 'cortecs') {
    if (Number.isFinite(offer.pricing?.cache_read_cost)) read = offer.pricing.cache_read_cost;
    if (Number.isFinite(offer.pricing?.cache_write_cost)) write = offer.pricing.cache_write_cost;
  } else if (providerId === 'mistral' || providerId === 'mistral-regional') {
    if (Number.isFinite(offer.pricing?.cached_input_token_eur)) read = offer.pricing.cached_input_token_eur;
  } else if (providerId === 'edenai') {
    if (Number.isFinite(offer.pricing?.cache_read_input_token_cost)) read = offer.pricing.cache_read_input_token_cost * 1000000 / rate;
    else if (Number.isFinite(offer.pricing?.input_cost_per_token_cache_hit)) read = offer.pricing.input_cost_per_token_cache_hit * 1000000 / rate;
    if (Number.isFinite(offer.pricing?.cache_creation_input_token_cost)) write = offer.pricing.cache_creation_input_token_cost * 1000000 / rate;
  } else if (providerId === 'opper') {
    if (Array.isArray(offer.pricing?.cached_input) && Number.isFinite(offer.pricing.cached_input[0])) read = offer.pricing.cached_input[0] / rate;
    if (Array.isArray(offer.pricing?.cache_creation) && Number.isFinite(offer.pricing.cache_creation[0])) write = offer.pricing.cache_creation[0] / rate;
  } else if (providerId === 'eurouter') {
    const rr = parseFloat(offer.pricing?.input_cache_read);
    const rw = parseFloat(offer.pricing?.input_cache_write);
    const cur = offer.pricing?.currency || 'EUR';
    if (Number.isFinite(rr) && rr > 0) {
      const v = rr * 1000000;
      read = cur === 'EUR' ? v : v / rate;
    }
    if (Number.isFinite(rw) && rw > 0) {
      const v = rw * 1000000;
      write = cur === 'EUR' ? v : v / rate;
    }
  } else if (providerId === 'greenpt') {
    if (Number.isFinite(offer.pricing?.cachedPromptToken)) read = offer.pricing.cachedPromptToken;
  } else if (providerId === 'requesty') {
    if (Number.isFinite(offer.cached_price)) read = offer.cached_price * 1000000 / rate;
    if (Number.isFinite(offer.caching_price)) write = offer.caching_price * 1000000 / rate;
  } else if (providerId === 'openrouter') {
    if (Number.isFinite(offer.pricing?.input_cache_read)) read = offer.pricing.input_cache_read * 1000000 / rate;
  }
  return { read, write };
}
function getOfferEffectiveInputCostEUR(providerId, offer, rate) {
  const base = getOfferInputCostEUR(providerId, offer, rate);
  if (base === null) return null;
  const share = 0.93, reuse = 16; // Coding Agent default: 93% cached, R=16 (write share ~= s/R ~= 5.8%)
  const { read, write } = getOfferCacheRatesEUR(providerId, offer, rate);
  const readRate = (Number.isFinite(read) && read < base) ? read : base;
  const writeRate = Number.isFinite(write) ? write : base;
  const amort = (writeRate + (reuse - 1) * readRate) / reuse;
  return base * (1 - share) + share * amort;
}

const RETRY_LIMIT = 3;
const RETRY_DELAY_MS = 1000;

async function fetchWithRetry(url, options = {}, label = url) {
  let lastError;
  for (let attempt = 1; attempt <= RETRY_LIMIT; attempt++) {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 30000);
      const response = await fetch(url, { ...options, signal: controller.signal });
      clearTimeout(timeout);
      if (response.ok) return response;
      lastError = new Error(`${label} returned HTTP ${response.status}`);
    } catch (err) {
      lastError = err.name === 'AbortError' ? new Error(`${label} timed out`) : err;
    }
    if (attempt < RETRY_LIMIT) await new Promise(resolve => setTimeout(resolve, RETRY_DELAY_MS * attempt));
  }
  throw lastError;
}

function requireArray(value, provider, field = 'data') {
  if (!Array.isArray(value)) throw new Error(`${provider} response field ${field} is not an array`);
  return value;
}

function validateModelRecords(models, provider) {
  requireArray(models, provider);
  if (models.some(model => !model || typeof model !== 'object' || typeof model.id !== 'string' || !model.id.trim())) {
    throw new Error(`${provider} response contains a model without a valid id`);
  }
  return models;
}

function validateGeneratedModels(models, provider) {
  validateModelRecords(models, provider);
  if (models.some(model => !model.pricing || !Number.isFinite(model.pricing.input_token) || !Number.isFinite(model.pricing.output_token))) {
    throw new Error(`${provider} generated data contains a model without valid token pricing`);
  }
  return models;
}

function normalizeGeneratedModel(provider, model) {
  const id = resolveRegistryModelId(provider, model.id);
  const rawOwner = model.owned_by || model.ownedBy || model.author || model.provider_display_name;
  const ownerKey = String(rawOwner || '').toLowerCase().trim();
  const creator = provider === 'mistral'
    ? (/@regional$/i.test(model.id) ? 'Mistral AI Regional' : 'Mistral AI')
    : (_creatorMap[ownerKey] || rawOwner || 'Other');
  return {
    ...model,
    canonical_id: id,
    creator,
    display_name: modelRegistry.models[id]?.display_name || model.name || id
  };
}

function resolveRegistryModelId(provider, rawId) {
  const id = applyStrictAlias(rawId);
  for (const [canonicalId, entry] of Object.entries(modelRegistry.models || {})) {
    if (entry.aliases && (entry.aliases.includes(rawId) || entry.aliases.includes(id) || entry.aliases.includes(rawId.toLowerCase()) || entry.aliases.includes(id.toLowerCase()))) return canonicalId;
    const slugs = entry.providers?.[provider]?.slugs || [];
    if (slugs.includes(rawId) || slugs.includes(id)) return canonicalId;
  }
  return id;
}

function normalizeModelId(id) {
  let clean = String(id || '').toLowerCase();
  clean = clean.replace(/@[a-z0-9_-]+$/i, '').split('/').pop().split(':')[0];
  // Amazon Bedrock keeps the family as a vendor prefix: deepseek.v3.2 -> deepseek-v3.2 (not v3.2)
  clean = clean.replace(/^deepseek\./i, 'deepseek-');
  // Strip vendor dot prefixes (Amazon Bedrock <vendor>.<model> convention)
  clean = clean.replace(/^(anthropic|openai|google|meta|cohere|mistral|amazon|ibm|alibaba|zhipu|moonshot|moonshotai|microsoft|snowflake|deepseek|ai21|writer|qwen|zai|nvidia|minimax|xai)\./i, '');
  // Strip leading Zai/Zhipu vendor hyphen/underscore prefixes (e.g. zai-glm-4.7 -> glm-4.7)
  clean = clean.replace(/^(zai|zhipu)[-_]/i, '');
  // Strip host hyphen prefixes (mirror of the runtime normalizer)
  clean = clean.replace(/^(databricks|vertex|bedrock|azure|deepinfra|novita|together|cloudflare|anyscale|replicate|amazon|aws|nvidia)-/i, '');
  clean = clean.replace(/-(eu|us|global)$/i, '');
  clean = clean.replace(/-\d{4}-\d{2}-\d{2}$/, '').replace(/-\d{8}$/, '');
  clean = clean.replace(/-v\d+$/, '');
  // Normalize Llama family boundary (llama3.1-70b-instruct -> llama-3.1-70b-instruct) before version normalization
  clean = clean.replace(/^llama(\d)/, 'llama-$1');
  // Normalize underscore version separators (nemotron-3_5-lightning -> nemotron-3.5-lightning, llama-3_1-* -> llama-3.1-*)
  clean = clean.replace(/(\d+)_(\d+)/g, '$1.$2');
  return clean;
}

function applyStrictAlias(id) {
  const rawLower = String(id || '').toLowerCase();
  let clean = normalizeModelId(id);
  for (const [canonicalId, entry] of Object.entries(modelRegistry.models || {})) {
    if (!entry.aliases) continue;
    // check both raw and normalized forms (aliases are stored lowercased)
    if (entry.aliases.includes(rawLower) || entry.aliases.includes(clean)) return canonicalId;
  }
  return clean;
}

async function run() {
  console.log('Fetching live exchange rates and model data...');
  
  let mammouthData = null;
  let cortecsData = null;
  let exchangeRateData = null;
  let edenaiData = null;
  let opperData = null;
  let eurouterData = null;
  let requestyData = null;
  let greenptData = null;
  let mistralData = null;
  let mistralApiModels = null;
  let openrouterData = null;
  const updateStatus = {};
  
  // 1. Fetch exchange rate
  try {
    const res = await fetchWithRetry('https://api.frankfurter.dev/v2/rates?base=EUR&quotes=USD', {}, 'Frankfurter');
    exchangeRateData = await res.json();
    requireArray(exchangeRateData, 'Frankfurter');
    updateStatus.exchangeRate = true;
    console.log('Fetched Frankfurter rates:', exchangeRateData);
  } catch (err) {
    updateStatus.exchangeRate = false;
    console.error('Failed to fetch exchange rates:', err.message);
  }
  
  // 2. Fetch Mammouth models
  try {
    const res = await fetchWithRetry('https://api.mammouth.ai/public/models', {}, 'Mammouth AI');
    const json = await res.json();
    mammouthData = validateModelRecords(json.data, 'Mammouth AI');
    updateStatus.mammouth = Array.isArray(mammouthData);
    console.log(`Fetched ${mammouthData.length} Mammouth AI models.`);
  } catch (err) {
    updateStatus.mammouth = false;
    console.error('Failed to fetch Mammouth models:', err.message);
  }
  
  // 3. Fetch Cortecs models
  try {
    const res = await fetchWithRetry('https://api.cortecs.ai/v1/models', {}, 'Cortecs');
    const json = await res.json();
    cortecsData = validateModelRecords(json.data, 'Cortecs');
    updateStatus.cortecs = Array.isArray(cortecsData);
    console.log(`Fetched ${cortecsData.length} Cortecs models.`);
  } catch (err) {
    updateStatus.cortecs = false;
    console.error('Failed to fetch Cortecs models:', err.message);
  }

  // 4. Fetch Eden AI models
  try {
    const res = await fetchWithRetry('https://api.edenai.run/v3/models', {}, 'Eden AI');
    if (res.ok) {
      const json = await res.json();
    edenaiData = validateModelRecords(json.data, 'Eden AI');
      updateStatus.edenai = Array.isArray(edenaiData);
      console.log(`Fetched ${edenaiData.length} Eden AI models.`);
    } else {
      console.warn('Eden AI response not ok:', res.status);
    }
  } catch (err) {
    console.error('Failed to fetch Eden AI models:', err.message);
  }

  // 5. Fetch Opper AI models
  try {
    const res = await fetchWithRetry('https://api.opper.ai/v3/models', {}, 'Opper AI');
    if (res.ok) {
      const json = await res.json();
    opperData = validateModelRecords(json.models, 'Opper AI');
      updateStatus.opper = Array.isArray(opperData);
      console.log(`Fetched ${opperData.length} Opper AI models.`);
    } else {
      console.warn('Opper AI response not ok:', res.status);
    }
  } catch (err) {
    console.error('Failed to fetch Opper AI models:', err.message);
  }

  // 6. Fetch EURouter models
  try {
    const res = await fetchWithRetry('https://api.eurouter.ai/api/v1/models', {}, 'EURouter');
    if (res.ok) {
      const json = await res.json();
    eurouterData = validateModelRecords(json.data, 'EURouter');
      updateStatus.eurouter = Array.isArray(eurouterData);
      console.log(`Fetched ${eurouterData.length} EURouter models.`);
    } else {
      console.warn('EURouter response not ok:', res.status);
    }
  } catch (err) {
    console.error('Failed to fetch EURouter models:', err.message);
  }

  // 7. Fetch Requesty AI models
  try {
    const res = await fetchWithRetry('https://router.requesty.ai/v1/models', {}, 'Requesty AI');
    if (res.ok) {
      const json = await res.json();
    requestyData = validateModelRecords(json.data, 'Requesty AI');
      updateStatus.requesty = Array.isArray(requestyData);
      console.log(`Fetched ${requestyData.length} Requesty AI models.`);
    } else {
      console.warn('Requesty AI response not ok:', res.status);
    }
  } catch (err) {
    console.error('Failed to fetch Requesty AI models:', err.message);
  }

  // 8. Fetch GreenPT models (EUR pricing, no auth required via /v1/pricing)
  try {
    const res = await fetchWithRetry('https://api.greenpt.ai/v1/pricing', {}, 'GreenPT');
    const json = await res.json();
    const raw = requireArray(json.data, 'GreenPT');
    greenptData = buildGreenPTCatalog(raw);
    updateStatus.greenpt = Array.isArray(greenptData);
    console.log(`Fetched ${greenptData.length} GreenPT LLM offers (from ${raw.length} pricing records).`);
  } catch (err) {
    updateStatus.greenpt = false;
    console.error('Failed to fetch GreenPT models:', err.message);
  }

  // 9. Fetch Mistral's API catalog first, then join it to public pricing.
  try {
    if (!process.env.MISTRAL_API_KEY) throw new Error('MISTRAL_API_KEY is not configured');
    const modelsRes = await fetchWithRetry('https://api.mistral.ai/v1/models', {
      headers: { Authorization: `Bearer ${process.env.MISTRAL_API_KEY}` }
    }, 'Mistral models');
    const modelsJson = await modelsRes.json();
    mistralApiModels = validateModelRecords(modelsJson.data, 'Mistral AI API');
    console.log(`Fetched ${mistralApiModels.length} Mistral API models.`);
    const pricingRes = await fetchWithRetry('https://docs.mistral.ai/inference/pricing', {}, 'Mistral USD pricing');
    const pricingHtml = await pricingRes.text();
    const pricingEurRes = await fetchWithRetry('https://docs.mistral.ai/inference/pricing?currency=EUR', {}, 'Mistral EUR pricing');
    const pricingEurHtml = await pricingEurRes.text();
    mistralData = validateGeneratedModels(parseMistralCatalog(pricingHtml, pricingEurHtml, mistralModelMap, mistralApiModels), 'Mistral AI');
    const pricedIds = new Set(mistralData.map(model => model.id.replace(/@regional$/, '')));
    const apiOnly = mistralApiModels.filter(model => !pricedIds.has(model.id));
    console.log(`Mistral API catalog: ${mistralApiModels.length} models, ${mistralData.length / 2} priced model families, ${apiOnly.length} API-only/unpriced models.`);
    console.log('Mistral API IDs:', mistralApiModels.map(model => model.id).join(', '));
    updateStatus.mistral = true;
    console.log(`Fetched ${mistralData.length} Mistral AI models.`);
  } catch (err) {
    console.warn('Failed to fetch Mistral AI models:', err.message);
  }

  // 10. Fetch OpenRouter models — non-EU reference for the detail modal only.
  // These records never enter the unified model list or any ranking/estimate.
  try {
    const endpoint = benchmarkMap.providers?.openrouter?.endpoint || 'https://openrouter.ai/api/v1/models';
    const res = await fetchWithRetry(endpoint, {}, 'OpenRouter');
    const json = await res.json();
    openrouterData = buildOpenRouterCatalog(validateModelRecords(json.data, 'OpenRouter'));
    updateStatus.openrouter = Array.isArray(openrouterData);
    console.log(`Fetched ${openrouterData.length} OpenRouter reference offers (from ${json.data.length} listed models).`);
  } catch (err) {
    updateStatus.openrouter = false;
    console.error('Failed to fetch OpenRouter models:', err.message);
  }

  // 11. Fetch models.dev provider-agnostic catalog for enrichment (unified name, lab, modalities, reasoning, tool_call, weights, release_date, context, output, description)
  // Note: repo reports models.json as legacy — canonical is now https://models.dev/models.json (provider-agnostic) via catalog generation.
  let modelsDevCatalog = null;
  try {
    const res = await fetchWithRetry('https://models.dev/models.json', {}, 'models.dev');
    modelsDevCatalog = await res.json();
    const count = modelsDevCatalog && typeof modelsDevCatalog === 'object' ? Object.keys(modelsDevCatalog).length : 0;
    updateStatus.modelsDev = true;
    console.log(`Fetched models.dev catalog: ${count} agnostic models (unified name/lab/modalities/reasoning/tool_call/weights/release/context/output/description).`);
  } catch (err) {
    updateStatus.modelsDev = false;
    console.warn('Failed to fetch models.dev catalog (non-fatal, fallback to inferred capabilities):', err.message);
    modelsDevCatalog = null;
  }

  // 12. Fetch readable benchmarks catalog (models.deggo.fyi) for Quality enrichment (EUR Value is EuroInference's heuristic, not deggo)
  // Build-time single call: API is rate-limited (30/60s per IP, 120 global). No per-user fetch.
  // Author allowed use; doc: HTML is graph view, do not scrape /, prefer /api/recommend for ranking.
  // We fetch /api/models full catalog once for coverage across all families.
  let deggoCatalog = null;
  let deggoMeta = null;
  try {
    const res = await fetchWithRetry('https://models.deggo.fyi/api/models', {}, 'deggo');
    const json = await res.json();
    deggoMeta = {
      updatedAt: json.updatedAt || new Date().toISOString(),
      source: 'https://models.deggo.fyi/docs',
      qualityVersion: (json.scoring && json.scoring.qualityVersion) || null,
      valueVersion: (json.scoring && json.scoring.valueVersion) || null
    };
    const rawModels = Array.isArray(json.models) ? json.models : (Array.isArray(json) ? json : []);
    let recommendModels = [];
    try {
      const recommendRes = await fetchWithRetry('https://models.deggo.fyi/api/recommend', {}, 'deggo-recommend');
      const recommendJson = await recommendRes.json();
      recommendModels = Array.isArray(recommendJson)
        ? recommendJson
        : (Array.isArray(recommendJson.models) ? recommendJson.models : []);
    } catch (recommendErr) {
      console.warn('Failed to fetch deggo recommendation variants (non-fatal, using /api/models only):', recommendErr.message);
    }
    deggoCatalog = buildDeggoCatalog(rawModels, recommendModels);
    updateStatus.deggo = Array.isArray(deggoCatalog);
    console.log(`Fetched deggo catalog: ${deggoCatalog.length} models (Quality — Value is EU-blended).`);
  } catch (err) {
    updateStatus.deggo = false;
    console.warn('Failed to fetch deggo catalog (non-fatal, table shows ? Unknown):', err.message);
    deggoCatalog = null;
    deggoMeta = null;
  }

  // Resolve data path
  const dataFilePath = path.join(__dirname, '../data.js');
  // Trim each provider's data down to only the fields app.js actually reads.
  // This is the only place to update this allowlist when app.js's data access changes.
  if (mammouthData) mammouthData = mammouthData.map(m => pickFields('mammouth', m));
  if (cortecsData) cortecsData = cortecsData.map(m => pickFields('cortecs', m));
  if (edenaiData) edenaiData = edenaiData.map(m => pickFields('edenai', m));
  if (opperData) opperData = opperData.map(m => pickFields('opper', m));
  if (eurouterData) eurouterData = eurouterData.map(m => pickFields('eurouter', m));
  if (requestyData) requestyData = requestyData.map(m => pickFields('requesty', m));
  if (greenptData) greenptData = greenptData.map(m => pickFields('greenpt', m));
  if (mistralData) mistralData = mistralData.map(m => pickFields('mistral', m));
  if (openrouterData) openrouterData = openrouterData.map(m => pickFields('openrouter', m));

  const normalizeProviderData = (provider, data) => data ? data.map(model => normalizeGeneratedModel(provider, model)) : [];
  mammouthData = normalizeProviderData('mammouth', mammouthData);
  cortecsData = normalizeProviderData('cortecs', cortecsData);
  mistralData = normalizeProviderData('mistral', mistralData);
  edenaiData = normalizeProviderData('edenai', edenaiData);
  opperData = normalizeProviderData('opper', opperData);
  eurouterData = normalizeProviderData('eurouter', eurouterData);
  requestyData = normalizeProviderData('requesty', requestyData);
  greenptData = normalizeProviderData('greenpt', greenptData);
  openrouterData = normalizeProviderData('openrouter', openrouterData);

  // Unify everything at generation time: grouping, alias resolution, EU-region
  // pruning, capability consensus and sovereignty resolution all happen here so
  // the browser only renders. unify.js is the single shared implementation.
  const deggoByCleanForLog = deggoCatalog ? new Map(deggoCatalog.map(e => [e.clean, e])) : null;
  const { models: unified, sovereigntyMeta, deggoMeta: deggoMetaUnified } = EuroUnify.buildUnifiedModels({
    providers: {
      mammouth: mammouthData || [],
      cortecs: cortecsData || [],
      mistral: mistralData || [],
      edenai: edenaiData || [],
      opper: opperData || [],
      eurouter: eurouterData || [],
      requesty: requestyData || [],
      greenpt: greenptData || [],
      openrouter: openrouterData || []
    },
    sovereignty: sovereigntyMap,
    modelsDev: modelsDevCatalog,
    deggo: deggoCatalog
  });
  // Merge the two deggo metas: updater provenance (updatedAt + scoring versions
  // from the live feed) wins, unified count/formula survive as fallback.
  if (!deggoMeta && deggoMetaUnified) deggoMeta = deggoMetaUnified;
  else if (deggoMeta && deggoMetaUnified) deggoMeta = { ...deggoMetaUnified, ...deggoMeta };

  // EUR Value pipeline calc — Quality × affordabilityEU over cheapest EU offer's (in+out)/2 (same offer, no browser calc)
  {
    const euRate = (() => {
      if (!exchangeRateData) return 1.1652;
      if (Array.isArray(exchangeRateData) && exchangeRateData[0]?.rate) return exchangeRateData[0].rate;
      if (exchangeRateData.rate) return exchangeRateData.rate;
      if (exchangeRateData.rates?.USD) return exchangeRateData.rates.USD;
      return 1.1652;
    })();
    for (const m of unified) {
      if (!m.deggo || !Number.isFinite(m.deggo.qualityValue)) continue;
      let bestBlendedEUR = null;
      for (const [pid, offer] of Object.entries(m.offers)) {
        const inEUR = getOfferInputCostEUR(pid, offer, euRate);
        const outEUR = getOfferOutputCostEUR(pid, offer, euRate);
        if (!Number.isFinite(inEUR) || !Number.isFinite(outEUR)) continue;
        const blended = (inEUR + outEUR) / 2;
        if (bestBlendedEUR === null || blended < bestBlendedEUR) bestBlendedEUR = blended;
      }
      if (bestBlendedEUR === null || bestBlendedEUR <= 0) continue;
      const blendedUSD = bestBlendedEUR * euRate;
      const affEUR = 1 / (1 + Math.log10(1 + bestBlendedEUR * 8) * 0.45);
      const euValue = m.deggo.qualityValue * affEUR;
      m.deggo.euValueEUR = euValue;
      m.deggo.euValueUSD = euValue;
      m.deggo.blendedEUR = bestBlendedEUR;
      m.deggo.blendedUSD = blendedUSD;
    }
  }

  // Bake lowest browser work — cheapest input/output/effective/workload + provider order for default view (50k in @93% cached/R=16 / 500 out — Coding Agent preset)
  {
    const euRate = (() => {
      if (!exchangeRateData) return 1.1652;
      if (Array.isArray(exchangeRateData) && exchangeRateData[0]?.rate) return exchangeRateData[0].rate;
      if (exchangeRateData.rate) return exchangeRateData.rate;
      if (exchangeRateData.rates?.USD) return exchangeRateData.rates.USD;
      return 1.1652;
    })();
    const inTokens = 50000, outTokens = 500;
    for (const m of unified) {
      let bestInEUR = null, bestOutEUR = null, bestEffInEUR = null, bestWorkloadEUR = null, bestWorkloadUSD = null;
      const workloads = [];
      for (const [pid, offer] of Object.entries(m.offers)) {
        const inEUR = getOfferInputCostEUR(pid, offer, euRate);
        const outEUR = getOfferOutputCostEUR(pid, offer, euRate);
        const effInEUR = getOfferEffectiveInputCostEUR(pid, offer, euRate);
        if (Number.isFinite(inEUR) && (bestInEUR === null || inEUR < bestInEUR)) bestInEUR = inEUR;
        if (Number.isFinite(outEUR) && (bestOutEUR === null || outEUR < bestOutEUR)) bestOutEUR = outEUR;
        if (Number.isFinite(effInEUR) && (bestEffInEUR === null || effInEUR < bestEffInEUR)) bestEffInEUR = effInEUR;
        if (Number.isFinite(effInEUR) && Number.isFinite(outEUR)) {
          const wlEUR = (effInEUR * inTokens + outEUR * outTokens) / 1000000;
          const wlUSD = wlEUR * euRate;
          workloads.push({ pid, wlEUR, wlUSD });
          if (bestWorkloadEUR === null || wlEUR < bestWorkloadEUR) {
            bestWorkloadEUR = wlEUR;
            bestWorkloadUSD = wlUSD;
          }
        }
      }
      workloads.sort((a, b) => a.wlEUR - b.wlEUR);
      m.baked = {
        lowestInputEUR: bestInEUR,
        lowestInputUSD: bestInEUR!==null ? bestInEUR*euRate : null,
        lowestOutputEUR: bestOutEUR,
        lowestOutputUSD: bestOutEUR!==null ? bestOutEUR*euRate : null,
        lowestEffInEUR: bestEffInEUR,
        lowestEffInUSD: bestEffInEUR!==null ? bestEffInEUR*euRate : null,
        workloadEUR: bestWorkloadEUR,
        workloadUSD: bestWorkloadUSD,
        providerOrder: workloads.map(x=>x.pid),
        providerWorkloads: workloads.map(x => ({ pid: x.pid, wlEUR: x.wlEUR, wlUSD: x.wlUSD }))
      };
    }
  }

  // Sanity check: every unified model must expose at least one priced offer.
  const emptyModels = unified.filter(m => Object.keys(m.offers).length === 0);
  if (emptyModels.length > 0) throw new Error(`Unified data contains ${emptyModels.length} models without offers`);

  // Drop the rawModel back-reference inside normalizedOffers: it would
  // serialize every listing twice. The raw offers themselves stay (cost
  // getters read their pricing fields).
  let droppedRefs = 0;
  for (const m of unified) {
    for (const norm of Object.values(m.normalizedOffers)) {
      if ('rawModel' in norm) { delete norm.rawModel; droppedRefs++; }
    }
    if (m.benchmarkSovereignty === null) delete m.benchmarkSovereignty;
  }

  // Serialize only the fields the browser still reads from raw offers:
  // pricing/cache-rate inputs for the currency-aware getters, explicit
  // caching flags for the tri-state filter, and OpenRouter capability inputs
  // for the reference card's live normalization. Everything else (descriptions,
  // capability derivations, limits, region metadata) is already baked into the
  // unified model or its normalizedOffers.
  const OFFER_KEEP = {
    cortecs: ['pricing', 'supported_features', 'tags', 'input_modalities', 'output_modalities'],
    mammouth: ['model_info'],
    mistral: ['pricing', 'context_size'],
    edenai: ['pricing', 'capabilities'],
    opper: ['pricing', 'region'],
    eurouter: ['pricing', 'tags'],
    greenpt: ['pricing', 'provider', 'type', 'contextWindowTokens', 'maxOutputTokens'],
    requesty: ['input_price', 'output_price', 'cached_price', 'caching_price', 'supports_caching',
      'supports_reasoning', 'supports_vision', 'supports_tool_calling', 'supports_output_json_schema',
      'data_retention_days', 'data_used_for_training', 'geolocation', 'context_window', 'max_output_tokens'],
    openrouter: ['id', 'name', 'created', 'context_length', 'max_completion_tokens',
      'supported_parameters', 'input_modalities', 'pricing']
  };
  const NORM_KEEP = new Set(['providerId', 'providerName', 'rawModelId', 'contextSize', 'maxOutputTokens',
    'capabilityStatus', 'alternateSlugs']);
  // Only the hosting-partner list survives on infrastructure: routing tooltips
  // read it; region/geolocation signals are baked into sovereigntyByProvider.
  const INFRA_KEEP = new Set(['hosts']);
  const pruneObject = (obj, keep) => {
    for (const key of Object.keys(obj)) {
      if (!keep.includes(key)) delete obj[key];
    }
  };
  for (const m of unified) {
    for (const [key, raw] of Object.entries(m.offers)) {
      const pid = key === 'mistral-regional' ? 'mistral' : key;
      pruneObject(raw, [...FIELD_ALLOWLIST.all, ...(OFFER_KEEP[pid] || [])]);
      if (raw.capabilities && typeof raw.capabilities === 'object') {
        raw.capabilities = Object.fromEntries(
          Object.entries(raw.capabilities).filter(([, v]) => typeof v === 'boolean')
        );
      }
    }
    for (const norm of Object.values(m.normalizedOffers)) {
      for (const k of Object.keys(norm)) {
        if (!NORM_KEEP.has(k)) delete norm[k];
      }
      if (norm.infrastructure && typeof norm.infrastructure === 'object') {
        norm.infrastructure = Object.fromEntries(
          Object.entries(norm.infrastructure).filter(([k]) => INFRA_KEEP.has(k))
        );
      }
    }
  }

  const offerTally = {};
  for (const m of unified) {
    for (const key of Object.keys(m.offers)) {
      offerTally[key] = (offerTally[key] || 0) + 1;
    }
  }
  console.log(`Unified ${unified.length} models across providers:`, offerTally,
    `(${unified.filter(m => m.benchmarkOffer).length} with non-EU reference)`);

  // Construct the new data.js file content
  const outRate = JSON.stringify(exchangeRateData ? (exchangeRateData[0] || exchangeRateData) : null);
  const outUnified = JSON.stringify(unified);

  const timestamp = new Date().toISOString();
  const content = `// Auto-generated data file - Do not edit manually. Generated at ${timestamp}

const LAST_UPDATED = ${JSON.stringify(timestamp)};
const UPDATE_STATUS = ${JSON.stringify(updateStatus)};

const EXCHANGE_RATE = ${outRate};

// Pre-unified models: grouped, region-pruned, capability-consensus-resolved
// and sovereignty-annotated at generation time by scripts/update_data.js via
// the shared unify.js engine. The browser only filters, converts and renders.
const UNIFIED_MODELS = ${outUnified};

// Provider-level sovereignty narrative (jurisdiction details, policy quotes,
// source links) shared by all offers of a provider. Per-offer state lives on
// the unified models; the browser merges both.
const SOVEREIGNTY_META = ${JSON.stringify(sovereigntyMeta)};

// Readable benchmarks catalog meta (models.deggo.fyi) — Quality (deggo, version in DEGGO_META); EUR Value is EuroInference's heuristic
// Blended price (in+out)/2 EUR/1M
const DEGGO_META = ${JSON.stringify(deggoMeta)};
`;

  fs.writeFileSync(dataFilePath, content, 'utf8');
  console.log('Successfully wrote data.js!');
}

function stripHtmlTags(value) {
  let text = '';
  let insideTag = false;
  for (const character of String(value)) {
    if (character === '<') {
      insideTag = true;
    } else if (character === '>') {
      insideTag = false;
    } else if (!insideTag) {
      text += character;
    }
  }
  return text;
}

function parsePricingTable(html, target) {
  const rowPattern = /<tr[^>]*>(.*?)<\/tr>/gis;
  for (const rowMatch of String(html || '').matchAll(rowPattern)) {
    const cells = [...rowMatch[1].matchAll(/<td[^>]*>(.*?)<\/td>/gis)]
      .map(match => stripHtmlTags(match[1]).replace(/&[^;]+;/g, '').trim());
    if (cells.length < 4) continue;
    const name = cells[0].replace(/↗/g, '').trim().toLowerCase();
    // Empty cells must never parse as 0 (Number('') === 0): a missing price
    // means "no usable pricing", and the row is skipped so the model is
    // excluded from the overview instead of ranking as free.
    const inputRaw = cells[1].replace(/[^\d.]/g, '');
    const outputRaw = cells[3].replace(/[^\d.]/g, '');
    if (!inputRaw || !outputRaw) continue;
    const input = Number(inputRaw);
    const output = Number(outputRaw);
    if (!Number.isFinite(input) || !Number.isFinite(output)) continue;
    // Column [2] is "Cached input" on Mistral's pricing tables. Treat it as a published
    // rate only when the cell contains digits; "Free" or "—" placeholders yield no rate.
    let cached = null;
    if (/\d/.test(cells[2])) {
      const parsedCached = Number(cells[2].replace(/[^\d.]/g, ''));
      if (Number.isFinite(parsedCached)) cached = parsedCached;
    }
    target.set(name, { input, output, cached });
  }
}

function parseMistralCatalog(pricingHtml, pricingEurHtml, modelMap, apiModels = null) {
  const prices = new Map();
  const euroPrices = new Map();
  parsePricingTable(pricingHtml, prices);
  parsePricingTable(pricingEurHtml, euroPrices);

  for (const [name, price] of prices) {
    const euroPrice = euroPrices.get(name);
    if (euroPrice) price.eur = euroPrice;
  }

  const slugAliases = modelMap.aliases || {};
  const excludedLabels = new RegExp(`^(?:${(modelMap.excluded_prefixes || []).map(prefix => prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'i');

  return [...prices.entries()].flatMap(([label, price]) => {
      if (excludedLabels.test(label.trim())) return [];
      const registryEntry = findRegistryPricingEntry('mistral', label);
      const slug = registryEntry?.providers?.mistral?.slugs?.find(candidate => apiModels.some(model => model.id === candidate))
        || findApiSlug(label, apiModels, slugAliases);
      if (!slug) return [];
      const eurPrices = price.eur || {};
      const basePricing = {
        input_token: price.input,
        output_token: price.output,
        input_token_eur: eurPrices.input,
        output_token_eur: eurPrices.output,
        currency: 'USD'
      };
      // Regional duplicates keep the documented 1.1x premium on every rate,
      // including the cached-input rate.
      const regionalPricing = {
        input_token: price.input * 1.1,
        output_token: price.output * 1.1,
        input_token_eur: eurPrices.input && eurPrices.input * 1.1,
        output_token_eur: eurPrices.output && eurPrices.output * 1.1,
        currency: 'USD'
      };
      if (price.cached != null) {
        basePricing.cached_input_token = price.cached;
        regionalPricing.cached_input_token = price.cached * 1.1;
        if (eurPrices.cached != null) {
          basePricing.cached_input_token_eur = eurPrices.cached;
          regionalPricing.cached_input_token_eur = eurPrices.cached * 1.1;
        }
      }
      const base = {
        id: slug,
        name: registryEntry?.display_name || label,
        owned_by: registryEntry?.creator || 'Mistral AI',
        pricing: basePricing
      };
      return [base, {
        ...base,
        id: `${slug}@regional`,
        name: `${label} (Regional)`,
        owned_by: 'Mistral AI Regional',
        pricing: regionalPricing
      }];
    });
}

function findRegistryPricingEntry(provider, label) {
  const normalized = label.toLowerCase().trim();
  return Object.values(modelRegistry.models || {}).find(entry =>
    (entry.providers?.[provider]?.pricing_names || []).some(name => name.toLowerCase() === normalized)
  );
}

function findApiSlug(label, apiModels, aliases) {
  if (!Array.isArray(apiModels)) return null;
  if (aliases[label]) {
    const alias = aliases[label];
    return apiModels.some(model => model.id === alias) ? alias : null;
  }
  const labelWords = label.replace(/[^a-z0-9]+/gi, '').toLowerCase();
  const familyAliases = {
    mistralmedium: 'mistral-medium-latest',
    mistralsmall: 'mistral-small-latest',
    mistrallarge: 'mistral-large-latest',
    ministral14b: 'ministral-14b-latest',
    ministral8b: 'ministral-8b-latest',
    ministral3b: 'ministral-3b-latest'
  };
  const familyAlias = Object.entries(familyAliases).find(([name]) => labelWords.includes(name));
  if (familyAlias && apiModels.some(model => model.id === familyAlias[1])) return familyAlias[1];
  const normalizedLabel = label.replace(/[^a-z0-9]+/gi, '').toLowerCase();
  const match = apiModels.find(model => {
    const normalizedId = model.id.replace(/[^a-z0-9]+/gi, '').toLowerCase();
    return normalizedId.includes(normalizedLabel) || normalizedLabel.includes(normalizedId);
  });
  return match ? match.id : null;
}

// Build the OpenRouter reference catalog. Only models with usable, positive
// token pricing for input AND output are kept; free/batch product variants
// (documented suffixes) are excluded as distinct non-comparable products.
function buildOpenRouterCatalog(rawModels) {
  const cfg = benchmarkMap.providers?.openrouter || {};
  const excludeSuffixes = Array.isArray(benchmarkMap.exclude_suffixes) ? benchmarkMap.exclude_suffixes : [':free'];
  return rawModels.flatMap(model => {
    const id = String(model.id || '').trim();
    if (!id) return [];
    if (excludeSuffixes.some(suffix => id.endsWith(suffix))) return [];
    const pricing = model.pricing && typeof model.pricing === 'object' ? model.pricing : {};
    const prompt = Number(pricing.prompt);
    const completion = Number(pricing.completion);
    if (!Number.isFinite(prompt) || !Number.isFinite(completion) || prompt <= 0 || completion <= 0) return [];
    const cacheRead = Number(pricing.input_cache_read);
    // Owner heuristic: prefer the display-name prefix ("DeepSeek: ..."), fall back to
    // the id vendor segment ("deepseek/..."). Both resolve via normalization `creators`.
    const namePrefix = typeof model.name === 'string' && model.name.includes(':')
      ? model.name.split(':')[0].toLowerCase().trim()
      : '';
    const idPrefix = id.includes('/') ? id.split('/')[0].toLowerCase() : '';
    const out = {
      id,
      name: typeof model.name === 'string' && model.name.trim() ? model.name.trim() : id,
      // Catalog listing timestamp: drives "current variant" representative selection
      created: typeof model.created === 'number' && Number.isFinite(model.created) ? model.created : undefined,
      context_length: typeof model.context_length === 'number' && model.context_length > 0 ? model.context_length : undefined,
      pricing: {
        prompt,
        completion,
        ...(Number.isFinite(cacheRead) && cacheRead > 0 ? { input_cache_read: cacheRead } : {}),
        currency: cfg.currency || 'USD'
      }
    };
    if (model.top_provider && typeof model.top_provider.max_completion_tokens === 'number') {
      out.max_completion_tokens = model.top_provider.max_completion_tokens;
    }
    if (namePrefix || idPrefix) out.owned_by = namePrefix || idPrefix;
    if (Array.isArray(model.supported_parameters)) out.supported_parameters = model.supported_parameters.filter(p => typeof p === 'string');
    if (model.architecture && Array.isArray(model.architecture.input_modalities)) {
      out.input_modalities = model.architecture.input_modalities.filter(m => typeof m === 'string');
    }
    return [out];
  });
}

// Build GreenPT catalog from /v1/pricing (EUR per 1M tokens, public).
// Only LLM type with positive input+output pricing is kept; embeddings/rerank/STT are non-token products.
function buildGreenPTCatalog(rawModels) {
  return rawModels.flatMap(model => {
    const id = String(model.id || '').trim();
    if (!id) return [];
    const type = String(model.type || '').toUpperCase();
    if (type !== 'LLM') return [];
    const pricing = model.pricing && typeof model.pricing === 'object' ? model.pricing : {};
    const prompt = Number(pricing.promptToken);
    const completion = Number(pricing.completionToken);
    if (!Number.isFinite(prompt) || !Number.isFinite(completion) || prompt <= 0 || completion <= 0) return [];
    const cached = Number(pricing.cachedPromptToken);
    const out = {
      id,
      owned_by: typeof model.ownedBy === 'string' && model.ownedBy.trim() ? model.ownedBy.trim() : 'Other',
      provider: typeof model.provider === 'string' && model.provider.trim() ? model.provider.trim() : undefined,
      type,
      contextWindowTokens: typeof model.contextWindowTokens === 'number' && model.contextWindowTokens > 0 ? model.contextWindowTokens : undefined,
      maxOutputTokens: typeof model.maxOutputTokens === 'number' && model.maxOutputTokens > 0 ? model.maxOutputTokens : undefined,
      pricing: {
        promptToken: prompt,
        completionToken: completion,
        ...(Number.isFinite(cached) && cached > 0 ? { cachedPromptToken: cached } : {}),
        currency: 'EUR'
      }
    };
    return [out];
  });
}

// Card-only independent benchmark cross-checks exposed by deggo.
// Never blended into Quality or EUR Value; shown in the model detail modal
// when present, with direct source links (see CREDITS.md attribution).
function extractCrossChecks(entry) {
  if (!entry) return null;
  const out = {};
  if (entry.cursorBench && Number.isFinite(entry.cursorBench.score)) {
    out.cursorBench = {
      score: Number(entry.cursorBench.score.toFixed(1)),
      version: entry.cursorBench.version || null,
      sourceUrl: entry.cursorBench.sourceUrl || null
    };
  }
  if (entry.deepSwe && Number.isFinite(entry.deepSwe.passAt1)) {
    out.deepSwe = {
      passAt1: Number((entry.deepSwe.passAt1 * 100).toFixed(1)),
      meanCostUsd: Number.isFinite(entry.deepSwe.meanCostUsd) ? Number(entry.deepSwe.meanCostUsd.toFixed(3)) : null,
      meanAgentSteps: Number.isFinite(entry.deepSwe.meanAgentSteps) ? Math.round(entry.deepSwe.meanAgentSteps) : null,
      version: entry.deepSwe.version || null,
      harness: entry.deepSwe.harness || null,
      sourceUrl: entry.deepSwe.sourceUrl || null
    };
  }
  if (entry.epochIntelligence && Number.isFinite(entry.epochIntelligence.value)) {
    out.epochEci = {
      score: Number(entry.epochIntelligence.value.toFixed(1)),
      percentile: Number.isFinite(entry.epochIntelligence.percentile)
        ? Math.round(entry.epochIntelligence.percentile * 100)
        : null,
      sourceUrl: entry.epochIntelligence.sourceUrl || null
    };
  }
  return Object.keys(out).length ? out : null;
}

// Build deggo catalog: use deggo's published Quality Score verbatim.
// deggo's /api/models ships qualityValue (0-100) directly, so we take it as-is.
// We deliberately do NOT synthesize from raw sub-scores (intelligence/coding/agentic/correct/
// incorrect) — that would redistribute deggo's proprietary blend without approval.
// EUR Value is therefore NOT deggo's priceValue/costPerTask: it is computed locally
// over the cheapest EU offer (quality × EU affordability, see run()) so rankings use
// European inference pricing and every rated model with an EU price gets a Value.
// If a model lacks qualityValue, it stays unrated.
function buildDeggoCatalog(rawModels, recommendModels = []) {
  const entries = rawModels.flatMap(m => {
    if (!m || typeof m !== 'object' || !m.slug) return [];
    const slug = String(m.slug).trim();
    if (!slug) return [];
    const clean = slug.toLowerCase();
    const q = Number.isFinite(m.qualityValue) ? m.qualityValue : (Number.isFinite(m.quality) ? m.quality : null);
    return [{
      slug,
      clean,
      qualityValue: q,
      crossChecks: extractCrossChecks(m)
    }];
  });

  const existingClean = new Set();
  const existingNormalized = new Set();
  for (const entry of entries) {
    const clean = EuroUnify.getCleanModelId(entry.slug);
    const normalized = EuroUnify.normalizeSlug(entry.slug);
    if (clean) existingClean.add(clean);
    if (normalized) existingNormalized.add(normalized);
  }

  function recommendVariantPriority(name) {
    const text = String(name || '');
    if (!text.includes('(')) return 0;
    const suffix = text.match(/\(([^)]*)\)\s*$/);
    const variant = suffix ? suffix[1].toLowerCase() : '';
    if (variant.includes('max')) return 0;
    if (variant.includes('high') && !variant.includes('xhigh')) return 1;
    if (variant.includes('xhigh')) return 2;
    if (variant.includes('medium')) return 3;
    if (variant.includes('low')) return 4;
    return 5;
  }

  // /api/recommend exposes UUID-backed thinking variants that are absent from /api/models.
  // Add only a canonical fallback for models with no catalog match. Prefer High/Max-style
  // variants over Xhigh so the unified family gets a representative default score.
  const fallbacks = new Map();
  for (const m of Array.isArray(recommendModels) ? recommendModels : []) {
    if (!m || typeof m !== 'object' || !m.name) continue;
    const q = Number.isFinite(m.qualityValue) ? m.qualityValue : null;
    if (!Number.isFinite(q)) continue;

    const baseName = String(m.name).replace(/\s*\([^)]*\)\s*$/, '').trim();
    if (!baseName) continue;
    const slug = baseName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
    const clean = EuroUnify.getCleanModelId(slug);
    const normalized = EuroUnify.normalizeSlug(slug);
    if (!clean) continue;
    if (existingClean.has(clean) || existingNormalized.has(normalized)) continue;

    const priority = recommendVariantPriority(m.name);
    const previous = fallbacks.get(clean);
    if (!previous || priority < previous.priority ||
      (priority === previous.priority && q > previous.qualityValue)) {
      fallbacks.set(clean, {
        slug: clean,
        clean,
        qualityValue: q,
        crossChecks: extractCrossChecks(m),
        priority
      });
    }
  }
  for (const fallback of fallbacks.values()) {
    entries.push({
      slug: fallback.slug,
      clean: fallback.clean,
      qualityValue: fallback.qualityValue,
      crossChecks: fallback.crossChecks || null
    });
  }

  return entries;
}

// Whitelist of fields each provider's model objects must keep.
// These are the only fields app.js reads. Anything else is dead weight in the shipped bundle.
// Mirror of the field accesses in app.js (addOffer, getOfferInputCost, getOfferOutputCost, getModelCreator).
const FIELD_ALLOWLIST = {
  // id is always read; pricing/model_info are read for cost; context* for the size column; etc.
  all: ['id'],
  cortecs: [
    'id', 'owned_by', 'context_size', 'max_output_tokens', 'description',
    'supported_features', 'tags', 'input_modalities', 'output_modalities',
    'providers', 'pricing'
  ],
  mammouth: ['id', 'owned_by', 'model_info'],
  mistral: ['id', 'name', 'owned_by', 'pricing', 'context_size', 'description', 'canonical_id', 'creator', 'display_name'],
  edenai: ['id', 'owned_by', 'model_name', 'context_length', 'description', 'capabilities', 'pricing', 'regions'],
  opper: ['id', 'name', 'provider_display_name', 'context_window', 'max_output_tokens', 'description', 'capabilities', 'pricing', 'region'],
  eurouter: ['id', 'name', 'author_info', 'author', 'context_length', 'description', 'reasoning', 'tags', 'providers', 'pricing'],
  greenpt: ['id', 'owned_by', 'provider', 'type', 'contextWindowTokens', 'maxOutputTokens', 'pricing', 'canonical_id', 'creator', 'display_name'],
  requesty: [
    'id', 'description', 'owned_by', 'input_price', 'output_price', 'cached_price', 'caching_price',
    'context_window', 'max_output_tokens', 'supports_caching', 'supports_vision', 'supports_reasoning',
    'supports_tool_calling', 'supports_output_json_schema', 'supports_image_generation',
    'data_retention_days', 'data_used_for_training', 'geolocation'
  ],
  openrouter: [
    'id', 'name', 'owned_by', 'created', 'context_length', 'max_completion_tokens',
    'supported_parameters', 'input_modalities', 'pricing', 'canonical_id', 'creator', 'display_name'
  ],
  // Pricing subfields app.js reads
    pricing: {
      cortecs: ['input_token', 'output_token', 'cache_read_cost', 'cache_write_cost', 'audio_cost', 'currency'],
      mistral: ['input_token', 'output_token', 'input_token_eur', 'output_token_eur', 'cached_input_token', 'cached_input_token_eur', 'currency'],
    edenai: ['input_cost_per_token', 'output_cost_per_token', 'cache_read_input_token_cost', 'cache_creation_input_token_cost', 'input_cost_per_token_cache_hit'],
    opper: ['input', 'output', 'cached_input', 'cache_creation'],
    eurouter: ['prompt', 'completion', 'input_cache_read', 'input_cache_write', 'currency'],
    greenpt: ['promptToken', 'completionToken', 'cachedPromptToken', 'currency'],
    requesty: null,
    openrouter: ['prompt', 'completion', 'input_cache_read', 'currency'],
  },
  // Nested model_info fields Mammouth needs
  model_info: {
    mammouth: ['max_input_tokens', 'max_output_tokens', 'input_cost_per_token', 'output_cost_per_token'],
  },
  // Cortecs / EURouter / Eden / Opper nested capability structures
  supported_features: {
    cortecs: true,
  },
  tags: {
    cortecs: true,
    eurouter: true,
  },
  input_modalities: {
    cortecs: true,
  },
  output_modalities: {
    cortecs: true,
  },
  providers: {
    cortecs: true,
    eurouter: true,
  },
  capabilities: {
    edenai: true,
    opper: true,
  },
  regions: {
    edenai: true,
  },
  author_info: {
    eurouter: ['display_name'],
  },
};

function pickFields(provider, model) {
  if (!model || typeof model !== 'object') return model;
  const allowed = new Set([...FIELD_ALLOWLIST.all, ...(FIELD_ALLOWLIST[provider] || [])]);
  const trimmed = {};
  for (const key of allowed) {
    if (!(key in model)) continue;
    trimmed[key] = pruneNested(provider, key, model[key]);
  }
  return sanitizeCacheFields(provider, trimmed);
}

// Optional cache-rate fields are sanitized defensively: anything that is not a finite
// positive number is dropped so app.js never has to re-validate shapes. Zero counts as
// "not offered" (EURouter-style sentinel), never as a free rate.
const CACHE_FIELD_SPECS = {
  cortecs: { pricing: ['cache_read_cost', 'cache_write_cost'] },
  mistral: { pricing: ['cached_input_token', 'cached_input_token_eur'] },
  edenai: { pricing: ['cache_read_input_token_cost', 'cache_creation_input_token_cost', 'input_cost_per_token_cache_hit'] },
  opper: { pricingArrays: ['cached_input', 'cache_creation'] },
  eurouter: { pricing: ['input_cache_read', 'input_cache_write'] },
  greenpt: { pricing: ['cachedPromptToken'] },
  requesty: { top: ['cached_price', 'caching_price'] },
  openrouter: { pricing: ['input_cache_read'] }
};

function sanitizePositiveNumber(value) {
  const num = typeof value === 'number' ? value : parseFloat(value);
  return Number.isFinite(num) && num > 0 ? num : undefined;
}

function sanitizeCacheFields(provider, model) {
  const spec = CACHE_FIELD_SPECS[provider];
  if (!spec) return model;
  for (const key of spec.top || []) {
    if (!(key in model)) continue;
    const clean = sanitizePositiveNumber(model[key]);
    if (clean === undefined) delete model[key];
    else model[key] = clean;
  }
  if ((spec.pricing || spec.pricingArrays) && model.pricing && typeof model.pricing === 'object') {
    for (const key of spec.pricing || []) {
      if (!(key in model.pricing)) continue;
      const clean = sanitizePositiveNumber(model.pricing[key]);
      if (clean === undefined) delete model.pricing[key];
      else model.pricing[key] = clean;
    }
    for (const key of spec.pricingArrays || []) {
      if (!Array.isArray(model.pricing[key])) continue;
      const filtered = model.pricing[key].filter(v => Number.isFinite(v) && v > 0);
      if (filtered.length > 0) model.pricing[key] = filtered;
      else delete model.pricing[key];
    }
  }
  return model;
}

function pruneNested(provider, key, value) {
  if (Array.isArray(value)) {
    return value.map(item => {
      if (item && typeof item === 'object') {
        const sub = FIELD_ALLOWLIST[key] && FIELD_ALLOWLIST[key][provider];
        if (sub && sub !== true && Array.isArray(sub)) {
          const out = {};
          for (const k of sub) if (k in item) out[k] = item[k];
          return out;
        }
      }
      return item;
    });
  }
  if (value && typeof value === 'object') {
    const sub = FIELD_ALLOWLIST[key] && FIELD_ALLOWLIST[key][provider];
    if (sub === true) return value; // keep whole object
    if (sub && Array.isArray(sub)) {
      const out = {};
      for (const k of sub) if (k in value) out[k] = value[k];
      return out;
    }
  }
  return value;
}

if (require.main === module) {
  run();
}

module.exports = {
  stripHtmlTags,
  parsePricingTable,
  parseMistralCatalog,
  sanitizePositiveNumber,
  sanitizeCacheFields,
  normalizeModelId,
  applyStrictAlias,
  resolveRegistryModelId,
  validateModelRecords,
  validateGeneratedModels,
  buildDeggoCatalog,
  extractCrossChecks
};
