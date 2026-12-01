import type { Server, Socket } from 'socket.io';
import {
  MAX_PLAYERS,
  MAX_WRONG_GUESSES,
  type ChatMessage,
  type ClientToServerEvents,
  type GameMode,
  type GameSettings,
  type RevealPatch,
  type RoomPhase,
  type RoomState,
  type RoundResult,
  type ServerToClientEvents,
} from '@flag/shared';
import { filterForSettings, type Country } from './countries.js';
import { cutPatch, flagPng, makeRoundImage, toDataUrl, type RoundImage } from './flags.js';
import { checkGuess, leaksAnswer } from './guess.js';
import { randomId } from './identity.js';
import { cleanText } from './moderation.js';
import type { DailyPlan } from './daily.js';
import { assess, newSpamState, penalize, type SpamState, type Verdict } from './spamGuard.js';

export type IO = Server<ClientToServerEvents, ServerToClientEvents>;
export type GameSocket = Socket<ClientToServerEvents, ServerToClientEvents>;

const ROUND_GAP_MS = 5000;
const FIRST_ROUND_DELAY_MS = 1200;
const ORDER_BONUS = [300, 200, 100];
const CLICK_PENALTY = 50;
const HINT_PENALTY = 100;
const MIN_POINTS = 100;
const HINT_AT = [0.5, 0.75]; // fraction of round time elapsed
const AUTO_START_MS = 15_000; // public rooms
const MIN_MULTI_PLAYERS = 2;

interface PlayerRound {
  clicks: number;
  patches: RevealPatch[];
  guessed: boolean;
  points: number;
  wrong: number; // wrong (or close) guesses on this flag, capped at MAX_WRONG_GUESSES
}

/** Validated profile coming from the client (see profileSchema). */
export interface PlayerProfile {
  name: string;
  avatar: string;
  country?: string;
}

export interface Player {
  id: string;
  ip: string;
  name: string;
  avatar: string;
  country: string; // ISO alpha-2 lowercase or ''
  score: number;
  socketId: string | null;
  round: PlayerRound;
  spam: SpamState;
  kickVotes: Set<string>; // ids of players who voted to kick this player
  correct: number; // flags guessed this game
}


interface CurrentRound {
  roundId: string;
  country: Country;
  image: RoundImage;
  duration: number;
  endsAt: number;
  pattern: string[]; // display chars; '_' = hidden letter
  hidden: number[]; // indexes still hidden
  hints: number;
  correctCount: number;
}

const emptyRound = (): PlayerRound => ({ clicks: 0, patches: [], guessed: false, points: 0, wrong: 0 });

function buildPattern(name: string): { pattern: string[]; hidden: number[] } {
  const pattern: string[] = [];
  const hidden: number[] = [];
  [...name].forEach((ch, i) => {
    if (/\p{L}|\p{N}/u.test(ch)) {
      pattern.push('_');
      hidden.push(i);
    } else pattern.push(ch);
  });
  return { pattern, hidden };
}

export class Room {
  phase: RoomPhase = 'lobby';
  players = new Map<string, Player>();
  round = 0;
  private used = new Set<string>();
  private current: CurrentRound | null = null;
  private timers = new Set<NodeJS.Timeout>();
  private emptyTimer: NodeJS.Timeout | null = null;
  private autoTimer: NodeJS.Timeout | null = null;
  private autoStartAt: number | null = null;
  private bannedIds = new Set<string>();
  private destroyed = false;

  constructor(
    private io: IO,
    readonly code: string,
    readonly mode: GameMode,
    readonly isPublic: boolean,
    public hostId: string,
    public settings: GameSettings,
    private onDestroy: (room: Room) => void,
  ) {}

  private get channel() {
    return `room:${this.code}`;
  }

  get isDestroyed() {
    return this.destroyed;
  }

  /** solo + daily: one player, no chat, no lobby */
  get isSingle() {
    return this.mode !== 'multi';
  }

  /** Set for daily-challenge rooms: fixed flag list + score persistence. */
  daily: { plan: DailyPlan; onProgress: (p: Player, finished: boolean) => void } | null = null;

  // ---------- players ----------

