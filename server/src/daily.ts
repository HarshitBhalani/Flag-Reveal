import type { DailyBoard, DailyEntry } from '@flag/shared';
import { filterCountries, notWellKnown, type Country } from './countries.js';
import { dailyCount, dailyRank, dailyRow, dailyTop } from './db.js';
import { deriveKey } from './identity.js';

export const dayKey = (d = new Date()) => d.toISOString().slice(0, 10); // UTC

export function msUntilReset(now = new Date()): number {
  const next = new Date(now);
  next.setUTCHours(24, 0, 0, 0);
  return next.getTime() - now.getTime();
}

/** Small deterministic PRNG so a seed always produces the same sequence. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface DailyPlan {
  day: string;
  countries: Country[];
  /** per-round RNG so the zoom/offset of each flag is identical for every player */
  roundRng: (round: number) => () => number;
}

const cache = new Map<string, DailyPlan>();

/**
 * Today's 5 flags: 2 well-known then 3 harder ones.
 * Seeded from the server secret, so reading the source code doesn't reveal tomorrow's flags.
 */
export function dailyPlan(day = dayKey()): DailyPlan {
  const hit = cache.get(day);
  if (hit) return hit;
  const key = deriveKey(`daily:${day}`);
  const rng = mulberry32(key.readUInt32LE(0));
  const pick = (list: Country[], n: number) => {
    const pool = [...list].sort((a, b) => a.code.localeCompare(b.code)); // stable order before shuffling
    const out: Country[] = [];
    while (out.length < n && pool.length) out.push(pool.splice(Math.floor(rng() * pool.length), 1)[0]);
    return out;
  };
  const countries = [...pick(filterCountries('countries', 'all', 'easy'), 2), ...pick(notWellKnown(filterCountries('countries', 'all')), 3)];
  const plan: DailyPlan = {
    day,
    countries,
    roundRng: (round) => mulberry32(key.readUInt32LE(4) ^ Math.imul(round + 1, 0x9e3779b1)),
  };
  cache.clear(); // only ever need today's plan
  cache.set(day, plan);
  return plan;
}

export function buildBoard(playerId: string, limit = 10): DailyBoard {
  const day = dayKey();
  const rows = dailyTop(day, limit);
  // equal scores share a rank (1, 1, 3); the list order still shows who got there first
  const ranks = rows.map((r, i) => (i > 0 && r.score === rows[i - 1].score ? -1 : i + 1));
  for (let i = 1; i < ranks.length; i++) if (ranks[i] === -1) ranks[i] = ranks[i - 1];
  const top: DailyEntry[] = rows.map((r, i) => ({
    rank: ranks[i],
    name: r.name,
    avatar: r.avatar,
    country: r.country ?? '',
    score: r.score,
    correct: r.correct,
    me: r.player_id === playerId,
  }));
  const row = dailyRow(day, playerId);
  return {
    day,
    resetsInMs: msUntilReset(),
    players: dailyCount(day),
    top,
    mine: row
      ? {
          rank: dailyRank(day, row),
          name: row.name,
          avatar: row.avatar,
          country: row.country ?? '',
          score: row.score,
          correct: row.correct,
          me: true,
          finished: row.finished === 1,
        }
      : null,
  };
}
