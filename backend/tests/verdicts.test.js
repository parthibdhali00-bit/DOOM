import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizedRatingVerdict, deriveReviewVerdict, deriveOverallVerdict } from '../verdicts.js';

test('publisher ratings normalize to the four supported verdicts', () => {
  assert.equal(normalizedRatingVerdict('True'), 'SUPPORTED');
  assert.equal(normalizedRatingVerdict('Mostly False'), 'REFUTED');
  assert.equal(normalizedRatingVerdict('Half True'), 'MIXED');
  assert.equal(normalizedRatingVerdict('Not Rated'), 'UNVERIFIED');
});

test('review aggregation does not turn missing reviews into a false result', () => {
  assert.equal(deriveReviewVerdict([]), 'UNVERIFIED');
  assert.equal(deriveReviewVerdict([{ normalizedVerdict: 'SUPPORTED' }]), 'SUPPORTED');
  assert.equal(deriveReviewVerdict([{ normalizedVerdict: 'SUPPORTED' }, { normalizedVerdict: 'REFUTED' }]), 'MIXED');
});

test('article aggregation handles mixed evidence cautiously', () => {
  assert.equal(deriveOverallVerdict([]), 'UNVERIFIED');
  assert.equal(deriveOverallVerdict([{ verdict: 'SUPPORTED' }, { verdict: 'SUPPORTED' }]), 'SUPPORTED');
  assert.equal(deriveOverallVerdict([{ verdict: 'REFUTED' }]), 'REFUTED');
  assert.equal(deriveOverallVerdict([{ verdict: 'SUPPORTED' }, { verdict: 'REFUTED' }]), 'MIXED');
  assert.equal(deriveOverallVerdict([{ verdict: 'SUPPORTED' }, { verdict: 'UNVERIFIED' }]), 'UNVERIFIED');
});
