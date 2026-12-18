import test from 'node:test';
import assert from 'node:assert/strict';
import { TTLCache, createRateLimitMiddleware, shouldFlagForHumanReview } from '../resilience.js';

test('TTL cache returns cloned values and expires entries', () => {
  let now = 1000;
  const cache = new TTLCache({ now: () => now, maxEntries: 2 });
  const original = { nested: { value: 1 } };
  cache.set('a', original, 500);
  original.nested.value = 2;
  const first = cache.get('a');
  assert.equal(first.nested.value, 1);
  first.nested.value = 3;
  assert.equal(cache.get('a').nested.value, 1);
  now += 501;
  assert.equal(cache.get('a'), undefined);
  assert.deepEqual(cache.stats(), { entries: 0, hits: 2, misses: 1 });
});

test('TTL cache stays within its configured entry bound', () => {
  const cache = new TTLCache({ maxEntries: 2 });
  cache.set('a', 1, 10000);
  cache.set('b', 2, 10000);
  cache.set('c', 3, 10000);
  assert.equal(cache.get('a'), undefined);
  assert.equal(cache.get('b'), 2);
  assert.equal(cache.get('c'), 3);
});

test('rate limiter rejects excess requests and resets after its window', () => {
  let now = 1000;
  const middleware = createRateLimitMiddleware({
    windowMs: 1000, maxRequests: 2, now: () => now, keyGenerator: req => req.ip
  });
  const request = { ip: '127.0.0.1' };
  const makeResponse = () => ({
    headers: {}, statusCode: 200, body: null,
    setHeader(name, value) { this.headers[name] = value; return this; },
    status(code) { this.statusCode = code; return this; },
    json(value) { this.body = value; return this; }
  });
  let passed = 0;
  middleware(request, makeResponse(), () => { passed += 1; });
  middleware(request, makeResponse(), () => { passed += 1; });
  const blocked = makeResponse();
  middleware(request, blocked, () => { passed += 1; });
  assert.equal(passed, 2);
  assert.equal(blocked.statusCode, 429);
  assert.equal(blocked.headers['Retry-After'], '1');
  now += 1000;
  middleware(request, makeResponse(), () => { passed += 1; });
  assert.equal(passed, 3);
});

test('ambiguous and failed-provider verdicts are sent to human review', () => {
  assert.equal(shouldFlagForHumanReview({ verdict: 'UNVERIFIED', providerStatus: 'connected' }), true);
  assert.equal(shouldFlagForHumanReview({ verdict: 'MIXED', providerStatus: 'connected' }), true);
  assert.equal(shouldFlagForHumanReview({ verdict: 'SUPPORTED', providerStatus: 'timeout' }), true);
  assert.equal(shouldFlagForHumanReview({ verdict: 'REFUTED', providerStatus: 'connected' }), false);
});
