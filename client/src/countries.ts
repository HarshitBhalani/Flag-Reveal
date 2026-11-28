import { useEffect, useState } from 'react';
import type { CountryOption } from '@flag/shared';

// Fetched once per page load and shared by every component that needs it.
let cache: Promise<CountryOption[]> | null = null;

export function loadCountries(): Promise<CountryOption[]> {
  cache ??= fetch('/api/countries')
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
    .catch((e) => {
      cache = null; // allow a retry later
      throw e;
    });
  return cache;
}

export function useCountries() {
  const [list, setList] = useState<CountryOption[] | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    let alive = true;
    loadCountries()
      .then((l) => alive && setList(l))
      .catch(() => alive && setError(true));
    return () => {
      alive = false;
    };
  }, []);
  return { list, error };
}

/** Guess the player's country from the browser locale ("en-IN" → "in"). Only a suggestion. */
export function suggestedCountry(): string | null {
  const langs = typeof navigator !== 'undefined' ? [...(navigator.languages ?? []), navigator.language] : [];
  for (const l of langs) {
    const m = /^[a-z]{2,3}[-_]([A-Za-z]{2})\b/.exec(l ?? '');
    if (m) return m[1].toLowerCase();
  }
  return null;
}

/** Accent/case-insensitive match so "cote" finds Côte d'Ivoire and "turk" finds Türkiye. */
export const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase();
