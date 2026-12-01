// Shared contract between client and server.
// NOTE: nothing in here may ever carry the answer or the full flag during a round.

export const CANVAS_W = 640;
export const CANVAS_H = 480;

export const REGIONS = ['all', 'Africa', 'Americas', 'Asia', 'Europe', 'Oceania'] as const;
export type Region = (typeof REGIONS)[number];

export const POOLS = ['countries', 'all'] as const;
export type Pool = (typeof POOLS)[number];

export const DIFFICULTIES = ['easy', 'medium', 'hard', 'mixed'] as const;
export type Difficulty = (typeof DIFFICULTIES)[number];

export interface GameSettings {
  rounds: number;
  roundTime: number; // seconds
  maxClicks: number;
  radius: number; // reveal circle radius in canvas px
  pool: Pool;
  region: Region;
  difficulty: Difficulty;
}

export const SETTINGS_LIMITS = {
  rounds: { min: 1, max: 20 },
  roundTime: { min: 20, max: 180 },
  maxClicks: { min: 1, max: 30 },
  radius: { min: 15, max: 60 },
} as const;

export const DEFAULT_SETTINGS: GameSettings = {
  rounds: 10,
  roundTime: 60,
  maxClicks: 8,
  radius: 30,
  pool: 'countries',
  region: 'all',
  difficulty: 'easy',
};

export const NAME_MAX = 16;
export const GUESS_MAX = 50;
/**
 * Avatar = "color.eyes.mouth.hat", each an index into the part lists the client draws.
 * Kept as a tiny string so it's trivial to validate and cheap to broadcast.
 */
export const AVATAR_PARTS = { color: 12, eyes: 8, mouth: 8, hat: 8 } as const;
export type AvatarPart = keyof typeof AVATAR_PARTS;
export const AVATAR_PART_ORDER: AvatarPart[] = ['color', 'eyes', 'mouth', 'hat'];
export type AvatarConfig = Record<AvatarPart, number>;

const AVATAR_RE = /^\d{1,2}\.\d{1,2}\.\d{1,2}\.\d{1,2}$/;

export function parseAvatar(code: string): AvatarConfig | null {
  if (typeof code !== 'string' || !AVATAR_RE.test(code)) return null;
  const [color, eyes, mouth, hat] = code.split('.').map(Number);
  const cfg = { color, eyes, mouth, hat };
  for (const k of AVATAR_PART_ORDER) if (cfg[k] < 0 || cfg[k] >= AVATAR_PARTS[k]) return null;
  return cfg;
}

export const avatarCode = (c: AvatarConfig) => `${c.color}.${c.eyes}.${c.mouth}.${c.hat}`;

export function randomAvatar(): string {
  const r = (n: number) => Math.floor(Math.random() * n);
  return avatarCode({ color: r(AVATAR_PARTS.color), eyes: r(AVATAR_PARTS.eyes), mouth: r(AVATAR_PARTS.mouth), hat: r(AVATAR_PARTS.hat) });
}

export type GameMode = 'solo' | 'multi' | 'daily';

/** Daily challenge: same flags for everyone, one attempt per day, fixed rules. */
export const DAILY_SETTINGS: GameSettings = {
  rounds: 5,
  roundTime: 45,
  maxClicks: 6,
  radius: 30,
  pool: 'countries',
  region: 'all',
  difficulty: 'mixed',
};

export interface DailyEntry {
  rank: number;
  name: string;
  avatar: string;
  country: string; // ISO alpha-2 lowercase, '' = not set
  score: number;
  correct: number;
  me: boolean;
}

export interface DailyBoard {
  day: string; // YYYY-MM-DD (UTC)
  resetsInMs: number;
  players: number;
  top: DailyEntry[];
  mine: (DailyEntry & { finished: boolean }) | null; // null = not played today
}
export type RoomPhase = 'lobby' | 'playing' | 'round_end' | 'game_over';

export interface PublicPlayer {
  id: string;
  name: string;
  avatar: string;
  country: string;
  score: number;
  guessed: boolean;
  connected: boolean;
}

export const MAX_PLAYERS = 12;
export const ROOM_CODE_RE = /^[A-HJ-NP-Z2-9]{6}$/;

export interface RoomState {
  code: string;
  mode: GameMode;
  isPublic: boolean;
  maxPlayers: number;
  autoStartAt: number | null; // public rooms start on their own (server epoch ms)
  serverNow: number;
  phase: RoomPhase;
  hostId: string;
  settings: GameSettings;
  players: PublicPlayer[];
  round: number;
  totalRounds: number;
  flagCount: number; // how many flags match current settings
}

