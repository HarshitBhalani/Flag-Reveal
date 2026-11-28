import { useEffect } from 'react';
import { useGame } from './useGame';
import { socket } from './socket';
import { Home } from './screens/Home';
import { Game } from './screens/Game';
import { Lobby } from './screens/Lobby';
import { MuteButton } from './components/MuteButton';

export default function App() {
  const { state, dispatch } = useGame();
  const room = state.room;

  useEffect(() => {
    if (!state.toast) return;
    const t = setTimeout(() => dispatch({ t: 'toast', msg: null }), 3000);
    return () => clearTimeout(t);
  }, [state.toast, dispatch]);

  // keep ?room=CODE in the address bar so the page can be shared / refreshed
  useEffect(() => {
    const url = new URL(location.href);
    if (room && room.mode === 'multi') url.searchParams.set('room', room.code);
    else if (!room) url.searchParams.delete('room');
    else return;
    if (url.href !== location.href) history.replaceState(null, '', url);
  }, [room?.code, room?.mode, room]);

  const toast = (msg: string) => dispatch({ t: 'toast', msg });
  const leave = () => {
    socket.emit('room:leave');
    // drop the invite code too, so we land on the normal home screen
    history.replaceState(null, '', location.pathname);
    dispatch({ t: 'reset' });
  };

  let screen;
  if (!room) screen = <Home connected={state.connected} onError={toast} />;
  else if (room.mode === 'multi' && room.phase === 'lobby') screen = <Lobby state={state} onLeave={leave} onError={toast} />;
  else screen = <Game state={state} onLeave={leave} />;

  return (
    <div className="app">
      {!state.connected && <div className="banner">Connecting to server…</div>}
      {screen}
      {state.toast && (
        <div className="toast" role="status">
          {state.toast}
        </div>
      )}
      {!room && <MuteButton floating />}
    </div>
  );
}