  /** Returns an error message if this player may not join, else null. */
  joinError(playerId: string, ip: string): string | null {
    if (this.destroyed) return 'Room not found';
    if (this.isSingle) return 'Room not found';
    if (this.players.has(playerId)) return null;
    // Ban by guest id only. IP bans would also lock out friends sharing the same Wi-Fi/NAT.
    if (this.bannedIds.has(playerId)) return 'You were removed from this room';
    if (this.players.size >= MAX_PLAYERS) return 'Room is full';
    return null;
  }

  private uniqueName(name: string): string {
    const taken = new Set([...this.players.values()].map((p) => p.name.toLowerCase()));
    if (!taken.has(name.toLowerCase())) return name;
    for (let i = 2; ; i++) {
      const n = `${name.slice(0, 13)}${i}`;
      if (!taken.has(n.toLowerCase())) return n;
    }
  }

  addPlayer(socket: GameSocket, id: string, ip: string, profile: PlayerProfile) {
    if (this.players.has(id)) {
      this.reattach(socket, id);
      return;
    }
    const p: Player = {
      id,
      ip,
      name: this.uniqueName(profile.name),
      avatar: profile.avatar,
      country: profile.country ?? '',
      score: 0,
      socketId: socket.id,
      round: emptyRound(),
      spam: newSpamState(),
      kickVotes: new Set(),
      correct: 0,
    };
    this.players.set(id, p);
    socket.join(this.channel);
    if (this.emptyTimer) clearTimeout(this.emptyTimer);
    this.emptyTimer = null;
    this.systemMsg(`${p.name} joined`);
    this.emitState();
    // late joiners jump straight into the running round
    const cur = this.current;
    if (cur && this.phase === 'playing') socket.emit('round:start', this.roundStartPayload(cur));
    this.scheduleAutoStart();
  }

  /** Re-attach a reconnecting player and replay what they are allowed to see. */
  reattach(socket: GameSocket, id: string) {
    const p = this.players.get(id);
    if (!p) return false;
    if (this.emptyTimer) clearTimeout(this.emptyTimer);
    this.emptyTimer = null;
    p.socketId = socket.id;
    socket.join(this.channel);
    this.emitState();
    const cur = this.current;
    if (cur && this.phase === 'playing') {
      socket.emit('round:start', this.roundStartPayload(cur));
      for (const patch of p.round.patches) socket.emit('reveal:patch', patch);
    }
    return true;
  }

  markDisconnected(id: string) {
    const p = this.players.get(id);
    if (!p) return;
    p.socketId = null;
    this.emitState();
    if (this.connectedPlayers().length === 0) {
      // grace period for refresh / flaky network (kept outside `timers` so round logic can't cancel it)
      if (this.emptyTimer) clearTimeout(this.emptyTimer);
      this.emptyTimer = setTimeout(() => {
        if (this.connectedPlayers().length === 0) this.destroy();
      }, 30_000);
    } else this.maybeEndRoundEarly();
    this.scheduleAutoStart();
  }

  removePlayer(id: string) {
    const p = this.players.get(id);
    if (!p) return;
    if (p.socketId) this.io.sockets.sockets.get(p.socketId)?.leave(this.channel);
    this.players.delete(id);
    if (this.players.size === 0) return this.destroy();
    this.systemMsg(`${p.name} left`);
    if (this.hostId === id) {
      // prefer a connected player as the new host
      this.hostId = (this.connectedPlayers()[0] ?? this.players.values().next().value!).id;
      const h = this.players.get(this.hostId);
      if (h && this.mode === 'multi') this.systemMsg(`${h.name} is now the host`);
    }
    this.emitState();
    this.maybeEndRoundEarly();
    this.scheduleAutoStart();
  }

  // ---------- host controls ----------

  updateSettings(by: string, patch: Partial<GameSettings>) {
    if (by !== this.hostId || this.phase !== 'lobby' || this.mode !== 'multi') return;
    this.settings = { ...this.settings, ...patch };
    this.emitState();
  }

  /** Host pressed Start. */
  hostStart(by: string): string | null {
    if (by !== this.hostId) return 'Only the host can start';
    if (this.phase !== 'lobby') return 'Game already running';
    if (this.mode === 'multi' && this.connectedPlayers().length < MIN_MULTI_PLAYERS)
      return `Need at least ${MIN_MULTI_PLAYERS} players`;
    this.start();
    return null;
  }

