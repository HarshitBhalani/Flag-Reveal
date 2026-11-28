import { useEffect, useReducer } from 'react';
import { MAX_WRONG_GUESSES } from '@flag/shared';
import type {
  ChatMessage,
  GuessOutcome,
  RevealPatch,
  RoomState,
  RoundEnd,
  RoundResult,
  RoundStart,
} from '@flag/shared';
import { sessionInfo, socket } from './socket';
import { play } from './sfx';

export interface Round extends RoundStart {
  clockOffset: number; // serverNow - clientNow
}

export interface GameState {
  connected: boolean;
  me: string | null;
  room: RoomState | null;
  round: Round | null;
  pattern: string;
  patches: RevealPatch[];
  clicksLeft: number;
  guessed: boolean;
  guessesLeft: number; // wrong guesses still allowed on this flag
  myPoints: number;
  lastOutcome: { outcome: GuessOutcome; at: number } | null;
  chat: ChatMessage[];
  roundEnd: RoundEnd | null;
  gameOver: RoundResult[] | null;
  toast: string | null;
  mutedUntil: number; // chat muted for spam until this time (client clock)
}

const initial: GameState = {
  connected: socket.connected,
  me: null,
  room: null,
  round: null,
  pattern: '',
  patches: [],
  clicksLeft: 0,
  guessed: false,
  guessesLeft: MAX_WRONG_GUESSES,
  myPoints: 0,
  lastOutcome: null,
  chat: [],
  roundEnd: null,
  gameOver: null,
  toast: null,
  mutedUntil: 0,
};

type Action =
  | { t: 'connected'; v: boolean }
  | { t: 'me'; id: string }
  | { t: 'room'; room: RoomState }
  | { t: 'roundStart'; r: RoundStart }
  | { t: 'hint'; roundId: string; pattern: string }
  | { t: 'patch'; p: RevealPatch }
  | { t: 'guess'; roundId: string; outcome: GuessOutcome; points?: number; guessesLeft?: number }
  | { t: 'chat'; m: ChatMessage }
  | { t: 'roundEnd'; e: RoundEnd }
  | { t: 'gameOver'; results: RoundResult[] }
  | { t: 'toast'; msg: string | null }
  | { t: 'muted'; until: number }
  | { t: 'reset' };

const MAX_CHAT = 80;

function reducer(s: GameState, a: Action): GameState {
  switch (a.t) {
    case 'connected':
      return { ...s, connected: a.v };
    case 'me':
      return { ...s, me: a.id };
    case 'room': {
      // ignore late updates for a room we already left
      if (s.me && !a.room.players.some((p) => p.id === s.me)) return s;
      const sameRoom = s.room?.code === a.room.code;
      const base = sameRoom ? s : { ...initial, connected: s.connected, me: s.me };
      if (a.room.phase === 'lobby') {
        // back in the lobby: drop all round leftovers
        return { ...base, room: a.room, round: null, pattern: '', patches: [], roundEnd: null, gameOver: null, guessed: false };
      }
      return { ...base, room: a.room };
    }
    case 'roundStart':
      // a reconnect replays round:start for the same round — keep patches in that case
      if (s.round?.roundId === a.r.roundId) return { ...s, round: { ...a.r, clockOffset: a.r.serverNow - Date.now() } };
      return {
        ...s,
        round: { ...a.r, clockOffset: a.r.serverNow - Date.now() },
        pattern: a.r.pattern,
        patches: [],
        clicksLeft: a.r.maxClicks,
        guessed: false,
        guessesLeft: MAX_WRONG_GUESSES,
        myPoints: 0,
        lastOutcome: null,
        roundEnd: null,
        gameOver: null,
      };
    case 'hint':
      return s.round?.roundId === a.roundId ? { ...s, pattern: a.pattern } : s;
    case 'patch':
      if (s.round?.roundId !== a.p.roundId) return s;
      return { ...s, patches: [...s.patches, a.p], clicksLeft: a.p.clicksLeft };
    case 'guess':
      if (s.round?.roundId !== a.roundId) return s;
      return {
        ...s,
        guessed: s.guessed || a.outcome === 'correct',
        myPoints: a.points ?? s.myPoints,
        guessesLeft: a.guessesLeft ?? s.guessesLeft,
        lastOutcome: { outcome: a.outcome, at: Date.now() },
      };
    case 'chat':
      return { ...s, chat: [...s.chat, a.m].slice(-MAX_CHAT) };
    case 'roundEnd':
      return { ...s, roundEnd: a.e };
    case 'gameOver':
      // keep the last round's answer + flag visible behind the results
      return { ...s, gameOver: a.results };
    case 'toast':
      return { ...s, toast: a.msg };
    case 'muted':
      return { ...s, mutedUntil: a.until };
    case 'reset':
      return { ...initial, connected: s.connected, me: s.me };
  }
}

export function useGame() {
  const [state, dispatch] = useReducer(reducer, initial, (s) => ({
    ...s,
    connected: socket.connected,
    me: sessionInfo.playerId,
  }));

  useEffect(() => {
    let myCorrectAt = 0;
    const on = {
      connect: () => dispatch({ t: 'connected', v: true }),
      disconnect: () => dispatch({ t: 'connected', v: false }),
      session: (s: { playerId: string }) => dispatch({ t: 'me', id: s.playerId }),
      'room:state': (room: RoomState) => dispatch({ t: 'room', room }),
      'round:start': (r: RoundStart) => {
        play('roundStart');
        dispatch({ t: 'roundStart', r });
      },
      'round:hint': (h: { roundId: string; pattern: string }) => {
        play('hint');
        dispatch({ t: 'hint', ...h });
      },
      'reveal:patch': (p: RevealPatch) => {
        play('reveal');
        dispatch({ t: 'patch', p });
      },
      'guess:result': (g: { roundId: string; outcome: GuessOutcome; points?: number; guessesLeft?: number }) => {
        if (g.outcome === 'correct') myCorrectAt = Date.now();
        play(g.outcome === 'locked' ? 'wrong' : g.outcome);
        dispatch({ t: 'guess', ...g });
      },
      'chat:message': (m: ChatMessage) => {
        if (m.kind === 'correct' && Date.now() - myCorrectAt > 1000) play('otherGuessed');
        if (m.kind === 'system' && m.text.endsWith(' joined')) play('join');
        dispatch({ t: 'chat', m });
      },
      'round:end': (e: RoundEnd) => {
        play('roundEnd');
        dispatch({ t: 'roundEnd', e });
      },
      'game:over': (g: { results: RoundResult[] }) => {
        play('gameOver');
        dispatch({ t: 'gameOver', results: g.results });
      },
      'error:toast': (msg: string) => dispatch({ t: 'toast', msg }),
      'chat:muted': (m: { ms: number }) => dispatch({ t: 'muted', until: Date.now() + m.ms }),
      'room:kicked': () => {
        dispatch({ t: 'reset' });
        dispatch({ t: 'toast', msg: 'You were removed from the room by the host' });
      },
    } as const;
    for (const [ev, fn] of Object.entries(on)) socket.on(ev as never, fn as never);
    return () => {
      for (const [ev, fn] of Object.entries(on)) socket.off(ev as never, fn as never);
    };
  }, []);

  return { state, dispatch };
}
