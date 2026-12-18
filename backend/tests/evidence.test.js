import test from 'node:test';
import assert from 'node:assert/strict';
import { claimSpecificCitations } from '../evidence.js';

const evidence = [
  { evidenceId: 'gs-1', sourceType: 'gemini_google_search', normalizedVerdict: 'CONTEXT' },
  { evidenceId: 'fc-1', sourceType: 'google_fact_check', normalizedVerdict: 'REFUTED' },
  { evidenceId: 'fc-2', sourceType: 'google_fact_check', normalizedVerdict: 'SUPPORTED' }
];

test('claim citations use only grounding IDs explicitly mapped to the claim', () => {
  const citations = claimSpecificCitations({
    claim: { claimText: 'An unrelated claim', groundingEvidenceIds: ['gs-1'] },
    query: 'Some different request that does not match.', evidence
  });
  assert.deepEqual(citations, [{ evidenceId: 'gs-1', stance: 'context' }]);
});

test('fact-check citations are not attached to unrelated extracted claims', () => {
  const citations = claimSpecificCitations({
    claim: { claimText: 'The moon is made of cheese.' },
    query: 'India is a country.', evidence
  });
  assert.deepEqual(citations, []);
});

test('matching fact-check query can support a matching claim only', () => {
  const citations = claimSpecificCitations({
    claim: { claimText: 'India is a country.' },
    query: 'India is a country.', evidence
  });
  assert.deepEqual(citations, [
    { evidenceId: 'fc-1', stance: 'refuted' },
    { evidenceId: 'fc-2', stance: 'supported' }
  ]);
});