  kick(by: string, targetId: string) {
    if (by !== this.hostId || targetId === by || this.mode !== 'multi') return;
    const t = this.players.get(targetId);
    if (t) this.ban(t, `${t.name} was kicked by the host`);
  }

  /**
   * Anyone can vote; a majority of the other online players (min 2 votes) removes the target.
   * Works against the host too, so an abusive host in a public room can be removed.
   */
  voteKick(voterId: string, targetId: string) {
    if (this.mode !== 'multi' || voterId === targetId) return;
    const voter = this.players.get(voterId);
    const t = this.players.get(targetId);
    if (!voter?.socketId || !t) return;
    const eligible = this.connectedPlayers().filter((p) => p.id !== targetId);
    if (eligible.length < 2) {
      this.privateMsg(voter, 'Vote-kick needs at least 3 players in the room');
      return;
    }
    const isNew = !t.kickVotes.has(voterId);
    t.kickVotes.add(voterId);
    const votes = [...t.kickVotes].filter((id) => eligible.some((p) => p.id === id)).length;
    const needed = Math.max(2, Math.ceil(eligible.length / 2));
    if (votes >= needed) this.ban(t, `${t.name} was vote-kicked`);
    else if (isNew) this.systemMsg(`${voter.name} voted to kick ${t.name} (${votes}/${needed})`);
  }

  private ban(t: Player, reason: string) {
    this.bannedIds.add(t.id);
    if (t.socketId) this.io.to(t.socketId).emit('room:kicked');
    this.systemMsg(reason);
    this.removePlayer(t.id);
  }

  /** Called when a player hits the server rate limit (the UI throttle was bypassed): adds spam pressure. */
  noteFlood(playerId: string) {
    const p = this.players.get(playerId);
    if (!p || this.isSingle) return;
    this.applySpamVerdict(p, penalize(p.spam, 2));
  }

  /** After game over: solo restarts right away, multiplayer goes back to the lobby. */
  again(by: string) {
    if (by !== this.hostId || this.phase !== 'game_over') return;
    if (this.mode === 'daily') return; // one attempt per day
    if (this.mode === 'solo') return this.start();
    this.toLobby();
  }

  private toLobby() {
    this.clearTimers();
    this.phase = 'lobby';
    this.round = 0;
    this.current = null;
    for (const p of this.players.values()) {
      p.score = 0;
      p.round = emptyRound();
    }
    this.emitState();
    this.scheduleAutoStart();
  }

  /** Public rooms start by themselves once enough players are waiting. */
  private scheduleAutoStart() {
    if (!this.isPublic || this.destroyed) return;
    const waiting = this.phase === 'lobby' && this.connectedPlayers().length >= MIN_MULTI_PLAYERS;
    if (waiting && !this.autoTimer) {
      this.autoStartAt = Date.now() + AUTO_START_MS;
      this.autoTimer = setTimeout(() => {
        this.autoTimer = null;
        this.autoStartAt = null;
        if (!this.destroyed && this.phase === 'lobby') this.start();
      }, AUTO_START_MS);
      this.emitState();
    } else if (!waiting && this.autoTimer) {
      this.cancelAutoStart();
      this.emitState();
    }
  }

  private cancelAutoStart() {
    if (this.autoTimer) clearTimeout(this.autoTimer);
    this.autoTimer = null;
    this.autoStartAt = null;
  }

  private connectedPlayers() {
    return [...this.players.values()].filter((p) => p.socketId);
  }

  private socketOf(p: Player) {
    return p.socketId ? this.io.to(p.socketId) : null;
  }

  // ---------- game flow ----------

  start() {
    if (this.phase === 'playing') return;
    this.clearTimers();
    this.cancelAutoStart();
    this.round = 0;
    this.used.clear();
    // no flag may repeat within a game: never play more rounds than the chosen level/region has flags
    if (!this.daily) {
      const available = filterForSettings(this.settings).length;
      if (this.settings.rounds > available) this.settings = { ...this.settings, rounds: available };
    }
    for (const p of this.players.values()) {
      p.score = 0;
      p.correct = 0;
      p.round = emptyRound();
    }
    this.phase = 'round_end'; // short "get ready" gap
    this.emitState();
    this.later(() => void this.startRound(), FIRST_ROUND_DELAY_MS);
  }

