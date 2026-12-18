#!/usr/bin/env node
// EuroInference – GNU AGPL-3.0-or-later (see LICENSE).
'use strict';

// Snapshot invariant gate: reads the freshly built (or committed) data.js and
// fails loudly when the board math cannot hold. Hermetic: no network.
// Per-provider pricing rules live in scripts/update_data.js; this gate only
// asserts the structural contracts the UI depends on.

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const DATA_JS = path.join(__dirname, '..', 'data.js');
const MIN_UNIFIED_MODELS = 100;
const errors = [];

function fail(message) { errors.push(message); }

let data;
try {
  const src = fs.readFileSync(DATA_JS, 'utf8');
  for (const name of ['LAST_UPDATED', 'UPDATE_STATUS', 'EXCHANGE_RATE', 'UNIFIED_MODELS', 'DEGGO_META']) {
    if (!src.includes(`const ${name} =`)) fail(`data.js: const ${name} missing`);
  }
  if (errors.length) throw new Error('missing blocks');
  const ctx = {};
  vm.createContext(ctx);
  vm.runInContext(`${src};globalThis.__snapshot = { LAST_UPDATED, UPDATE_STATUS, EXCHANGE_RATE, UNIFIED_MODELS, DEGGO_META };`, ctx);
  data = ctx.__snapshot;
} catch (err) {
  console.error(`invariants: data.js unreadable (${err.message})`);
  process.exit(1);
}

// 1. Freshness marker parses; exchange rate is usable board math input.
if (!data.LAST_UPDATED || Number.isNaN(Date.parse(data.LAST_UPDATED))) {
  fail('LAST_UPDATED missing or unparsable');
}
const rate = data.EXCHANGE_RATE && data.EXCHANGE_RATE.rate;
if (!(Number.isFinite(rate) && rate > 0)) fail('EXCHANGE_RATE.rate must be a positive number');

// 2. Provider status map is boolean-only; a total outage must not commit.
const status = data.UPDATE_STATUS || {};
const statusValues = Object.values(status);
if (!statusValues.length) fail('UPDATE_STATUS is empty');
for (const [key, value] of Object.entries(status)) {
  if (typeof value !== 'boolean') fail(`UPDATE_STATUS.${key} must be boolean`);
}
if (statusValues.length && statusValues.every(value => value === false)) {
  fail('every source failed — refusing a fully stale snapshot');
}

// 3. Unified board shape.
const models = Array.isArray(data.UNIFIED_MODELS) ? data.UNIFIED_MODELS : null;
if (!models) {
  fail('UNIFIED_MODELS must be an array');
} else {
  if (models.length < MIN_UNIFIED_MODELS) {
    fail(`UNIFIED_MODELS has ${models.length} rows, floor is ${MIN_UNIFIED_MODELS}`);
  }
  const seen = new Set();
  for (const model of models) {
    if (!model || typeof model.id !== 'string' || !model.id) { fail('model without id'); continue; }
    if (seen.has(model.id)) fail(`duplicate model id ${model.id}`);
    seen.add(model.id);
    const offers = model.offers;
    if (!offers || typeof offers !== 'object' || !Object.keys(offers).length) {
      fail(`${model.id}: no offers`);
      continue;
    }
    for (const [provider, offer] of Object.entries(offers)) {
      if (!offer || typeof offer !== 'object') fail(`${model.id}: ${provider} offer is not an object`);
    }
  }
}

// 4. Deggo provenance + own-EUR-Value contract. EUR Value is always our
// EU-blended heuristic — deggo's priceValue/costPerTask must never be baked
// in (non-EU reference pricing; see METHODOLOGY.md). Card-only cross-checks
// may ride along on deggo rows but never affect rankings.
if (models) {
  const meta = data.DEGGO_META;
  if (meta && meta.qualityVersion != null &&
    (typeof meta.qualityVersion !== 'string' || !/^v\d+/i.test(meta.qualityVersion))) {
    fail(`DEGGO_META.qualityVersion malformed: ${JSON.stringify(meta.qualityVersion)}`);
  }
  let rated = 0;
  for (const model of models) {
    const deggo = model && model.deggo;
    if (!deggo || typeof deggo !== 'object') continue;
    if ('priceValue' in deggo || 'costPerTask' in deggo) {
      fail(`${model.id}: deggo.priceValue/costPerTask must not be baked (EUR Value is EU-priced, ours)`);
    }
    const quality = deggo.qualityValue;
    if (Number.isFinite(quality)) {
      rated++;
      if (quality < 0 || quality > 100) fail(`${model.id}: deggo.qualityValue out of 0-100 range: ${quality}`);
      if (Number.isFinite(deggo.blendedEUR) && deggo.blendedEUR > 0) {
        const expected = quality / (1 + Math.log10(1 + deggo.blendedEUR * 8) * 0.45);
        const actual = deggo.euValueEUR;
        if (!Number.isFinite(actual) ||
          Math.abs(actual - expected) > Math.max(1e-9, Math.abs(expected) * 1e-9)) {
          fail(`${model.id}: deggo.euValueEUR ${actual} != quality × affordabilityEU ${expected}`);
        }
      }
    }
    const cc = deggo.crossChecks;
    if (cc != null) {
      if (typeof cc !== 'object') { fail(`${model.id}: deggo.crossChecks not an object`); continue; }
      for (const key of Object.keys(cc)) {
        if (!['cursorBench', 'deepSwe', 'epochEci'].includes(key)) {
          fail(`${model.id}: deggo.crossChecks.${key} not an allowed cross-check`);
        }
      }
      if (cc.cursorBench && !Number.isFinite(cc.cursorBench.score)) fail(`${model.id}: crossChecks.cursorBench.score not finite`);
      if (cc.deepSwe && !Number.isFinite(cc.deepSwe.passAt1)) fail(`${model.id}: crossChecks.deepSwe.passAt1 not finite`);
      if (cc.epochEci && !Number.isFinite(cc.epochEci.score)) fail(`${model.id}: crossChecks.epochEci.score not finite`);
    }
  }
  if (rated > 0 && (!meta || typeof meta.qualityVersion !== 'string' || !/^v\d+/i.test(meta.qualityVersion))) {
    fail(`DEGGO_META.qualityVersion missing/invalid although ${rated} model(s) are deggo-rated`);
  }
}

if (errors.length) {
  console.error(`invariants: ${errors.length} problem(s) in data.js`);
  for (const message of errors.slice(0, 20)) console.error(`  - ${message}`);
  process.exit(1);
}
console.log(`invariants: ok (${models.length} unified models)`);
