import { useEffect, useState } from 'react';
import type { Round } from '../useGame';
import { play } from '../sfx';

export function useRemaining(round: Round | null, running: boolean) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => setNow(Date.now()), 200);
    return () => clearInterval(t);
  }, [running]);
  if (!round) return 0;
  return Math.max(0, round.endsAt - (now + round.clockOffset));
}

const R = 21;
const C = 2 * Math.PI * R;

/** Round stopwatch: ring drains as time runs out. */
export function Timer({ round, running, quiet }: { round: Round | null; running: boolean; quiet?: boolean }) {
  const remaining = useRemaining(round, running);
  const secs = Math.ceil(remaining / 1000);
  const frac = round && running ? remaining / round.duration : 0;
  const urgent = running && secs <= 10;

  useEffect(() => {
    if (running && !quiet && secs > 0 && secs <= 5) play('tick');
  }, [secs, running, quiet]);

  return (
    <div className={`clock ${urgent ? 'urgent' : ''}`} role="timer" aria-label={`${secs} seconds left`}>
      <svg viewBox="0 0 56 60" width="56" height="60" aria-hidden>
        <rect x="23" y="1" width="10" height="7" rx="2" fill="var(--ink)" />
        <circle cx="28" cy="33" r="25" fill="var(--paper)" stroke="var(--ink)" strokeWidth="4" />
        <circle
          cx="28"
          cy="33"
          r={R}
          fill="none"
          stroke={urgent ? 'var(--red)' : 'var(--sun)'}
          strokeWidth="7"
          strokeDasharray={C}
          strokeDashoffset={C * (1 - frac)}
          transform="rotate(-90 28 33)"
          style={{ transition: 'stroke-dashoffset .2s linear' }}
        />
      </svg>
      <span className="clock-num">{running ? secs : '–'}</span>
    </div>
  );
}
