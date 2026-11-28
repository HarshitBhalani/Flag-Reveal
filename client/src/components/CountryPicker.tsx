import { useEffect, useMemo, useRef, useState } from 'react';
import type { CountryOption } from '@flag/shared';
import { fold, suggestedCountry, useCountries } from '../countries';
import { Avatar } from './Avatar';
import { Icon } from './Icon';

/**
 * "Where are you from?" — the chosen flag is pinned to the player's avatar.
 * Purely cosmetic and optional: skipping is always possible.
 */
export function CountryPicker({
  value,
  avatar,
  firstTime,
  onPick,
  onClose,
}: {
  value: string;
  avatar: string;
  firstTime: boolean;
  onPick: (code: string) => void;
  onClose: () => void;
}) {
  const { list, error } = useCountries();
  const [q, setQ] = useState('');
  const [hover, setHover] = useState<string>(value);
  const inputRef = useRef<HTMLInputElement>(null);
  const suggested = useMemo(() => suggestedCountry(), []);

  useEffect(() => {
    inputRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const filtered = useMemo(() => {
    if (!list) return [];
    const f = fold(q.trim());
    const hits = f ? list.filter((c) => fold(c.name).includes(f) || c.code === f) : list;
    // starts-with matches first, so typing "in" shows India before "Argentina"
    return f ? [...hits].sort((a, b) => Number(!fold(a.name).startsWith(f)) - Number(!fold(b.name).startsWith(f))) : hits;
  }, [list, q]);

  const suggestion: CountryOption | undefined = suggested ? list?.find((c) => c.code === suggested) : undefined;
  const preview = hover || value;

  return (
    <div className="modal-bg" onClick={onClose}>
      <div
        className="panel modal picker"
        role="dialog"
        aria-modal="true"
        aria-labelledby="picker-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="picker-head">
          <Avatar code={avatar} size={72} country={preview} />
          <div>
            <h2 id="picker-title" className="panel-title">
              Where are you from?
            </h2>
            <p className="hint-line">Your flag shows up on your avatar for everyone in the game.</p>
          </div>
        </div>

        <input
          ref={inputRef}
          className="input"
          placeholder="Search countries…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && filtered[0]) onPick(filtered[0].code);
          }}
          aria-label="Search countries"
        />

        {suggestion && !q && (
          <button className={`country-row suggested ${value === suggestion.code ? 'on' : ''}`} onClick={() => onPick(suggestion.code)}>
            <img src={`/flags/${suggestion.code}.svg`} alt="" />
            <span>{suggestion.name}</span>
            <span className="tag tag-sun">Suggested</span>
          </button>
        )}

        <div className="country-grid" onMouseLeave={() => setHover(value)}>
          {error && <p className="hint-line">Couldn't load the country list. Check your connection and reopen this.</p>}
          {!list && !error && <p className="hint-line">Loading…</p>}
          {list && filtered.length === 0 && <p className="hint-line">No country matches "{q}".</p>}
          {filtered.map((c) => (
            <button
              key={c.code}
              className={`country-row ${value === c.code ? 'on' : ''}`}
              onMouseEnter={() => setHover(c.code)}
              onFocus={() => setHover(c.code)}
              onClick={() => onPick(c.code)}
            >
              <img src={`/flags/${c.code}.svg`} alt="" loading="lazy" />
              <span>{c.name}</span>
              {value === c.code && <Icon name="check" size={18} />}
            </button>
          ))}
        </div>

        <div className="btn-row">
          {value && (
            <button className="btn" onClick={() => onPick('')}>
              Remove flag
            </button>
          )}
          <button className="btn" onClick={onClose}>
            {firstTime ? 'Skip for now' : 'Close'}
          </button>
        </div>
      </div>
    </div>
  );
}
