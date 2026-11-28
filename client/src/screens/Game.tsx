import { useEffect, useRef, useState } from 'react';
import { GUESS_MAX, competitionRanks, type GuessOutcome, type RoundResult } from '@flag/shared';
import { socket, storage } from '../socket';
import type { GameState } from '../useGame';
import { FlagCanvas } from '../components/FlagCanvas';
import { Pattern } from '../components/Pattern';
import { Timer } from '../components/Timer';
import { PlayerList } from '../components/PlayerList';
import { ChatFeed } from '../components/ChatFeed';
import { Confetti } from '../components/Confetti';
import { Avatar } from '../components/Avatar';
import { Icon } from '../components/Icon';
import { MuteButton } from '../components/MuteButton';
import { MuteNotice } from '../components/MuteNotice';
import { formatCountdown, useDailyBoard } from '../components/DailyCard';
import { DailyBoardList } from '../components/DailyBoardList';

const isTouch = () => typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;

interface LocalGuess {
  id: number;
  text: string;
  outcome?: GuessOutcome | 'slow';
}

const VERDICT: Record<NonNullable<LocalGuess['outcome']>, string> = {
  correct: 'correct!',
  close: 'so close',
  wrong: 'nope',
  slow: 'too fast',
  locked: 'no guesses left',
};

