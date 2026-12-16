#!/usr/bin/env node
// EuroInference – GNU AGPL-3.0-or-later (see LICENSE).
'use strict';

// Hermetic unit tests for the link probe's retry policy. No network:
// `node --test scripts/check_links.test.js` (Node 18+ built-in runner).

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const { probe, MAX_ATTEMPTS, RETRY_DELAY_MS } = require('./check_links');

const noDelay = async () => {};
const timeoutError = () => Object.assign(new Error('aborted'), { name: 'AbortError' });
const response = (status, ok = status >= 200 && status < 300) => ({ status, ok, body: { cancel: async () => {} } });

// Stub fetch playing back `steps` in order (Error = throw, object = resolve);
// the last step repeats if called more often than planned.
function stubFetch(steps) {
  const calls = [];
  const fetchImpl = async (...args) => {
    calls.push(args);
    const step = steps[Math.min(calls.length - 1, steps.length - 1)];
    if (step instanceof Error) throw step;
    return step;
  };
  return { fetchImpl, calls };
}

describe('probe retry policy', () => {
  it('succeeds first try without delaying', async () => {
    const { fetchImpl, calls } = stubFetch([response(200)]);
    let delays = 0;
    const result = await probe('https://example.com/a', { fetchImpl, delay: async () => { delays += 1; } });
    assert.deepEqual(result, { url: 'https://example.com/a', ok: true });
    assert.equal(calls.length, 1);
    assert.equal(delays, 0);
  });

  it('retries a timeout once and reports the recovery', async () => {
    const { fetchImpl, calls } = stubFetch([timeoutError(), response(200)]);
    const seenDelays = [];
    const result = await probe('https://example.com/slow', {
      fetchImpl,
      delay: async ms => { seenDelays.push(ms); }
    });
    assert.equal(result.ok, true);
    assert.equal(result.note, 'ok on attempt 2');
    assert.equal(calls.length, 2);
    assert.deepEqual(seenDelays, [RETRY_DELAY_MS]);
  });

  it('does not retry a definitive 404', async () => {
    const { fetchImpl, calls } = stubFetch([response(404)]);
    const result = await probe('https://example.com/gone', { fetchImpl, delay: noDelay });
    assert.deepEqual(result, { url: 'https://example.com/gone', ok: false, note: 'HTTP 404' });
    assert.equal(calls.length, 1);
  });

  it('retries a 503, then fails with the attempt count', async () => {
    const { fetchImpl, calls } = stubFetch([response(503)]);
    const result = await probe('https://example.com/flaky', { fetchImpl, delay: noDelay });
    assert.equal(result.ok, false);
    assert.equal(result.note, `HTTP 503 after ${MAX_ATTEMPTS} attempts`);
    assert.equal(calls.length, MAX_ATTEMPTS);
  });

  it('fails after MAX_ATTEMPTS timeouts', async () => {
    const { fetchImpl, calls } = stubFetch([timeoutError()]);
    const result = await probe('https://example.com/hanging', { fetchImpl, delay: noDelay });
    assert.equal(result.ok, false);
    assert.equal(result.note, `timeout after ${MAX_ATTEMPTS} attempts`);
    assert.equal(calls.length, MAX_ATTEMPTS);
  });

  it('treats 403 as alive without retrying', async () => {
    const { fetchImpl, calls } = stubFetch([response(403, false)]);
    const result = await probe('https://example.com/bot-walled', { fetchImpl, delay: noDelay });
    assert.equal(result.ok, true);
    assert.match(result.note, /403/);
    assert.equal(calls.length, 1);
  });
});
