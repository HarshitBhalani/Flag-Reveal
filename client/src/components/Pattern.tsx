/** Renders the answer as letter tiles grouped by word: "_____ ______". */
export function Pattern({ pattern, answer }: { pattern: string; answer?: string | null }) {
  const shown = answer ?? pattern;
  if (!shown) return <div className="pattern empty">Waiting for the next flag…</div>;
  const isLetter = (c: string) => c === '_' || /\p{L}|\p{N}/u.test(c);
  const words = shown.split(' ');
  const counts = pattern.split(' ').map((w) => [...w].filter(isLetter).length);
  const total = counts.reduce((a, b) => a + b, 0);
  return (
    <div className={`pattern ${answer ? 'solved' : ''}`} aria-label={answer ? answer : `${total} letters`}>
      {words.map((w, i) => (
        <span className="word" key={i}>
          {[...w].map((ch, j) =>
            ch === '_' ? (
              <span className="tile" key={j} />
            ) : /\p{L}|\p{N}/u.test(ch) ? (
              <span className="tile filled" key={j} style={{ animationDelay: `${j * 30}ms` }}>
                {ch.toUpperCase()}
              </span>
            ) : (
              <span className="punct" key={j}>
                {ch}
              </span>
            ),
          )}
          {counts[i] > 0 && <span className="count">{counts[i]}</span>}
        </span>
      ))}
    </div>
  );
}
