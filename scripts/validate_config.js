#!/usr/bin/env node
// EuroInference – GNU AGPL-3.0-or-later (see LICENSE).
'use strict';

// Hermetic config validation: no network. Fails loudly on shape drift so a
// typo in config/ never ships silently. Ordering conventions are notes only
// (families are grouped by humans, not strict sort order).

const fs = require('fs');
const path = require('path');

const CONFIG = path.join(__dirname, '..', 'config');
const errors = [];
const notes = [];

function fail(message) { errors.push(message); }
function note(message) { notes.push(message); }

function readJson(name) {
  try {
    return JSON.parse(fs.readFileSync(path.join(CONFIG, name), 'utf8'));
  } catch (err) {
    fail(`${name}: unreadable (${err.message})`);
    return null;
  }
}

const normKey = key => String(key).toLowerCase().replace(/[^a-z0-9]/g, '');
function checkOrder(file, label, keys) {
  const clean = keys.filter(k => !k.startsWith('_'));
  for (let i = 1; i < clean.length; i += 1) {
    if (!(normKey(clean[i - 1]) <= normKey(clean[i]))) {
      note(`${file}: ${label} not strictly A–Z near ${clean[i - 1]} / ${clean[i]} (grouping is fine)`);
      return;
    }
  }
}

// models.json: registry shape, lowercase keys, required display fields.
{
  const registry = readJson('models.json');
  if (registry) {
    const models = registry.models;
    if (!models || typeof models !== 'object') {
      fail('models.json: missing models object');
    } else {
      checkOrder('models.json', 'models', Object.keys(models));
      for (const [id, entry] of Object.entries(models)) {
        if (id.startsWith('_')) continue;
        if (id !== id.toLowerCase()) fail(`models.json: ${id} key must be lowercase`);
        if (!entry || typeof entry !== 'object') { fail(`models.json: ${id} must be an object`); continue; }
        if (!entry.display_name) fail(`models.json: ${id} missing display_name`);
        if (!entry.creator) fail(`models.json: ${id} missing creator`);
        if (entry.aliases && !Array.isArray(entry.aliases)) fail(`models.json: ${id} aliases must be an array`);
        if (entry.providers && typeof entry.providers !== 'object') fail(`models.json: ${id} providers must be an object`);
      }
    }
  }
}

// creators.json / providers.json: alias maps, sorted A–Z.
for (const file of ['creators.json', 'providers.json']) {
  const map = readJson(file);
  if (map) {
    checkOrder(file, 'entries', Object.keys(map));
    for (const [key, value] of Object.entries(map)) {
      if (key.startsWith('_')) continue;
      if (!value) fail(`${file}: empty display name for ${key}`);
    }
  }
}

// mistral_pricing.json: only quirk maps.
{
  const quirks = readJson('mistral_pricing.json');
  if (quirks) {
    for (const key of ['aliases', 'api_aliases']) {
      if (quirks[key] && typeof quirks[key] !== 'object') fail(`mistral_pricing.json: ${key} must be an object`);
    }
    if (quirks.excluded_prefixes && !Array.isArray(quirks.excluded_prefixes)) {
      fail('mistral_pricing.json: excluded_prefixes must be an array');
    }
  }
}

// benchmark.json: reference providers carry endpoint, role and currency.
{
  const benchmark = readJson('benchmark.json');
  if (benchmark) {
    const providers = benchmark.providers || {};
    for (const [id, provider] of Object.entries(providers)) {
      if (!provider.endpoint || !/^https?:\/\//.test(provider.endpoint)) {
        fail(`benchmark.json: ${id} needs an https endpoint`);
      }
      if (provider.role !== 'non-eu-reference') fail(`benchmark.json: ${id} role must be non-eu-reference`);
      if (!provider.currency) fail(`benchmark.json: ${id} missing currency`);
    }
  }
}

// sovereignty.json: optional blocks stay optional; typed fields stay typed.
{
  const sov = readJson('sovereignty.json');
  if (sov) {
    const providers = sov.providers || {};
    const regions = new Set(['eu', 'us', 'global']);
    for (const [id, facts] of Object.entries(providers)) {
      if (!facts || typeof facts !== 'object') { fail(`sovereignty.json: ${id} must be an object`); continue; }
      const retention = facts.retention || {};
      if ('zero_day_by_default' in retention && typeof retention.zero_day_by_default !== 'boolean') {
        fail(`sovereignty.json: ${id} retention.zero_day_by_default must be boolean`);
      }
      if ('default_days' in retention && typeof retention.default_days !== 'number') {
        fail(`sovereignty.json: ${id} retention.default_days must be a number`);
      }
      const training = facts.training || {};
      if ('uses_customer_data' in training && typeof training.uses_customer_data !== 'boolean') {
        fail(`sovereignty.json: ${id} training.uses_customer_data must be boolean`);
      }
      for (const block of ['hosting', 'processing_region']) {
        const region = facts[block] && facts[block].region;
        if (region !== undefined && !regions.has(region)) {
          fail(`sovereignty.json: ${id} ${block}.region must be eu/us/global`);
        }
      }
      if (facts.routing && !['direct', 'aggregator'].includes(facts.routing.model)) {
        fail(`sovereignty.json: ${id} routing.model must be direct/aggregator`);
      }
    }
  }
}

for (const message of notes) console.log(`note: ${message}`);
if (errors.length) {
  console.error(`config validation: ${errors.length} problem(s)`);
  for (const message of errors) console.error(`  - ${message}`);
  process.exit(1);
}
console.log('config validation: ok');
