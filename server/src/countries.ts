import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import type { Difficulty, Pool, Region } from '@flag/shared';
import { normalize } from './guess.js';

const require = createRequire(import.meta.url);

interface RawCountry {
  cca2: string;
  name: { common: string; official: string };
  altSpellings: string[];
  region: string;
  independent: boolean | null;
}

export interface Country {
  code: string; // lowercase ISO alpha-2, also the flag-icons file name
  name: string; // display answer
  region: string;
  sovereign: boolean;
  svgPath: string;
  accepted: Set<string>; // normalized accepted answers
}

// Partially recognised / disputed states that most players expect in a "countries" game.
const EXTRA_SOVEREIGN = new Set(['xk', 'ps', 'tw']);

// Common names people actually type that the dataset doesn't list.
const EXTRA_ALIASES: Record<string, string[]> = {
  tr: ['Turkey'],
  cz: ['Czech Republic', 'Czech'],
  mm: ['Burma'],
  sz: ['Swaziland'],
  cv: ['Cabo Verde'],
  tl: ['East Timor'],
  mk: ['Macedonia'],
  nl: ['Holland'],
  gb: ['Britain', 'England'],
  us: ['America', 'United States of America'],
  in: ['Bharat', 'Hindustan'],
  cd: ['Congo Kinshasa', 'Democratic Republic of the Congo'],
  cg: ['Congo Brazzaville', 'Congo Republic'],
  kr: ['Korea'],
  va: ['Holy See'],
  ru: ['Russian Federation'],
  ir: ['Persia'],
  ci: ['Cote dIvoire'],
  ps: ['Palestine'],
  fm: ['Micronesia'],
  la: ['Laos'],
  sy: ['Syria'],
  vn: ['Viet Nam'],
  bo: ['Bolivia'],
  ve: ['Venezuela'],
  tz: ['Tanzania'],
  md: ['Moldova'],
};

function flagDir(): string {
  const pkg = require.resolve('flag-icons/package.json');
  return path.join(path.dirname(pkg), 'flags', '4x3');
}

function build(): Country[] {
  const raw = require('world-countries') as RawCountry[];
  const dir = flagDir();
  const out: Country[] = [];
  const problems: string[] = [];

  for (const c of raw) {
    const code = c.cca2.toLowerCase();
    const svgPath = path.join(dir, `${code}.svg`);
    if (!fs.existsSync(svgPath)) {
      problems.push(`${c.cca2} ${c.name.common}: missing flag svg`);
      continue;
    }
    const names = [c.name.common, c.name.official, ...c.altSpellings, ...(EXTRA_ALIASES[code] ?? [])];
    const accepted = new Set<string>();
    for (const n of names) {
      const norm = normalize(n);
      // skip 2-letter ISO codes (too cheap) and non-latin spellings that normalize to nothing
      if (norm.length >= 3 || ['uk', 'us'].includes(norm)) accepted.add(norm);
    }
    out.push({
      code,
      name: c.name.common,
      region: c.region,
      sovereign: c.independent === true || EXTRA_SOVEREIGN.has(code),
      svgPath,
      accepted,
    });
  }

  if (problems.length) console.warn('[countries] skipped:', problems);
  return out;
}

export const COUNTRIES: Country[] = build();
export const FLAG_DIR = flagDir();

/** Public list for the "where are you from?" picker (all 250, sorted by name). */
export const COUNTRY_OPTIONS = COUNTRIES.map((c) => ({ code: c.code, name: c.name })).sort((a, b) =>
  a.name.localeCompare(b.name, 'en'),
);
export const COUNTRY_BY_CODE = new Map(COUNTRIES.map((c) => [c.code, c]));

// Levels. Easy = flags most people recognise, Medium = known-ish countries, Hard = everything else.
const WELL_KNOWN = new Set(
  (
    'us gb ca mx br ar cl co pe ve cu jm fr de it es pt nl be ch at se no dk fi ie is pl gr tr ru ua cz hu hr ' +
    'cn jp kr kp in pk bd np lk id th vn my sg ph sa ae il ir iq af qa ' +
    'eg za ng ke ma et gh dz tn au nz'
  ).split(' '),
);
const MEDIUM = new Set(
  (
    'ro bg rs si sk ee lv lt by ba al mk me lu mt cy md ' +
    'kz uz mn kh la mm kw om bh jo lb sy ye ge am az bt mv ' +
    'sn ci cm ug tz zw zm rw sd ly so ' +
    'bo py uy ec cr pa do ht tt bs fj pg'
  ).split(' '),
);

export const levelOf = (code: string): 'easy' | 'medium' | 'hard' =>
  WELL_KNOWN.has(code) ? 'easy' : MEDIUM.has(code) ? 'medium' : 'hard';

export function filterCountries(pool: Pool, region: Region, difficulty: Difficulty = 'mixed'): Country[] {
  return COUNTRIES.filter(
    (c) =>
      (pool === 'all' || c.sovereign) &&
      (region === 'all' || c.region === region) &&
      (difficulty === 'mixed' || levelOf(c.code) === difficulty),
  );
}

/** Daily challenge picks its 3 harder flags from medium + hard (unchanged from before levels existed). */
export const notWellKnown = (list: Country[]) => list.filter((c) => !WELL_KNOWN.has(c.code));

export function filterForSettings(s: { pool: Pool; region: Region; difficulty: Difficulty }): Country[] {
  const list = filterCountries(s.pool, s.region, s.difficulty);
  // never leave a game with nothing to play
  return list.length ? list : filterCountries(s.pool, s.region);
}

for (const [name, set] of [['WELL_KNOWN', WELL_KNOWN], ['MEDIUM', MEDIUM]] as const) {
  const bad = [...set].filter((c) => !COUNTRY_BY_CODE.get(c)?.sovereign);
  if (bad.length) console.warn(`[countries] ${name} contains unknown/non-sovereign codes: ${bad.join(' ')}`);
}
