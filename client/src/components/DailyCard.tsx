import { useEffect, useState } from 'react';
import type { DailyBoard } from '@flag/shared';
import { socket } from '../socket';
import { Icon } from './Icon';
import { DailyBoardList } from './DailyBoardList';

export function useDailyBoard(connected: boolean, refreshKey: unknown = null) {
  const [board, setBoard] = useState<DailyBoard | null>(null);
  useEffect(() => {
    if (!connected) return;
    let alive = true;
    socket.emit('daily:board', (res) => alive && res.ok && res.data && setBoard(res.data));
    return () => {
      alive = false;
    };
  }, [connected, refreshKey]);
  return board;
}

export function formatCountdown(ms: number) {
  const h = Math.floor(ms / 3600_000);
  const m = Math.floor((ms % 3600_000) / 60_000);
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

export function DailyCard({ connected, onPlay, busy }: { connected: boolean; onPlay: () => void; busy: boolean }) {
  const board = useDailyBoard(connected);
  const mine = board?.mine;
  return (
    <section className="panel daily">
      <div className="daily-head">
        <span className="daily-badge">
          <Icon name="calendar" size={26} />
        </span>
        <div className="daily-title">
          <h2 className="panel-title">Daily Challenge</h2>
          <span className="hint-line">
            5 flags · same for everyone · one try
            {board && ` · new flags in ${formatCountdown(board.resetsInMs)}`}
          </span>
        </div>
        {mine ? (
          <div className="daily-done">
            <span className="label">Your score</span>
            <b>{mine.score}</b>
            <span className="hint-line">
              #{mine.rank} of {board!.players}
            </span>
          </div>
        ) : (
          <button className="btn sun" disabled={!connected || busy} onClick={onPlay}>
            <Icon name="play" size={20} /> Play today
          </button>
        )}
      </div>
      {board && <DailyBoardList entries={board.top.slice(0, 5)} mine={mine} />}
      {board && board.players > 5 && <p className="hint-line">{board.players} players today</p>}
    </section>
  );
}