/**
 * Pattern of the answer: '_' = hidden letter, ' ' = word gap,
 * any other char (letter revealed by hint, '-', '\'', ',' ...) is shown as-is.
 */
export interface RoundStart {
  roundId: string;
  round: number;
  totalRounds: number;
  pattern: string;
  duration: number; // ms
  endsAt: number; // server epoch ms
  serverNow: number;
  radius: number;
  maxClicks: number;
}

export interface RevealPatch {
  roundId: string;
  x: number; // top-left of patch on canvas
  y: number;
  w: number;
  h: number;
  png: string; // data URL of the circular patch only
  clicksLeft: number;
}

/** 'locked' = this player has used all their guesses for the current flag. */
export type GuessOutcome = 'correct' | 'close' | 'wrong' | 'locked';

/**
 * Wrong guesses allowed per flag. The letter tiles narrow a flag down to ~24 countries, so without
 * a cap a bot could just try every country of that length within a few seconds.
 */
export const MAX_WRONG_GUESSES = 10;

export interface GuessResult {
  roundId: string;
  outcome: GuessOutcome;
  points?: number;
  guessesLeft?: number;
}

export interface RoundResult {
  playerId: string;
  name: string;
  avatar: string;
  country: string;
  points: number;
  total: number;
  guessed: boolean;
  clicks: number;
}

export interface RoundEnd {
  roundId: string;
  answer: string;
  flagPng: string; // full flag, only sent after round is over
  results: RoundResult[];
  nextInMs: number | null; // null when game is over
}

export type ChatKind = 'chat' | 'system' | 'warn' | 'correct' | 'close' | 'guessed-chat';

export interface ChatMessage {
  id: string;
  kind: ChatKind;
  text: string;
  name?: string;
  avatar?: string;
}

export interface Session {
  playerId: string;
  token: string;
}

export interface Ack<T = undefined> {
  ok: boolean;
  error?: string;
  data?: T;
}

export interface ServerToClientEvents {
  session: (s: Session) => void;
  'room:state': (s: RoomState) => void;
  'round:start': (r: RoundStart) => void;
  'round:hint': (h: { roundId: string; pattern: string }) => void;
  'round:end': (e: RoundEnd) => void;
  'reveal:patch': (p: RevealPatch) => void;
  'guess:result': (g: GuessResult) => void;
  'chat:message': (m: ChatMessage) => void;
  'game:over': (g: { results: RoundResult[] }) => void;
  'error:toast': (msg: string) => void;
  'room:kicked': () => void;
  'chat:muted': (p: { ms: number }) => void; // your chat is muted for this long (guesses still count)
}

export interface Profile {
  name: string;
  avatar: string;
  /** ISO alpha-2 (lowercase) of the player's country; '' if they skipped. Shown as a flag on their avatar. */
  country?: string;
}

/** A country the player can pick as "where I'm from". */
export interface CountryOption {
  code: string; // ISO alpha-2 lowercase = flag file name (/flags/<code>.svg)
  name: string;
}

type RoomAck = (a: Ack<{ code: string }>) => void;

export interface ClientToServerEvents {
  'solo:start': (p: Profile & { settings?: Partial<GameSettings> }, ack: RoomAck) => void;
  'daily:start': (p: Profile, ack: RoomAck) => void;
  'daily:board': (ack: (a: Ack<DailyBoard>) => void) => void;
  'room:create': (p: Profile & { isPublic: boolean; settings?: Partial<GameSettings> }, ack: RoomAck) => void;
  'room:join': (p: Profile & { code: string }, ack: RoomAck) => void;
  'room:quick': (p: Profile, ack: RoomAck) => void;
  'room:settings': (s: Partial<GameSettings>) => void; // host, lobby only
  'room:start': (ack: (a: Ack) => void) => void; // host
  'room:kick': (p: { playerId: string }) => void; // host
  'room:votekick': (p: { playerId: string }) => void; // anyone
  'room:leave': () => void;
  'reveal:click': (p: { roundId: string; x: number; y: number }) => void;
  // ack tells the client whether the guess was accepted (or dropped by the rate limiter)
  'guess:submit': (p: { roundId: string; text: string }, ack?: (a: Ack) => void) => void;
  'game:again': () => void;
}
export * from './rank';
