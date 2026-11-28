import type { GuessOutcome } from '@flag/shared';

/** Lowercase, strip accents, drop everything that isn't a letter or digit. */
export function normalize(s: string): string {
  return s
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '');
}

/** Optimal-string-alignment distance: like Levenshtein, but a swap of two adjacent letters ("indai") costs 1. */
export function editDistance(a: string, b: string): number {
  if (a === b) return 0;
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) =>
    Array.from({ length: b.length + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)),
  );
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      }
    }
  }
  return d[a.length][b.length];
}

export function checkGuess(text: string, accepted: Set<string>): GuessOutcome {
  const g = normalize(text);
  if (!g) return 'wrong';
  if (accepted.has(g)) return 'correct';
  for (const a of accepted) {
    if (a.length < 4) continue;
    // 1 typo normally, 2 only for long names; keeps e.g. "north korea" from being "close" to "south korea"
    const allowed = a.length >= 12 ? 2 : 1;
    if (Math.abs(a.length - g.length) <= allowed && editDistance(g, a) <= allowed) return 'close';
  }
  return 'wrong';
}

/** Does a free-text chat message contain the answer (so we must not broadcast it)? */
export function leaksAnswer(text: string, accepted: Set<string>): boolean {
  const g = normalize(text);
  if (!g) return false;
  for (const a of accepted) {
    if (a.length >= 4 && g.includes(a)) return true;
  }
  return checkGuess(text, accepted) !== 'wrong';
}