export function Game({ state, onLeave }: { state: GameState; onLeave: () => void }) {
  const { room, round, roundEnd, gameOver, me } = state;
  const [guess, setGuess] = useState('');
  const [mine, setMine] = useState<LocalGuess[]>([]);
  const guessSeq = useRef(0);
  const lastSent = useRef(0);
  const [shake, setShake] = useState(false);
  const [splash, setSplash] = useState<string | null>(null);
  const [popup, setPopup] = useState<number | null>(null);
  const [streak, setStreak] = useState({ cur: 0, best: 0 });
  const [best, setBest] = useState<{ score: number; isNew: boolean } | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const logRef = useRef<HTMLDivElement>(null);

  const playing = room?.phase === 'playing' && !!round && !roundEnd;
  const canClick = playing && !state.guessed && state.clicksLeft > 0;
  const solo = room?.mode !== 'multi'; // solo + daily share the single-player layout
  const daily = room?.mode === 'daily';
  // refresh the daily leaderboard once the run is over
  const board = useDailyBoard(daily && !!gameOver, gameOver);
  const isHost = room?.hostId === me;

  // new round → reset local log, splash, focus input (not on touch: keyboard would cover the flag)
  useEffect(() => {
    setMine([]);
    setGuess('');
    if (!round) return;
    if (round.round === 1) setStreak({ cur: 0, best: 0 });
    setSplash(`Round ${round.round}`);
    const t = setTimeout(() => setSplash(null), 1300);
    if (!isTouch()) inputRef.current?.focus();
    return () => clearTimeout(t);
  }, [round?.roundId]);

  useEffect(() => {
    if (!state.guessed) return;
    setPopup(state.myPoints);
    const t = setTimeout(() => setPopup(null), 1400);
    return () => clearTimeout(t);
  }, [state.guessed, state.myPoints]);

  useEffect(() => {
    const o = state.lastOutcome;
    if (!o) return;
    setMine((m) => {
      // results arrive in the order guesses were sent → fill the OLDEST pending entry
      const i = m.findIndex((g) => !g.outcome);
      if (i < 0) return m;
      const copy = [...m];
      copy[i] = { ...copy[i], outcome: o.outcome };
      return copy;
    });
    if (o.outcome !== 'correct') {
      setShake(true);
      const t = setTimeout(() => setShake(false), 350);
      return () => clearTimeout(t);
    }
  }, [state.lastOutcome]);

  useEffect(() => {
    logRef.current?.scrollTo({ top: logRef.current.scrollHeight });
  }, [mine]);

  useEffect(() => {
    if (!roundEnd || !solo) return;
    const got = roundEnd.results.find((r) => r.playerId === me)?.guessed ?? false;
    setStreak((s) => {
      const cur = got ? s.cur + 1 : 0;
      return { cur, best: Math.max(s.best, cur) };
    });
  }, [roundEnd?.roundId]);

  useEffect(() => {
    if (!gameOver || room?.mode !== 'solo') return;
    const s = room.settings;
    const key = `flag.best.${s.rounds}.${s.roundTime}.${s.maxClicks}.${s.radius}.${s.pool}.${s.region}.${s.difficulty}`;
    const score = gameOver.find((r) => r.playerId === me)?.total ?? 0;
    const prev = Number(storage.get(key) ?? 0);
    if (score > prev) storage.set(key, String(score));
    setBest({ score: Math.max(prev, score), isNew: score > prev && score > 0 });
  }, [gameOver]);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const text = guess.trim();
    if (!text) return;
    const now = Date.now();
    if (now - lastSent.current < 450) {
      // typing faster than the server accepts: keep the text, just nudge
      setShake(true);
      setTimeout(() => setShake(false), 350);
      return;
    }
    lastSent.current = now;
    const id = ++guessSeq.current;
    const tracked = playing && !state.guessed;
    socket.emit('guess:submit', { roundId: round?.roundId ?? 'none', text }, (res) => {
      if (res.ok) return;
      // dropped by the rate limiter: mark it instead of leaving "…" forever
      if (tracked) setMine((m) => m.map((g) => (g.id === id ? { ...g, outcome: 'slow' } : g)));
      setShake(true);
      setTimeout(() => setShake(false), 350);
    });
    if (tracked) setMine((m) => [...m, { id, text }]);
    setGuess('');
  }

  if (!room) return null;

  const meP = room.players.find((p) => p.id === me);
  const guessedCount = room.players.filter((p) => p.guessed).length;
  const onlineCount = room.players.filter((p) => p.connected).length;
  // with ties, everyone sharing the top score is a winner
  const topScore = gameOver ? Math.max(0, ...gameOver.map((r) => r.total)) : 0;
  const winners = gameOver && topScore > 0 ? gameOver.filter((r) => r.total === topScore) : [];
  const iWon = !solo && winners.some((r) => r.playerId === me);
  const tieWin = iWon && winners.length > 1;
  const outOfGuesses = playing && !state.guessed && state.guessesLeft <= 0;
  const placeholder = state.guessed
    ? solo
      ? 'Nice! Next flag coming…'
      : 'Nice! Chat with the others who got it…'
    : outOfGuesses
      ? solo
        ? 'No guesses left for this flag'
        : 'No guesses left. You can still chat…'
    : playing
      ? 'Type your guess here…'
      : solo
        ? 'Wait for the next flag…'
        : 'Chat…';

  const guessForm = (
    <form className={`guess-form ${shake ? 'shake' : ''}`} onSubmit={submit}>
      <input
        ref={inputRef}
        className="input"
        value={guess}
        maxLength={GUESS_MAX}
        disabled={solo && (!playing || state.guessed || outOfGuesses)}
        placeholder={placeholder}
        onChange={(e) => setGuess(e.target.value)}
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        enterKeyHint="send"
      />
      <button className="btn small go" aria-label="Send guess" disabled={!guess.trim()}>
        <Icon name="send" size={18} />
      </button>
    </form>
  );

  return (
    <main className={`screen game ${solo ? 'is-solo' : ''}`}>
      <header className="bar game-bar">
        <button className="btn small" onClick={onLeave} aria-label="Leave game">
          <Icon name="back" size={18} />
          <span className="hide-sm">Leave</span>
        </button>
        <Timer round={round} running={playing} />
        <div className="round-info">
          <span className="round-num">
            {daily ? 'Daily · Flag ' : 'Round '}
            {Math.max(room.round, 1)}
            <span className="of"> of {room.totalRounds}</span>
          </span>
          {!solo && <span className="room-tag">{room.code}</span>}
        </div>
        <Pattern pattern={state.pattern} answer={roundEnd?.answer ?? null} />
        <MuteButton />
      </header>

      <aside className="panel side-left">
        {solo ? (
          <div className="solo-card">
            {meP && <Avatar code={meP.avatar} size={84} country={meP.country} />}
            <div className="solo-name">{meP?.name}</div>
            <div className="solo-score">{meP?.score ?? 0}</div>
            <div className="label">points</div>
            {streak.cur >= 2 && (
              <div className="streak">
                <Icon name="flame" size={18} /> {streak.cur} in a row
              </div>
            )}
          </div>
        ) : (
          <PlayerList room={room} me={me} showKick={isHost} />
        )}
      </aside>

      <section className="stage">
        <div className="pole" aria-hidden>
          <span className="knob" />
        </div>
        <FlagCanvas
          roundId={round?.roundId ?? null}
          patches={state.patches}
          radius={round?.radius ?? 30}
          enabled={canClick}
          fullFlag={roundEnd?.flagPng ?? null}
          onReveal={(x, y) => round && socket.emit('reveal:click', { roundId: round.roundId, x, y })}
        >
          {splash && (
            <div className="splash">
              <span>{splash}</span>
            </div>
          )}
          {popup !== null && <div className="points-pop">+{popup}</div>}
          {playing && state.clicksLeft === 0 && !state.guessed && <div className="canvas-note">No peeks left. Time to guess!</div>}
          {roundEnd && (
            <div className="ribbon">
              <span className="ribbon-small">The flag was</span>
              <span className="ribbon-answer">{roundEnd.answer}</span>
            </div>
          )}
        </FlagCanvas>

        <div className="stage-foot">
          <div className="peeks" title="Peeks left">
            <Icon name="eye" size={20} />
            {round &&
              Array.from({ length: round.maxClicks }, (_, i) => <span key={i} className={i < state.clicksLeft ? 'pip' : 'pip used'} />)}
          </div>
          {!solo && playing && (
            <span className="tag">
              {guessedCount}/{onlineCount} guessed
            </span>
          )}
          {state.guessed && (
            <span className="tag tag-go">
              <Icon name="check" size={16} /> +{state.myPoints}
            </span>
          )}
          {playing && !state.guessed && state.guessesLeft <= 5 && (
            <span className={`tag ${state.guessesLeft === 0 ? 'tag-red' : 'tag-sun'}`}>
              {state.guessesLeft === 0 ? 'No guesses left' : `${state.guessesLeft} ${state.guessesLeft === 1 ? 'guess' : 'guesses'} left`}
            </span>
          )}
        </div>

        {roundEnd && !solo && (
          <div className="round-chips">
            {[...roundEnd.results]
              .sort((a, b) => b.points - a.points)
              .map((r) => (
                <span key={r.playerId} className={`chip ${r.guessed ? 'got' : 'miss'}`}>
                  <Avatar code={r.avatar} size={22} country={r.country} /> {r.name} <b>{r.guessed ? `+${r.points}` : '0'}</b>
                </span>
              ))}
          </div>
        )}
      </section>

      <aside className="panel side-right">
        {solo ? (
          <div className="feed" ref={logRef}>
            {mine.length === 0 && <div className="feed-empty">Your guesses show up here.</div>}
            {mine.map((g) => (
              <div key={g.id} className={`line guess-${g.outcome ?? 'pending'}`}>
                <span>{g.text}</span>
                <span className="verdict">
                  {g.outcome ? VERDICT[g.outcome] : '…'}
                </span>
              </div>
            ))}
          </div>
        ) : (
          <ChatFeed messages={state.chat} empty="Guesses and chat appear here." />
        )}
        {guessForm}
        {!solo && <MuteNotice until={state.mutedUntil} guessesCount={playing && !state.guessed} />}
      </aside>

      {gameOver && (
        <div className="modal-bg">
          {((solo && best?.isNew) || iWon) && <Confetti />}
          <div className="panel modal">
            <h2 className="modal-title">{tieWin ? "It's a tie!" : iWon ? 'You won!' : daily ? 'Daily done!' : solo ? 'Run complete' : 'Final results'}</h2>
            {daily ? (
              <div className="solo-final">
                {meP && <Avatar code={meP.avatar} size={84} country={meP.country} />}
                <div className="solo-score">{gameOver[0]?.total ?? 0}</div>
                <div className="label">points{board?.mine ? ` · ${board.mine.correct}/5 flags` : ''}</div>
                {board?.mine && (
                  <div className="tag tag-sun">
                    <Icon name="trophy" size={16} /> Rank #{board.mine.rank} of {board.players} today
                  </div>
                )}
                {board && <DailyBoardList entries={board.top.slice(0, 5)} mine={board.mine} />}
                {board && <p className="hint-line">New flags in {formatCountdown(board.resetsInMs)}</p>}
              </div>
            ) : solo ? (
              <div className="solo-final">
                {meP && <Avatar code={meP.avatar} size={96} country={meP.country} />}
                <div className="solo-score">{gameOver[0]?.total ?? 0}</div>
                <div className="label">points</div>
                {best && (
                  <div className={`tag ${best.isNew ? 'tag-sun' : ''}`}>
                    <Icon name="trophy" size={16} /> {best.isNew ? 'New personal best!' : `Best: ${best.score}`}
                  </div>
                )}
                {streak.best >= 2 && <div className="hint-line">Longest streak: {streak.best}</div>}
              </div>
            ) : (
              <Podium results={gameOver} me={me} />
            )}
            {!solo && room.isPublic && <p className="hint-line center">Back to the lobby in a few seconds…</p>}
            <div className="btn-row">
              {isHost && !daily && !(room.isPublic && !solo) && (
                <button className="btn go" onClick={() => socket.emit('game:again')}>
                  <Icon name="play" size={20} /> {solo ? 'Play again' : 'Back to lobby'}
                </button>
              )}
              <button className="btn" onClick={onLeave}>
                Home
              </button>
            </div>
            {!solo && !isHost && !room.isPublic && <p className="hint-line center">Waiting for the host…</p>}
          </div>
        </div>
      )}
    </main>
  );
}

