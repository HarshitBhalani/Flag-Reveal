import { competitionRanks, type RoomState } from '@flag/shared';
import { socket } from '../socket';
import { Avatar } from './Avatar';
import { Icon } from './Icon';

export function PlayerList({ room, me, showKick }: { room: RoomState; me: string | null; showKick?: boolean }) {
  const inGame = room.phase !== 'lobby';
  const sorted = inGame ? [...room.players].sort((a, b) => b.score - a.score) : room.players;
  const ranks = competitionRanks(sorted.map((p) => p.score)); // equal scores share a rank
  return (
    <ol className="players">
      {sorted.map((p, i) => (
        <li
          key={p.id}
          className={`player ${p.guessed && room.phase === 'playing' ? 'guessed' : ''} ${p.connected ? '' : 'offline'} ${p.id === me ? 'me' : ''}`}
        >
          {inGame && <span className={`rank r${ranks[i]}`}>#{ranks[i]}</span>}
          <span className="p-avatar">
            <Avatar code={p.avatar} size={40} country={p.country} />
            {p.id === room.hostId && (
              <span className="host-crown" title="Host">
                <Icon name="crown" size={16} />
              </span>
            )}
          </span>
          <span className="p-info">
            <span className="p-name-row">
              <span className="p-name">{p.name}</span>
              {p.id === me && <span className="you">you</span>}
            </span>
            {inGame && <span className="p-score">{p.score} pts</span>}
            {!p.connected && <span className="p-score">reconnecting…</span>}
          </span>
          {p.guessed && room.phase === 'playing' && (
            <span className="p-check" title="Guessed it">
              <Icon name="check" size={16} />
            </span>
          )}
          {room.mode === 'multi' && p.id !== me && (
            <button
              className="kick"
              title={showKick ? `Kick ${p.name}` : `Vote to kick ${p.name}`}
              aria-label={showKick ? `Kick ${p.name}` : `Vote to kick ${p.name}`}
              onClick={() => {
                if (showKick) {
                  if (confirm(`Kick ${p.name} from the room?`)) socket.emit('room:kick', { playerId: p.id });
                } else if (confirm(`Vote to kick ${p.name}? A majority of players must agree.`)) {
                  socket.emit('room:votekick', { playerId: p.id });
                }
              }}
            >
              <Icon name="x" size={14} />
            </button>
          )}
        </li>
      ))}
    </ol>
  );
}
