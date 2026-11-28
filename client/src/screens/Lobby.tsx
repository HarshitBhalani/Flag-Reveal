import { useEffect, useRef, useState } from 'react';
import { GUESS_MAX } from '@flag/shared';
import { socket } from '../socket';
import type { GameState } from '../useGame';
import { SettingsForm } from '../components/SettingsForm';
import { PlayerList } from '../components/PlayerList';
import { ChatFeed } from '../components/ChatFeed';
import { Icon } from '../components/Icon';
import { Logo } from '../components/Logo';
import { MuteButton } from '../components/MuteButton';
import { MuteNotice } from '../components/MuteNotice';

export function Lobby({ state, onLeave, onError }: { state: GameState; onLeave: () => void; onError: (m: string) => void }) {
  const room = state.room!;
  const isHost = room.hostId === state.me;
  const [copied, setCopied] = useState(false);
  const [msg, setMsg] = useState('');
  const [now, setNow] = useState(Date.now());
  const offset = useRef(0);
  offset.current = room.serverNow - Date.now();

  useEffect(() => {
    if (!room.autoStartAt) return;
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, [room.autoStartAt]);

  const link = `${location.origin}/?room=${room.code}`;
  const online = room.players.filter((p) => p.connected).length;
  const autoIn = room.autoStartAt ? Math.max(0, Math.ceil((room.autoStartAt - (now + offset.current)) / 1000)) : null;

  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      onError('Could not copy. Share the room code instead');
    }
  }

  function send(e: React.FormEvent) {
    e.preventDefault();
    const text = msg.trim();
    if (!text) return;
    socket.emit('guess:submit', { roundId: 'lobby', text });
    setMsg('');
  }

  return (
    <main className="screen lobby">
      <header className="bar">
        <button className="btn small" onClick={onLeave}>
          <Icon name="back" size={18} /> Leave
        </button>
        <Logo small />
        <div className="bar-end">
          <span className={`tag ${room.isPublic ? 'tag-blue' : ''}`}>
            <Icon name={room.isPublic ? 'globe' : 'lock'} size={16} /> {room.isPublic ? 'Public' : 'Private'}
          </span>
          <MuteButton />
        </div>
      </header>

      <div className="lobby-grid">
        <section className="panel lobby-players">
          <h2 className="panel-title">
            Players <span className="muted">{room.players.length}/{room.maxPlayers}</span>
          </h2>
          <PlayerList room={room} me={state.me} showKick={isHost} />
          {online < 2 && <p className="hint-line">Invite at least one friend to start.</p>}
        </section>

        <section className="lobby-main">
          <div className="panel invite">
            <div>
              <div className="label">Room code</div>
              <div className="room-code">{room.code}</div>
            </div>
            <button className="btn blue" onClick={copy}>
              <Icon name={copied ? 'check' : 'link'} size={20} /> {copied ? 'Copied!' : 'Copy invite link'}
            </button>
          </div>

          <div className="panel">
            <h2 className="panel-title">
              Settings {!isHost && <span className="muted">· host decides</span>}
            </h2>
            <SettingsForm value={room.settings} disabled={!isHost} onChange={(patch) => socket.emit('room:settings', patch)} />
            <p className="hint-line">{room.flagCount} flags match these settings</p>
          </div>

          {isHost ? (
            <button
              className="btn go huge"
              disabled={online < 2}
              onClick={() => socket.emit('room:start', (res) => !res.ok && onError(res.error ?? 'Could not start'))}
            >
              <Icon name="play" size={26} /> {online < 2 ? 'Waiting for players…' : `Start game · ${online} players`}
            </button>
          ) : (
            <div className="waiting">Waiting for the host to start…</div>
          )}
          {autoIn !== null && <div className="waiting">Starting automatically in {autoIn}s</div>}
        </section>

        <section className="panel chat-panel">
          <h2 className="panel-title">Chat</h2>
          <ChatFeed messages={state.chat} empty="Say hi while you wait!" />
          <form className="chat-input" onSubmit={send}>
            <input className="input" value={msg} maxLength={GUESS_MAX} placeholder="Type a message…" onChange={(e) => setMsg(e.target.value)} />
            <button className="btn small blue" aria-label="Send" disabled={!msg.trim()}>
              <Icon name="send" size={18} />
            </button>
          </form>
          <MuteNotice until={state.mutedUntil} guessesCount={false} />
        </section>
      </div>
    </main>
  );
}
