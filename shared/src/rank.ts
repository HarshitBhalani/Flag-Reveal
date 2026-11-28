/**
 * Standard competition ranking ("1224"): equal scores share a rank and the next rank skips.
 * Input must already be sorted by score, highest first.
 */
export function competitionRanks(scores: number[]): number[] {
  const out: number[] = [];
  scores.forEach((s, i) => out.push(i > 0 && s === scores[i - 1] ? out[i - 1] : i + 1));
  return out;
}
