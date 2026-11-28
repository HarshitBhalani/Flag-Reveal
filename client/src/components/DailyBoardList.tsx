import type { DailyEntry } from '@flag/shared';
import { Avatar } from './Avatar';

export function DailyBoardList({ entries, mine }: { entries: DailyEntry[]; mine?: DailyEntry | null }) {
  if (entries.length === 0) return <p className="hint-line">No scores yet today. Be the first!</p>;
  const meShown = entries.some((e) => e.me);
  return (
    <ol className="board">
      {entries.map((e) => (
        <li key={`${e.rank}-${e.name}`} className={e.me ? 'me' : ''}>
          <span className={`b-rank r${e.rank}`}>{e.rank}</span>
          <Avatar code={e.avatar} size={28} country={e.country} />
          <span className="b-name">{e.name}</span>
          <span className="b-flags">{e.correct}/5</span>
          <b className="b-score">{e.score}</b>
        </li>
      ))}
      {mine && !meShown && (
        <li className="me gap">
          <span className="b-rank">{mine.rank}</span>
          <Avatar code={mine.avatar} size={28} country={mine.country} />
          <span className="b-name">{mine.name}</span>
          <span className="b-flags">{mine.correct}/5</span>
          <b className="b-score">{mine.score}</b>
        </li>
      )}
    </ol>
  );
}