  private pickCountry(attempt: number): Country {
    // daily: today's fixed list (fall back to random only if that flag failed to render)
    const planned = this.daily?.plan.countries[this.round - 1];
    if (planned && attempt === 0) return planned;
    const pool = filterForSettings(this.settings);
    let fresh = pool.filter((c) => !this.used.has(c.code));
    if (fresh.length === 0) {
      this.used.clear();
      fresh = pool;
    }
    const c = fresh[Math.floor(Math.random() * fresh.length)];
    this.used.add(c.code);
    return c;
  }

  private async startRound() {
    if (this.destroyed) return;
    this.round++;
    // a broken flag image must never kill the game: try a few different flags
    let country: Country | null = null;
    let image: RoundImage | null = null;
    for (let attempt = 0; attempt < 3 && !image; attempt++) {
      country = this.pickCountry(attempt);
      try {
        // daily: same zoom/offset for everyone so nobody gets an easier crop
        image = await makeRoundImage(country, this.daily?.plan.roundRng(this.round));
      } catch (e) {
        console.error(`[room ${this.code}] flag ${country.code} failed:`, e);
      }
    }
    if (this.destroyed) return;
    if (!country || !image) {
      this.systemMsg('Could not load a flag, so the game has ended.');
      return this.gameOver();
    }

    const duration = this.settings.roundTime * 1000;
    const { pattern, hidden } = buildPattern(country.name);
    const cur: CurrentRound = {
      roundId: randomId(),
      country,
      image,
      duration,
      endsAt: Date.now() + duration,
      pattern,
      hidden,
      hints: 0,
      correctCount: 0,
    };
    this.current = cur;
    if (process.env.DEBUG_ANSWERS === '1' && process.env.NODE_ENV !== 'production') {
      console.log(`[debug-answer] ${this.code} r${this.round} ${country.name}`);
    }
    for (const p of this.players.values()) p.round = emptyRound();
    this.phase = 'playing';

    this.emitState();
    this.io.to(this.channel).emit('round:start', this.roundStartPayload(cur));

    for (const frac of HINT_AT) this.later(() => this.giveHint(cur.roundId), duration * frac);
    this.later(() => this.endRound(cur.roundId), duration);
  }

  private roundStartPayload(cur: CurrentRound) {
    return {
      roundId: cur.roundId,
      round: this.round,
      totalRounds: this.settings.rounds,
      pattern: cur.pattern.join(''),
      duration: cur.duration,
      endsAt: cur.endsAt,
      serverNow: Date.now(),
      radius: this.settings.radius,
      maxClicks: this.settings.maxClicks,
    };
  }

  private giveHint(roundId: string) {
    const cur = this.current;
    if (!cur || cur.roundId !== roundId || this.phase !== 'playing') return;
    // keep at least half the letters hidden
    const total = cur.pattern.filter((c) => /\p{L}|\p{N}/u.test(c) || c === '_').length;
    if (cur.hidden.length <= Math.ceil(total / 2)) return;
    const k = Math.floor(Math.random() * cur.hidden.length);
    const idx = cur.hidden.splice(k, 1)[0];
    cur.pattern[idx] = [...cur.country.name][idx].toUpperCase();
    cur.hints++;
    this.io.to(this.channel).emit('round:hint', { roundId, pattern: cur.pattern.join('') });
  }

  async handleClick(playerId: string, roundId: string, x: number, y: number) {
    const cur = this.current;
    const p = this.players.get(playerId);
    if (!cur || !p || this.phase !== 'playing' || cur.roundId !== roundId) return;
    if (p.round.guessed || p.round.clicks >= this.settings.maxClicks) return;
    p.round.clicks++; // reserve before the await so parallel clicks can't exceed the limit

    const patch = await cutPatch(cur.image, x, y, this.settings.radius);
    if (this.current !== cur || this.phase !== 'playing') return;
    const payload: RevealPatch = {
      roundId,
      x: patch.x,
      y: patch.y,
      w: patch.w,
      h: patch.h,
      png: toDataUrl(patch.png),
      clicksLeft: this.settings.maxClicks - p.round.clicks,
    };
    p.round.patches.push(payload);
    this.socketOf(p)?.emit('reveal:patch', payload); // only to this player
  }

