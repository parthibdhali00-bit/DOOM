export const VERDICTS = new Set(['SUPPORTED', 'REFUTED', 'MIXED', 'UNVERIFIED']);

export function normalizeVerdict(value = '') {
  const normalized = String(value || '').trim().toUpperCase().replace(/[\s-]+/g, '_');
  return VERDICTS.has(normalized) ? normalized : 'UNVERIFIED';
}

export function normalizedRatingVerdict(rating = '') {
  const value = String(rating).toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!value) return 'UNVERIFIED';
  if (/\b(half true|mixed|mixture|partly true|partially true|some truth|mostly true and false|misleading)\b/.test(value)) return 'MIXED';
  if (/\bnot (correct|accurate|verified)\b/.test(value)) return 'REFUTED';
  if (/\b(not true|false|fake|incorrect|pants on fire|mostly false|inaccurate|wrong|baseless)\b/.test(value)) return 'REFUTED';
  if (/\b(true|correct|accurate|verified|mostly true)\b/.test(value)) return 'SUPPORTED';
  return 'UNVERIFIED';
}

export function deriveReviewVerdict(reviews = []) {
  const votes = reviews.map(item => normalizeVerdict(item.normalizedVerdict));
  if (!votes.length || votes.every(v => v === 'UNVERIFIED')) return 'UNVERIFIED';
  if (votes.includes('MIXED') || (votes.includes('SUPPORTED') && votes.includes('REFUTED'))) return 'MIXED';
  if (votes.every(v => v === 'SUPPORTED')) return 'SUPPORTED';
  if (votes.every(v => v === 'REFUTED')) return 'REFUTED';
  return 'UNVERIFIED';
}

export function deriveOverallVerdict(claims = []) {
  const votes = claims.map(claim => normalizeVerdict(claim.verdict));
  if (!votes.length || votes.every(v => v === 'UNVERIFIED')) return 'UNVERIFIED';
  if (votes.includes('MIXED') || (votes.includes('SUPPORTED') && votes.includes('REFUTED'))) return 'MIXED';
  if (votes.every(v => v === 'SUPPORTED')) return 'SUPPORTED';
  if (votes.every(v => v === 'REFUTED')) return 'REFUTED';
  // A mixture of assessed and unassessed claims is not enough to label the
  // whole article true or false. Keep it unverified unless evidence conflicts.
  return 'UNVERIFIED';
}
