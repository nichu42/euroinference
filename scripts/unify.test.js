#!/usr/bin/env node
// EuroInference – contributor unit tests for the deggo attribution helper
// (no network): `node --test scripts/unify.test.js` (Node 18+ built-in runner).
'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const EuroUnify = require('../unify');

const { resolveDeggoAttribution, stripDeggoSeparators } = EuroUnify;

const entry = (slug, qualityValue = 40) => ({ slug, qualityValue });

describe('stripDeggoSeparators', () => {
  it('ignores separator style but keeps every token', () => {
    assert.equal(stripDeggoSeparators('qwen3.7-plus'), 'qwen37plus');
    assert.equal(stripDeggoSeparators('qwen3-7-plus'), 'qwen37plus');
    // Unlike normalizeSlug, semantic tokens survive: preview stays preview.
    assert.equal(stripDeggoSeparators('foo-preview'), 'foopreview');
  });
});

describe('resolveDeggoAttribution', () => {
  it('matches exact clean ids', () => {
    const out = resolveDeggoAttribution({
      unifiedIds: ['deepseek-v4-pro'],
      deggoCatalog: [entry('deepseek-v4-pro')],
      remap: {}
    });
    assert.equal(out.get('deepseek-v4-pro').matchedBy, 'slug');
  });
  it('matches identifiers across separator styles', () => {
    const out = resolveDeggoAttribution({
      unifiedIds: ['qwen3.7-plus'],
      deggoCatalog: [entry('qwen3-7-plus')],
      remap: {}
    });
    assert.equal(out.get('qwen3.7-plus').matchedBy, 'normalized');
  });
  it('resolves a genuine separator collision to no match', () => {
    // 'ab-x' and 'ab.x' are distinct slugs with one stripped form (and one
    // aggressive form); the query matches neither exactly, so nothing may win.
    const out = resolveDeggoAttribution({
      unifiedIds: ['ab_x'],
      deggoCatalog: [entry('ab-x'), entry('ab.x')],
      remap: {}
    });
    assert.equal(out.get('ab_x'), undefined);
  });
  it('keeps the legacy token-stripping form working', () => {
    const out = resolveDeggoAttribution({
      unifiedIds: ['foo'],
      deggoCatalog: [entry('foo-preview')],
      remap: {}
    });
    assert.equal(out.get('foo').matchedBy, 'stripped');
  });
  it('prefers the exact slug over a canonicalized collision', () => {
    const out = resolveDeggoAttribution({
      unifiedIds: ['glm-4.5'],
      deggoCatalog: [entry('glm-4-5'), entry('glm-4.5')],
      remap: {}
    });
    assert.equal(out.get('glm-4.5').entry.slug, 'glm-4.5');
    assert.equal(out.get('glm-4.5').matchedBy, 'slug');
  });
  it('rejects ambiguous suffix matches instead of first-wins', () => {
    const out = resolveDeggoAttribution({
      unifiedIds: ['pro'],
      deggoCatalog: [entry('a-pro'), entry('b-pro')],
      remap: {}
    });
    assert.equal(out.get('pro'), undefined);
  });
  it('keeps unique suffix matches working', () => {
    const out = resolveDeggoAttribution({
      unifiedIds: ['my-model'],
      deggoCatalog: [entry('vendor-my-model')],
      remap: {}
    });
    assert.equal(out.get('my-model').matchedBy, 'suffix');
  });
  it('routes remapped slugs to the configured id with remap provenance', () => {
    const out = resolveDeggoAttribution({
      unifiedIds: ['deepseek-v4-flash-0731'],
      deggoCatalog: [entry('deepseek-v4-flash')],
      remap: { 'deepseek-v4-flash': 'deepseek-v4-flash-0731' }
    });
    const hit = out.get('deepseek-v4-flash-0731');
    assert.equal(hit.entry.slug, 'deepseek-v4-flash');
    assert.equal(hit.matchedBy, 'remap');
  });
  it('lets the remap win without clobbering', () => {
    const out = resolveDeggoAttribution({
      unifiedIds: ['a', 'b'],
      deggoCatalog: [entry('a')],
      remap: { a: 'b' }
    });
    assert.equal(out.get('b').matchedBy, 'remap');
    assert.equal(out.get('a'), undefined);
  });
});