  handleGuess(playerId: string, roundId: string, text: string) {
    const p = this.players.get(playerId);
    if (!p) return;
    const cur = this.current;
    const inRound = !!cur && this.phase === 'playing' && cur.roundId === roundId;

    if (!inRound || !cur) {
      // between rounds it's just chat
      return this.broadcastChat(p, text, 'chat');
    }

    if (p.round.guessed) {
      // players who already know the answer can only talk to each other
      const msg = this.chatMsg(p, text, 'guessed-chat');
      if (!this.mayBroadcast(p, text, false)) return void this.socketOf(p)?.emit('chat:message', msg);
      for (const other of this.players.values()) if (other.round.guessed) this.socketOf(other)?.emit('chat:message', msg);
      return;
    }

    // Out of guesses for this flag: the text is no longer checked (stops brute-forcing every country
    // with the right letter count). It still works as chat, unless it would spoil the answer.
    if (p.round.wrong >= MAX_WRONG_GUESSES) {
      this.socketOf(p)?.emit('guess:result', { roundId, outcome: 'locked', guessesLeft: 0 });
      if (leaksAnswer(text, cur.country.accepted)) return;
      return this.broadcastChat(p, text, 'chat', true);
    }

    const outcome = checkGuess(text, cur.country.accepted);
    if (outcome === 'correct') {
      const remaining = Math.max(0, cur.endsAt - Date.now());
      const base = Math.round(1000 * (remaining / cur.duration));
      const bonus = this.mode === 'multi' ? (ORDER_BONUS[cur.correctCount] ?? 0) : 0;
      const points = Math.max(
        MIN_POINTS,
        base + bonus - p.round.clicks * CLICK_PENALTY - cur.hints * HINT_PENALTY,
      );
      cur.correctCount++;
      p.round.guessed = true;
      p.round.points = points;
      p.score += points;
      p.correct++;
      this.daily?.onProgress(p, false); // save as we go, so leaving mid-run can't be used to retry
      this.socketOf(p)?.emit('guess:result', { roundId, outcome, points });
      this.io.to(this.channel).emit('chat:message', {
        id: randomId(6),
        kind: 'correct',
        text: `${p.name} guessed the flag! (+${points})`,
      });
      this.emitState();
      this.maybeEndRoundEarly();
      return;
    }

    p.round.wrong++;
    const guessesLeft = MAX_WRONG_GUESSES - p.round.wrong;
    if (guessesLeft === 0) this.privateMsg(p, 'No guesses left for this flag. You can still chat.', 'warn');

    if (outcome === 'close' || leaksAnswer(text, cur.country.accepted)) {
      this.socketOf(p)?.emit('guess:result', { roundId, outcome: 'close', guessesLeft });
      this.socketOf(p)?.emit('chat:message', { id: randomId(6), kind: 'close', text: `'${text}' is very close!` });
      return;
    }

    this.socketOf(p)?.emit('guess:result', { roundId, outcome: 'wrong', guessesLeft });
    this.broadcastChat(p, text, 'chat', true); // a wrong guess: lighter spam weight
  }

  private maybeEndRoundEarly() {
    const cur = this.current;
    if (!cur || this.phase !== 'playing') return;
    const active = this.connectedPlayers();
    if (active.length > 0 && active.every((p) => p.round.guessed)) this.endRound(cur.roundId);
  }

  private async endRound(roundId: string) {
    const cur = this.current;
    if (!cur || cur.roundId !== roundId || this.phase !== 'playing') return;
    this.phase = 'round_end';
    this.clearTimers();

    const last = this.round >= this.settings.rounds;
    const results = this.results(true);
    const full = await flagPng(cur.country);
    if (this.destroyed) return;

    this.io.to(this.channel).emit('round:end', {
      roundId,
      answer: cur.country.name,
      flagPng: toDataUrl(full),
      results,
      nextInMs: last ? null : ROUND_GAP_MS,
    });
    this.current = null;
    this.emitState();

    if (last) this.later(() => this.gameOver(), ROUND_GAP_MS);
    else this.later(() => void this.startRound(), ROUND_GAP_MS);
  }

