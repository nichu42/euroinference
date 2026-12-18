#!/usr/bin/env node
// EuroInference – GNU AGPL-3.0-or-later (see LICENSE).
'use strict';

// Hermetic unit tests for the updater's pure functions. No network:
// `node --test scripts/update_data.test.js` (Node 18+ built-in runner).

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const {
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
} = require('./update_data');

describe('stripHtmlTags', () => {
  it('removes nested tags, keeps text', () => {
    assert.equal(stripHtmlTags('<td><b>$2</b> / 1M</td>'), '$2 / 1M');
  });
});

describe('parsePricingTable', () => {
  const row = cells => `<tr>${cells.map(c => `<td>${c}</td>`).join('')}</tr>`;
  it('parses a normal row (name, input, cached, output)', () => {
    const target = new Map();
    parsePricingTable(row(['Mistral Large 3', '$2', '$6', '$8']), target);
    assert.deepStrictEqual(target.get('mistral large 3'), { input: 2, output: 8, cached: 6 });
  });
  it('never parses an empty cell as 0 (Number("") === 0)', () => {
    const target = new Map();
    parsePricingTable(row(['Ghost Model', '', '$6', '$8']), target);
    parsePricingTable(row(['Ghost Model 2', '$2', '$6', '']), target);
    assert.equal(target.size, 0);
  });
  it('treats Free/— cache placeholders as no rate', () => {
    const target = new Map();
    parsePricingTable(row(['A', '$2', 'Free', '$6']), target);
    parsePricingTable(row(['B', '$2', '—', '$6']), target);
    assert.equal(target.get('a').cached, null);
    assert.equal(target.get('b').cached, null);
  });
  it('skips short rows and strips entities/arrows', () => {
    const target = new Map();
    parsePricingTable('<tr><td>only</td></tr>', target);
    parsePricingTable(row(['Model ↗', '$1', '$2', '$3']), target);
    assert.equal(target.size, 1);
    assert.ok(target.has('model'));
  });
});

describe('sanitizePositiveNumber', () => {
  it('drops zero, negatives and garbage', () => {
    assert.equal(sanitizePositiveNumber(0), undefined);
    assert.equal(sanitizePositiveNumber(-1), undefined);
    assert.equal(sanitizePositiveNumber('abc'), undefined);
    assert.equal(sanitizePositiveNumber('2.5'), 2.5);
  });
});

describe('normalizeModelId', () => {
  it('strips vendor dot prefixes, dates and versions', () => {
    assert.equal(normalizeModelId('anthropic.claude-x'), 'claude-x');
    assert.equal(normalizeModelId('deepseek.v3.2'), 'deepseek-v3.2');
    assert.equal(normalizeModelId('model-20240101'), 'model');
    assert.equal(normalizeModelId('ZAI-glm-4.7'), 'glm-4.7');
  });
});

describe('record validation', () => {
  it('rejects non-arrays and id-less records', () => {
    assert.throws(() => validateModelRecords({}, 'P'), /not an array/);
    assert.throws(() => validateModelRecords([{ noid: 1 }], 'P'), /without a valid id/);
  });
  it('rejects pricing without finite token rates', () => {
    assert.throws(
      () => validateGeneratedModels([{ id: 'a', pricing: { input_token: 0 } }], 'P'),
      /without valid token pricing/
    );
  });
});

describe('applyStrictAlias', () => {
  it('returns a string for unknown ids without crashing', () => {
    assert.equal(typeof applyStrictAlias('some-unknown-model-9'), 'string');
  });
});

