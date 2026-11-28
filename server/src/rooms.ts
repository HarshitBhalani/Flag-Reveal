import crypto from 'node:crypto';
import { DEFAULT_SETTINGS, MAX_PLAYERS, type GameMode, type GameSettings } from '@flag/shared';
import { Room, type GameSocket, type IO, type PlayerProfile } from './room.js';

// No 0/O/1/I/L to keep codes easy to read out loud. Must match ROOM_CODE_RE in shared.
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const MAX_ROOMS = 5000;

export class RoomManager {
  private rooms = new Map<string, Room>();
  private playerRoom = new Map<string, string>(); // playerId -> room code

  constructor(private io: IO) {}

  private newCode(): string {
    for (;;) {
      const bytes = crypto.randomBytes(6);
      const code = [...bytes].map((b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join('');
      if (!this.rooms.has(code)) return code;
    }
  }

  get count() {
    return this.rooms.size;
  }

  get(code: string): Room | undefined {
    return this.rooms.get(code);
  }

  create(mode: GameMode, hostId: string, isPublic: boolean, settings: Partial<GameSettings> = {}): Room {
    if (this.rooms.size >= MAX_ROOMS) throw new Error('Server is full, try again later');
    const room = new Room(
      this.io,
      this.newCode(),
      mode,
      isPublic,
      hostId,
      { ...DEFAULT_SETTINGS, ...settings },
      (r) => this.onDestroy(r),
    );
    this.rooms.set(room.code, room);
    return room;
  }

  join(room: Room, socket: GameSocket, playerId: string, ip: string, profile: PlayerProfile) {
    if (this.playerRoom.get(playerId) !== room.code) this.leave(playerId); // one room per player
    room.addPlayer(socket, playerId, ip, profile);
    this.playerRoom.set(playerId, room.code);
  }

  /** Best public room to drop a player into: most players first (fuller games are more fun), lobby preferred. */
  findPublic(playerId: string, ip: string): Room | undefined {
    let best: Room | undefined;
    let bestScore = -1;
    for (const r of this.rooms.values()) {
      if (!r.isPublic || r.mode !== 'multi' || r.joinError(playerId, ip)) continue;
      if (r.players.size >= MAX_PLAYERS) continue;
      const score = r.players.size * 2 + (r.phase === 'lobby' ? 1 : 0);
      if (score > bestScore) {
        best = r;
        bestScore = score;
      }
    }
    return best;
  }

  roomOf(playerId: string): Room | undefined {
    const code = this.playerRoom.get(playerId);
    return code ? this.rooms.get(code) : undefined;
  }

  leave(playerId: string) {
    const room = this.roomOf(playerId);
    this.playerRoom.delete(playerId);
    room?.removePlayer(playerId);
  }

  /** Called when the host kicks someone, so their mapping is cleared too. */
  forget(playerId: string, code: string) {
    if (this.playerRoom.get(playerId) === code) this.playerRoom.delete(playerId);
  }

  private onDestroy(room: Room) {
    this.rooms.delete(room.code);
    for (const id of room.players.keys()) {
      if (this.playerRoom.get(id) === room.code) this.playerRoom.delete(id);
    }
  }
}