function Podium({ results, me }: { results: RoundResult[]; me: string | null }) {
  const sorted = [...results].sort((a, b) => b.total - a.total);
  const ranks = competitionRanks(sorted.map((r) => r.total));
  const ranked = sorted.map((r, i) => ({ ...r, rank: ranks[i] }));
  const top = ranked.slice(0, 3); // podium: the first three players
  const rest = ranked.slice(3); // everyone else goes in the list below
  const slots = [top[1], top[0], top[2]]; // visual order: 2nd, 1st, 3rd
  const tied = (rank: number) => ranked.filter((r) => r.rank === rank).length > 1;
  return (
    <>
      <div className="podium">
        {slots.map((r, i) =>
          r ? (
            // block height + number come from the RANK, so tied players stand at the same height
            <div key={r.playerId} className={`podium-spot p${Math.min(r.rank, 3)} ${r.playerId === me ? 'me' : ''}`}>
              {r.rank === 1 && r.total > 0 && <Icon name="crown" size={28} className="podium-crown" />}
              <Avatar code={r.avatar} size={r.rank === 1 ? 72 : 56} country={r.country} />
              <div className="podium-name">{r.name}</div>
              <div className="podium-block">
                <span className="podium-place">{r.rank}</span>
                <span className="podium-pts">{r.total} pts</span>
                {tied(r.rank) && <span className="podium-tie">tie</span>}
              </div>
            </div>
          ) : (
            <div key={`empty-${i}`} className="podium-spot empty" />
          ),
        )}
      </div>
      {rest.length > 0 && (
        <ol className="rest">
          {rest.map((r) => (
            <li key={r.playerId} className={r.playerId === me ? 'me' : ''}>
              <span className="rest-rank">{r.rank}</span>
              <Avatar code={r.avatar} size={26} country={r.country} />
              <span className="nm">{r.name}</span>
              {tied(r.rank) && <span className="podium-tie">tie</span>}
              <b>{r.total}</b>
            </li>
          ))}
        </ol>
      )}
    </>
  );
}
