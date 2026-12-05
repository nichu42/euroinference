#!/usr/bin/env node
// EuroInference – GNU AGPL-3.0-or-later (see LICENSE).
'use strict';

// Snapshot freshness probe: exits 1 when data.js LAST_UPDATED is older than
// the given max age (default 36h — three times the twice-daily cadence plus
// slack). Hermetic.

const fs = require('fs');
const path = require('path');

const DATA_JS = path.join(__dirname, '..', 'data.js');

const eqArg = process.argv.find(a => a.startsWith('--max-age-hours='));
const spaceIdx = process.argv.indexOf('--max-age-hours');
const rawValue = eqArg ? eqArg.split('=')[1]
  : spaceIdx !== -1 ? process.argv[spaceIdx + 1] : undefined;
const maxAgeHours = rawValue === undefined ? 36 : Number(rawValue);
if (!Number.isFinite(maxAgeHours) || maxAgeHours <= 0) {
  console.error('check_freshness: --max-age-hours must be a positive number');
  process.exit(2);
}

let updatedAt;
try {
  const src = fs.readFileSync(DATA_JS, 'utf8');
  const match = src.match(/const LAST_UPDATED = "([^"]+)"/);
  updatedAt = match && match[1];
} catch (err) {
  console.error(`check_freshness: data.js unreadable (${err.message})`);
  process.exit(1);
}
const ageMs = Date.now() - Date.parse(updatedAt);
if (!updatedAt || Number.isNaN(ageMs)) {
  console.error('check_freshness: LAST_UPDATED missing or unparsable');
  process.exit(1);
}
const ageHours = ageMs / 3600000;
console.log(`snapshot age: ${ageHours.toFixed(1)}h (max ${maxAgeHours}h, updated ${updatedAt})`);
if (ageHours > maxAgeHours) {
  console.error('check_freshness: STALE');
  process.exit(1);
}
console.log('check_freshness: fresh');