describe('parseMistralCatalog', () => {
  const row = cells => `<tr>${cells.map(c => `<td>${c}</td>`).join('')}</tr>`;
  const table = rows => `<table>${rows.join('')}</table>`;
  const modelMap = require('../config/mistral_pricing.json');
  const apiModels = [{ id: 'codestral-2508' }, { id: 'mistral-large-latest' }];

  it('emits base + @regional rows with the 1.1x premium and merged EUR rates', () => {
    const usd = table([row(['Codestral', '$0.3', '$0.1', '$0.9'])]);
    const eur = table([row(['Codestral', '€0.25', '€0.08', '€0.75'])]);
    const out = parseMistralCatalog(usd, eur, modelMap, apiModels);
    assert.equal(out.length, 2);
    const [base, regional] = out;
    assert.equal(base.id, 'codestral-2508');
    assert.equal(base.pricing.input_token, 0.3);
    assert.equal(base.pricing.input_token_eur, 0.25);
    assert.equal(base.pricing.cached_input_token, 0.1);
    assert.equal(regional.id, 'codestral-2508@regional');
    assert.ok(Math.abs(regional.pricing.input_token - 0.33) < 1e-9);
    assert.ok(Math.abs(regional.pricing.cached_input_token - 0.11) < 1e-9);
  });

  it('drops excluded prefixes and labels with no API slug', () => {
    const usd = table([
      row(['Mistral Embed', '$0.1', '$0.05', '$0.3']),
      row(['Some Unknown Model XYZ', '$1', '$0.5', '$2'])
    ]);
    const out = parseMistralCatalog(usd, usd, modelMap, apiModels);
    assert.equal(out.length, 0);
  });
});

describe('sanitizeCacheFields', () => {
  it('drops non-positive cache rates, keeps positive ones', () => {
    const model = { pricing: { input_token: 1, cached_input_token: 0, cached_input_token_eur: -2 } };
    sanitizeCacheFields('mistral', model);
    assert.ok(!('cached_input_token' in model.pricing));
    assert.ok(!('cached_input_token_eur' in model.pricing));
    assert.equal(model.pricing.input_token, 1);
  });
  it('ignores providers without a cache spec', () => {
    const model = { pricing: { cached_whatever: 0 } };
    assert.equal(sanitizeCacheFields('nope', model), model);
  });
});

describe('resolveRegistryModelId', () => {
  it('resolves a known API slug to its canonical registry id', () => {
    assert.equal(resolveRegistryModelId('mistral', 'codestral-2508'), 'codestral');
  });
});

describe('extractCrossChecks', () => {
  it('extracts CursorBench, DeepSWE, and Epoch ECI when present and returns null when empty', () => {
    assert.equal(extractCrossChecks({}), null);
    assert.equal(extractCrossChecks(null), null);
    const checks = extractCrossChecks({
      cursorBench: { score: 48.44, version: '4.1', sourceUrl: 'https://cursor.com/cursorbench' },
      deepSwe: { passAt1: 0.6283, meanCostUsd: 0.2414, meanAgentSteps: 154.7, version: 'v1.1', harness: 'mini-swe-agent', sourceUrl: 'https://deepswe.datacurve.ai/' },
      epochIntelligence: { value: 151.56, percentile: 0.761, sourceUrl: 'https://epoch.ai/data/eci_scores.csv' }
    });
    assert.equal(checks.cursorBench.score, 48.4);
    assert.equal(checks.deepSwe.passAt1, 62.8);
    assert.equal(checks.deepSwe.meanAgentSteps, 155);
    assert.equal(checks.epochEci.score, 151.6);
    assert.equal(checks.epochEci.percentile, 76);
  });

  it('drops cross-checks without finite scores', () => {
    assert.equal(extractCrossChecks({ cursorBench: { score: 'x' }, deepSwe: {} }), null);
  });
});

describe('buildDeggoCatalog', () => {
  it('keeps Quality + cross-checks and never deggo Value/costPerTask fields', () => {
    const catalog = buildDeggoCatalog([{
      slug: 'Example-Model',
      qualityValue: 61.25,
      priceValue: 44,
      costPerTask: 0.42,
      cursorBench: { score: 50 }
    }]);
    assert.equal(catalog.length, 1);
    const [entry] = catalog;
    assert.equal(entry.qualityValue, 61.25);
    assert.equal(entry.crossChecks.cursorBench.score, 50);
    assert.ok(!('priceValue' in entry));
    assert.ok(!('costPerTask' in entry));
  });

  it('falls back to the quality alias and skips slug-less rows', () => {
    const catalog = buildDeggoCatalog([
      { slug: 'a-model', quality: 12 },
      { qualityValue: 99 }
    ]);
    assert.equal(catalog.length, 1);
    assert.equal(catalog[0].qualityValue, 12);
    assert.equal(catalog[0].crossChecks, null);
  });
});