  private gameOver() {
    this.phase = 'game_over';
    if (this.daily) for (const p of this.players.values()) this.daily.onProgress(p, true);
    this.emitState();
    this.io.to(this.channel).emit('game:over', { results: this.results(false) });
    // public rooms recycle themselves; private rooms wait for the host
    if (this.isPublic) this.later(() => this.toLobby(), 12_000);
  }

  private results(withRound: boolean): RoundResult[] {
    return [...this.players.values()]
      .map((p) => ({
        playerId: p.id,
        name: p.name,
        avatar: p.avatar,
        country: p.country,
        points: withRound ? p.round.points : 0,
        total: p.score,
        guessed: withRound ? p.round.guessed : false,
        clicks: withRound ? p.round.clicks : 0,
      }))
      .sort((a, b) => b.total - a.total);
  }

  // ---------- chat / state ----------

  private chatMsg(p: Player, text: string, kind: ChatMessage['kind']): ChatMessage {
    return { id: randomId(6), kind, text: cleanText(text).text, name: p.name, avatar: p.avatar };
  }

  /**
   * Runs the spam guard. Hidden messages (muted / exact repeat) are still echoed to the sender,
   * so a muted player's own feed doesn't look broken.
   */
  private mayBroadcast(p: Player, text: string, isGuess: boolean): boolean {
    return this.applySpamVerdict(p, assess(p.spam, text, { isGuess }));
  }

  private applySpamVerdict(p: Player, v: Verdict): boolean {
    if (v.warn) this.privateMsg(p, "Easy there! You're sending a lot of messages. Slow down or your chat gets muted.", 'warn');
    if (v.mutedMs) {
      const secs = Math.round(v.mutedMs / 1000);
      this.socketOf(p)?.emit('chat:muted', { ms: v.mutedMs });
      this.privateMsg(p, `Spam detected. Your chat is muted for ${secs}s. Your guesses still count.`, 'warn');
      this.systemMsg(`${p.name} was muted for ${secs}s (spam detected)`, 'warn');
    }
    return v.broadcast;
  }

  private broadcastChat(p: Player, text: string, kind: ChatMessage['kind'], isGuess = false) {
    if (this.isSingle) return;
    const msg = this.chatMsg(p, text, kind);
    if (!this.mayBroadcast(p, text, isGuess)) return void this.socketOf(p)?.emit('chat:message', msg);
    this.io.to(this.channel).emit('chat:message', msg);
  }

  private privateMsg(p: Player, text: string, kind: ChatMessage['kind'] = 'system') {
    this.socketOf(p)?.emit('chat:message', { id: randomId(6), kind, text });
  }

  private systemMsg(text: string, kind: ChatMessage['kind'] = 'system') {
    if (this.isSingle || this.destroyed) return;
    this.io.to(this.channel).emit('chat:message', { id: randomId(6), kind, text });
  }

  state(): RoomState {
    return {
      code: this.code,
      mode: this.mode,
      isPublic: this.isPublic,
      maxPlayers: MAX_PLAYERS,
      autoStartAt: this.autoStartAt,
      serverNow: Date.now(),
      phase: this.phase,
      hostId: this.hostId,
      settings: this.settings,
      round: this.round,
      totalRounds: this.settings.rounds,
      flagCount: filterForSettings(this.settings).length,
      players: [...this.players.values()].map((p) => ({
        id: p.id,
        name: p.name,
        avatar: p.avatar,
        country: p.country,
        score: p.score,
        guessed: p.round.guessed,
        connected: !!p.socketId,
      })),
    };
  }

  emitState() {
    if (!this.destroyed) this.io.to(this.channel).emit('room:state', this.state());
  }

  // ---------- timers / lifecycle ----------

  private later(fn: () => void, ms: number) {
    const t = setTimeout(() => {
      this.timers.delete(t);
      if (!this.destroyed) fn();
    }, ms);
    this.timers.add(t);
  }

  private clearTimers() {
    for (const t of this.timers) clearTimeout(t);
    this.timers.clear();
  }

  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    this.clearTimers();
    this.cancelAutoStart();
    if (this.emptyTimer) clearTimeout(this.emptyTimer);
    this.io.in(this.channel).socketsLeave(this.channel);
    this.onDestroy(this);
  }
}
