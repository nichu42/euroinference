#!/usr/bin/env node
// EuroInference – GNU AGPL-3.0-or-later (see LICENSE).
'use strict';

// Weekly link probe: GETs the fetched provider endpoints plus every source
// URL referenced in config/*.json. Zero dependencies, hermetic otherwise.
// Exits 1 listing the failures so CI can file a broken-link issue.

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const TIMEOUT_MS = 25000;

const SOURCES = [
  'https://models.dev/models.json',
  'https://docs.mistral.ai/inference/pricing',
  'https://router.requesty.ai/v1/models',
  'https://openrouter.ai/api/v1/models',
  'https://models.deggo.fyi/docs',
  'https://models.deggo.fyi/api/models',
  'https://api.opper.ai/v3/models',
  'https://api.mistral.ai/v1/models',
  'https://api.mammouth.ai/public/models',
  'https://api.greenpt.ai/v1/pricing',
  'https://api.frankfurter.dev/v2/rates?base=EUR&quotes=USD',
  'https://api.eurouter.ai/api/v1/models',
  'https://api.edenai.run/v3/models',
  'https://api.cortecs.ai/v1/models'
];

// Endpoints that require a key: 401 without one proves the endpoint is alive.
const AUTH_REQUIRED = new Set(['https://api.mistral.ai/v1/models']);

function configUrls() {
  const urls = new Set();
  for (const file of fs.readdirSync(path.join(ROOT, 'config'))) {
    if (!file.endsWith('.json')) continue;
    let json;
    try {
      json = JSON.parse(fs.readFileSync(path.join(ROOT, 'config', file), 'utf8'));
    } catch {
      continue;
    }
    const walk = value => {
      if (typeof value === 'string' && /^https?:\/\//.test(value)) urls.add(value.split('#')[0]);
      else if (Array.isArray(value)) value.forEach(walk);
      else if (value && typeof value === 'object') Object.values(value).forEach(walk);
    };
    walk(json);
  }
  return [...urls];
}

async function probe(url) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      headers: { 'user-agent': 'EuroInference-linkcheck/1.0' },
      signal: ctrl.signal
    });
    // Some doc pages 403 bots while serving browsers; treat as alive.
    if (res.status === 403) return { url, ok: true, note: '403 (bot-blocked, treated as alive)' };
    // 429 means the endpoint is alive but throttling this probe.
    if (res.status === 429) return { url, ok: true, note: '429 (rate-limited, endpoint alive)' };
    if (res.status === 401 && AUTH_REQUIRED.has(url)) {
      return { url, ok: true, note: '401 (key required, endpoint alive)' };
    }
    if (!res.ok) return { url, ok: false, note: `HTTP ${res.status}` };
    return { url, ok: true };
  } catch (err) {
    return { url, ok: false, note: err.name === 'AbortError' ? 'timeout' : err.message };
  } finally {
    clearTimeout(timer);
  }
}

async function main() {
  const urls = [...new Set([...SOURCES, ...configUrls()])];
  console.log(`probing ${urls.length} URLs`);
  // Bounded parallelism: sequential probing with a 25s timeout each can
  // exceed the maintenance job timeout when several hosts hang. Eight
  // workers keep the worst case near (N/8) * timeout.
  const CONCURRENCY = 8;
  const results = new Array(urls.length);
  let next = 0;
  async function worker() {
    while (true) {
      const i = next;
      next += 1;
      if (i >= urls.length) return;
      const result = await probe(urls[i]);
      results[i] = result;
    }
  }
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, urls.length) }, worker));
  for (const result of results) {
    console.log(`  ${result.ok ? 'ok  ' : 'FAIL'} ${result.url}${result.note ? ` (${result.note})` : ''}`);
  }
  const failed = results.filter(r => !r.ok);
  if (failed.length) {
    console.error(`link check: ${failed.length} failure(s)`);
    process.exit(1);
  }
  console.log('link check: ok');
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
