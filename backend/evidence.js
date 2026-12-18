function normalizeMatchText(value) {
  return String(value || '').normalize('NFKC').toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

/**
 * Build per-claim citations only from grounding supports mapped by Gemini or
 * ClaimReview results that match the actual fact-check query. Do not attach an
 * entire article's source list to every extracted claim.
 */
export function claimSpecificCitations({ claim = {}, query = '', evidence = [] } = {}) {
  const evidenceById = new Map(evidence.map(item => [item.evidenceId, item]));
  const ids = new Set(Array.isArray(claim.groundingEvidenceIds) ? claim.groundingEvidenceIds : []);
  const claimText = normalizeMatchText(claim.claimText);
  const queryText = normalizeMatchText(query);
  const queryMatchesClaim = claimText.length >= 12 && queryText.length >= 12 &&
    (claimText.includes(queryText) || queryText.includes(claimText));

  if (queryMatchesClaim) {
    for (const item of evidence) {
      if (item.sourceType === 'google_fact_check') ids.add(item.evidenceId);
    }
  }

  return [...ids].map(evidenceId => evidenceById.get(evidenceId)).filter(Boolean).map(item => ({
    evidenceId: item.evidenceId,
    stance: item.sourceType === 'google_fact_check'
      ? String(item.normalizedVerdict || 'unverified').toLowerCase()
      : 'context'
  }));
}
