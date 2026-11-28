import { editDistance, normalize } from './guess.js';

/**
 * Chat spam detection that leaves genuine fast guessers alone.
 *
 * Every message adds "pressure"; pressure leaks away over time (1 point per DECAY_MS).
 *   distinct guess during a round   +0.5   (racing players type fast; that's fine)
 *   normal chat message             +1
 *   repeat / near-repeat (15s)      +2.5   ("s", "s", "s" or "hello", "helo")
 *   junk ("ssss", "asasas")         +1.5
 *   server rate-limit hit           +2     (client bypassing the UI throttle)
 * WARN → private heads-up. MUTE → chat muted (30s, doubling for repeat offenders, max 5 min).
 * A human typing two different real guesses per second would need ~30s non-stop to get muted;
 * someone mashing the same thing gets muted in a couple of seconds.
 */
export const SPAM = {
  DECAY_MS: 1500,
  WARN: 6,
  MUTE: 10,
  BASE_MUTE_MS: 30_000,
  MAX_MUTE_MS: 5 * 60_000,
  REPEAT_WINDOW_MS: 15_000,
  DUP_HIDE_MS: 4_000, // exact duplicates this close together are never re-broadcast
  FORGIVE_MS: 10 * 60_000, // strikes reset after this long without trouble
};

export interface SpamState {
  score: number;
  lastAt: number;
  recent: { norm: string; at: number }[];
  mutedUntil: number;
  strikes: number;
  warned: boolean;
}

export const newSpamState = (now = Date.now()): SpamState => ({
  score: 0,
  lastAt: now,
  recent: [],
  mutedUntil: 0,
  strikes: 0,
  warned: false,
});

export interface Verdict {
  broadcast: boolean; // may others see this message?
  warn?: boolean; // send a private "slow down" heads-up
  mutedMs?: number; // just got muted for this long
  muted?: boolean; // already muted
}

export function isJunk(text: string): boolean {
  const s = normalize(text);
  if (s.length >= 4 && new Set(s).size <= 2) return true; // "ssss", "asas", "lololol"? (3 letters, allowed)
  return /(.)\1{4,}/.test(s); // "heyyyyyy"
}

function decay(st: SpamState, now: number) {
  st.score = Math.max(0, st.score - (now - st.lastAt) / SPAM.DECAY_MS);
  st.lastAt = now;
  st.recent = st.recent.filter((r) => now - r.at < SPAM.REPEAT_WINDOW_MS);
  if (st.strikes > 0 && st.mutedUntil > 0 && now - st.mutedUntil > SPAM.FORGIVE_MS) st.strikes = 0;
}

function evaluate(st: SpamState, now: number, hideAnyway: boolean): Verdict {
  if (st.score >= SPAM.MUTE) {
    const ms = Math.min(SPAM.MAX_MUTE_MS, SPAM.BASE_MUTE_MS * 2 ** st.strikes);
    st.strikes++;
    st.mutedUntil = now + ms;
    st.score = 0;
    st.warned = false;
    return { broadcast: false, mutedMs: ms };
  }
  let warn = false;
  if (st.score >= SPAM.WARN && !st.warned) {
    st.warned = true;
    warn = true;
  } else if (st.score < SPAM.WARN / 2) {
    st.warned = false;
  }
  return { broadcast: !hideAnyway, warn };
}

export function assess(st: SpamState, text: string, opts: { isGuess: boolean }, now = Date.now()): Verdict {
  decay(st, now);
  if (now < st.mutedUntil) return { broadcast: false, muted: true };

  const norm = normalize(text) || text.trim().toLowerCase();
  const exactRecent = st.recent.some((r) => r.norm === norm && now - r.at < SPAM.DUP_HIDE_MS);
  // Guesses: only exact repeats count (iran/iraq, niger/nigeria are legit consecutive guesses).
  // Chat: near-repeats count too ("hello", "helo", "helloo").
  const repeat = st.recent.some(
    (r) =>
      r.norm === norm ||
      (!opts.isGuess && norm.length >= 4 && r.norm.length >= 4 && editDistance(r.norm, norm) <= 1),
  );

  let weight = opts.isGuess ? 0.5 : 1;
  if (repeat) weight += 2.5;
  if (isJunk(text)) weight += 1.5;
  st.score += weight;
  st.recent.push({ norm, at: now });
  if (st.recent.length > 6) st.recent.shift();

  return evaluate(st, now, exactRecent);
}

/** Extra pressure from outside the message itself (e.g. hammering past the rate limit). */
export function penalize(st: SpamState, points: number, now = Date.now()): Verdict {
  decay(st, now);
  if (now < st.mutedUntil) return { broadcast: false, muted: true };
  st.score += points;
  return evaluate(st, now, false);
}
