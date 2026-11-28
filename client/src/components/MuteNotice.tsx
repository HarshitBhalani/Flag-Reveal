import { useEffect, useState } from 'react';

/** Shown under the chat input while the server has this player's chat muted for spam. */
export function MuteNotice({ until, guessesCount }: { until: number; guessesCount: boolean }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (until <= Date.now()) return;
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, [until]);
  const secs = Math.ceil((until - now) / 1000);
  if (secs <= 0) return null;
  return (
    <div className="mute-notice" role="status">
      Spam detected: chat muted for {secs}s.{guessesCount ? ' Your guesses still count.' : ''}
    </div>
  );
}
