// Lightweight chat/name moderation. Not perfect (no filter is), but it stops the obvious stuff
// in public rooms. Covers English + common romanised Hindi abuse.

// Matched anywhere inside a word. Careful: a root here also hits innocent words/names containing it
// ("harshit" contains "shit", "grandiose" contains "randi"), so ambiguous roots go in WHOLE instead.
const SUBSTRING = [
  'fuck', 'bitch', 'asshole', 'bastard', 'pussy', 'whore', 'nigger', 'nigga',
  'faggot', 'dickhead', 'motherfuck',
  'madarchod', 'maderchod', 'behenchod', 'bhenchod', 'benchod', 'chutiya', 'chutia', 'bhosdi',
  'bhosad', 'gaandu', 'lavda', 'lawda', 'jhaatu', 'chodu',
];
// Matched only as a whole word (short / ambiguous / appears inside real names).
const WHOLE = [
  'shit', 'shits', 'shitty', 'shite', 'shithead', 'shitter', 'shitshow', 'bullshit', 'horseshit', 'batshit',
  'apeshit', 'dipshit', 'slut', 'sluts', 'slutty', 'retard', 'retards', 'retarded',
  'randi', 'randiya', 'randwa', 'loda', 'lode', 'lauda', 'gandu', 'choot', 'harami',
  'cunt', 'cunts', 'dick', 'cock', 'fag', 'tits', 'lund', 'bc', 'mc', 'bsdk', 'mkc', 'bkl', 'chod', 'gand',
];

const LEET: Record<string, string> = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '@': 'a', $: 's', '!': 'i' };

function simplify(word: string): string {
  return word
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[013457@$!]/g, (c) => LEET[c] ?? c)
    .replace(/[^a-z]/g, '')
    .replace(/(.)\1{2,}/g, '$1$1'); // fuuuuck → fuuck
}

function isBad(word: string): boolean {
  const s = simplify(word);
  if (!s) return false;
  const squeezed = s.replace(/(.)\1+/g, '$1'); // fuuck → fuck
  if (WHOLE.includes(s) || WHOLE.includes(squeezed)) return true;
  return SUBSTRING.some((b) => s.includes(b) || squeezed.includes(b));
}

/** Replace offensive words with asterisks, keep the rest of the message. */
export function cleanText(text: string): { text: string; flagged: boolean } {
  let flagged = false;
  const out = text.replace(/\S+/g, (w) => {
    if (!isBad(w)) return w;
    flagged = true;
    return '*'.repeat(Math.min(w.length, 6));
  });
  // also catch "f u c k" style spacing: only when the message is mostly single characters,
  // so normal sentences can't accidentally form a bad word across word boundaries
  const tokens = text.trim().split(/\s+/);
  if (!flagged && tokens.length >= 3 && tokens.filter((t) => t.length === 1).length >= tokens.length - 1) {
    if (isBad(tokens.join(''))) return { text: '*'.repeat(Math.min(text.length, 12)), flagged: true };
  }
  return { text: out, flagged };
}

export function isOffensiveName(name: string): boolean {
  if (name.split(/\s+/).some(isBad)) return true;
  const joined = simplify(name);
  return SUBSTRING.some((b) => joined.includes(b));
}
