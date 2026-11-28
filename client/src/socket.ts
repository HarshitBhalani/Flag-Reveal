import { io, type Socket } from 'socket.io-client';
import type { ClientToServerEvents, ServerToClientEvents } from '@flag/shared';

const TOKEN_KEY = 'flag.token';

export const storage = {
  get(key: string): string | null {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  set(key: string, value: string) {
    try {
      localStorage.setItem(key, value);
    } catch {
      /* private mode etc. — game still works, just no reconnect */
    }
  },
};

export const socket: Socket<ServerToClientEvents, ClientToServerEvents> = io({
  // function form so every reconnect sends the latest token
  auth: (cb) => cb({ token: storage.get(TOKEN_KEY) }),
  transports: ['websocket', 'polling'],
});

export const sessionInfo = { playerId: null as string | null };

socket.on('session', (s) => {
  sessionInfo.playerId = s.playerId;
  storage.set(TOKEN_KEY, s.token);
});
