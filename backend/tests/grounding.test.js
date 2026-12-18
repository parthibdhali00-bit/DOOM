import test from 'node:test';
import assert from 'node:assert/strict';
import { verifyWithGemini } from '../gemini.js';
import { normalizedRatingVerdict } from '../verdicts.js';

test('keeps Google grounding redirect sources', async t => {
  t.mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify({ candidates: [{
    content: { parts: [{ text: '{"claims":[]}' }] },
    groundingMetadata: { groundingChunks: [{ web: { uri: 'https://vertexaisearch.cloud.google.com/grounding-api-redirect/x', title: 'who.int' } }] }
  }] })));
  const result = await verifyWithGemini({ text: 'claim', apiKey: 'k' });
  assert.equal(result.sources.length, 1);
});

test('negated ratings are not marked supported', () => {
  for (const rating of ['Not correct', 'Not accurate']) assert.equal(normalizedRatingVerdict(rating), 'REFUTED');
});
