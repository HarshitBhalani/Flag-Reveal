// Multiplayer end-to-end test against a dev server started with DEBUG_ANSWERS=1.
// Usage: tsx src/scripts/e2eMulti.ts <path-to-server-log> [url]
import fs from 'node:fs';
import { io, type Socket } from 'socket.io-client';
import type {
  ChatMessage,
  ClientToServerEvents,
  RevealPatch,
  RoomState,
  RoundEnd,
  RoundStart,
  ServerToClientEvents,
} from '@flag/shared';

type S = Socket<ServerToClientEvents, ClientToServerEvents>;
const LOG = process.argv[2];
const URL = process.argv[3] ?? 'http://localhost:3001';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const check = (cond: boolean, msg: string) => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${msg}`);
  if (!cond) failures++;
};
const once = <T>(s: S, ev: keyof ServerToClientEvents, ms = 8000) =>
  new Promise<T>((res, rej) => {
    const t = setTimeout(() => rej(new Error(`timeout waiting for ${ev}`)), ms);
    s.once(ev as never, ((d: T) => {
      clearTimeout(t);
      res(d);
    }) as never);
  });
const answerFor = (code: string, round: number) => {
  const line = fs
    .readFileSync(LOG, 'utf8')
    .split('\n')
    .reverse()
    .find((l) => l.includes(`[debug-answer] ${code} r${round} `));
  if (!line) throw new Error('answer not in log');
  return line.split(`r${round} `)[1].trim();
};

interface Client {
  s: S;
  id: string;
  chat: ChatMessage[];
  patches: RevealPatch[];
  state: RoomState | null;
}
async function client(): Promise<Client> {
  const s = io(URL, { transports: ['websocket'], forceNew: true }) as S;
  const c: Client = { s, id: '', chat: [], patches: [], state: null };
  s.on('chat:message', (m) => c.chat.push(m));
  s.on('reveal:patch', (p) => c.patches.push(p));
  s.on('room:state', (st) => (c.state = st));
  c.id = (await once<{ playerId: string }>(s, 'session')).playerId;
  return c;
}

const A = await client();
const B = await client();
const C = await client();

// ---- create + join
const created = await A.s.emitWithAck('room:create', {
  name: 'Alice',
  avatar: '0.1.0.1',
  isPublic: false,
  settings: { rounds: 2, roundTime: 30, maxClicks: 4 },
});
check(created.ok, 'Alice created a private room');
const code = created.data!.code;

const tooFew = await A.s.emitWithAck('room:start');
check(!tooFew.ok, `cannot start alone (${tooFew.error})`);

const bad = await C.s.emitWithAck('room:join', { name: 'Carl', avatar: '5.2.3.0', code: 'ZZZZZZ' });
check(!bad.ok && bad.error === 'Room not found', 'unknown code → Room not found');
const badFmt = await C.s.emitWithAck('room:join', { name: 'Carl', avatar: '5.2.3.0', code: '<x>' });
check(!badFmt.ok, 'malformed code rejected');

const joined = await B.s.emitWithAck('room:join', { name: 'alice', avatar: '3.0.1.2', code: code.toLowerCase() });
check(joined.ok, 'Bob joined with lowercase code');
await sleep(200);
const names = A.state!.players.map((p) => p.name);
check(names.includes('Alice') && names.includes('alice2'), `duplicate name made unique: ${names.join(', ')}`);

// ---- host-only controls
B.s.emit('room:settings', { rounds: 20 });
const bStart = await B.s.emitWithAck('room:start');
await sleep(200);
check(A.state!.settings.rounds === 2 && !bStart.ok, 'non-host cannot change settings or start');
A.s.emit('room:settings', { maxClicks: 5 });
await sleep(200);
check(B.state!.settings.maxClicks === 5, 'host settings change reaches everyone');
A.s.emit('room:settings', { difficulty: 'easy' });
await sleep(200);
const easyCount = B.state!.flagCount;
A.s.emit('room:settings', { difficulty: 'hard' });
await sleep(200);
check(easyCount === 68 && B.state!.flagCount === 129, `difficulty filter: easy ${easyCount}, hard ${B.state!.flagCount}`);
A.s.emit('room:settings', { difficulty: 'nightmare' } as never);
await sleep(200);
check(B.state!.settings.difficulty === 'hard', 'invalid difficulty rejected');
A.s.emit('room:settings', { difficulty: 'mixed' });

// ---- start
const rA = once<RoundStart>(A.s, 'round:start', 5000);
const rB = once<RoundStart>(B.s, 'round:start', 5000);
check((await A.s.emitWithAck('room:start')).ok, 'host started the game');
const [ra, rb] = await Promise.all([rA, rB]);
check(ra.roundId === rb.roundId && ra.pattern === rb.pattern, 'everyone gets the same flag/round');
const ans = answerFor(code, 1);
console.log(`      (round 1 answer: ${ans})`);

// ---- reveals are private
A.s.emit('reveal:click', { roundId: ra.roundId, x: 320, y: 240 });
await sleep(500);
check(A.patches.length === 1 && B.patches.length === 0, "Alice's reveal is NOT sent to Bob");

// ---- chat + answer hiding
B.s.emit('guess:submit', { roundId: rb.roundId, text: 'hello everyone' });
await sleep(400);
check(A.chat.some((m) => m.text === 'hello everyone'), 'wrong guess / chat is broadcast');

await sleep(500);
B.s.emit('guess:submit', { roundId: rb.roundId, text: `is it ${ans}?` });
await sleep(400);
check(!A.chat.some((m) => m.text.toLowerCase().includes(ans.toLowerCase())), 'message containing the answer is NOT broadcast');

await sleep(500);
const bRes = once<{ outcome: string; points: number }>(B.s, 'guess:result');
B.s.emit('guess:submit', { roundId: rb.roundId, text: ans });
const bOk = await bRes;
await sleep(300);
check(bOk.outcome === 'correct', `Bob guessed first (+${bOk.points})`);
check(
  A.chat.some((m) => m.kind === 'correct') && !A.chat.some((m) => m.text.toLowerCase().includes(ans.toLowerCase())),
  'Alice sees "guessed" notice without the answer',
);
check(A.state!.phase === 'playing', 'round continues while others still guessing');

// guessed players talk only among themselves
const before = A.chat.length;
B.s.emit('guess:submit', { roundId: rb.roundId, text: 'that was easy' });
await sleep(400);
check(A.chat.length === before, "guessed player's chat hidden from non-guessers");

// ---- late join during a round
const lateStart = once<RoundStart>(C.s, 'round:start', 3000);
const cj = await C.s.emitWithAck('room:join', { name: 'Carl', avatar: '5.2.3.0', code });
check(cj.ok && (await lateStart).roundId === ra.roundId, 'late joiner jumps into the running round');

// ---- remaining players guess → round ends early, first guesser ranks higher
await sleep(600);
const endA = once<RoundEnd>(A.s, 'round:end', 5000);
A.s.emit('guess:submit', { roundId: ra.roundId, text: ans });
C.s.emit('guess:submit', { roundId: ra.roundId, text: ans });
const end = await endA;
const pts = Object.fromEntries(end.results.map((r) => [r.name, r.points]));
check(end.answer === ans, 'round ended early when everyone guessed');
check(pts['alice2'] > pts['Alice'], `first guesser earns more (Bob ${pts['alice2']} > Alice ${pts['Alice']})`);

// ---- kick
const kicked = once(C.s, 'room:kicked', 3000);
A.s.emit('room:kick', { playerId: C.id });
await kicked;
await sleep(200);
check(!A.state!.players.some((p) => p.id === C.id), 'host kicked Carl');
const rejoin = await C.s.emitWithAck('room:join', { name: 'Carl', avatar: '5.2.3.0', code });
check(!rejoin.ok, `kicked player cannot rejoin (${rejoin.error})`);
B.s.emit('room:kick', { playerId: A.id });
await sleep(300);
check(A.state!.players.some((p) => p.id === A.id), 'non-host cannot kick');

// ---- finish round 2 → game over → back to lobby
const r2 = await once<RoundStart>(A.s, 'round:start', 10000);
const ans2 = answerFor(code, 2);
const over = once<{ results: unknown[] }>(A.s, 'game:over', 15000);
A.s.emit('guess:submit', { roundId: r2.roundId, text: ans2 });
B.s.emit('guess:submit', { roundId: r2.roundId, text: ans2 });
await over;
check(A.state!.phase === 'game_over', 'game over after 2 rounds');
A.s.emit('game:again');
await sleep(300);
check(B.state!.phase === 'lobby' && B.state!.players.every((p) => p.score === 0), 'host sends everyone back to lobby, scores reset');

// ---- host leaves → host passes on
A.s.emit('room:leave');
await sleep(300);
check(B.state!.hostId === B.id, 'host migrates when host leaves');

// ---- quick play
const D = await client();
const E = await client();
const qd = await D.s.emitWithAck('room:quick', { name: 'Dee', avatar: '1.4.4.3' });
const qe = await E.s.emitWithAck('room:quick', { name: 'Eve', avatar: '7.6.2.5' });
await sleep(300);
check(qd.ok && qe.ok && qd.data!.code === qe.data!.code, 'quick play puts strangers together');
check(qd.data!.code !== code, 'quick play never lands in a private room');
check(!!E.state?.autoStartAt, 'public room schedules auto-start with 2 players');
E.s.emit('room:leave');
await sleep(300);
check(D.state?.autoStartAt === null, 'auto-start cancelled when players drop below 2');

for (const c of [A, B, C, D, E]) c.s.disconnect();
console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED');
process.exit(failures ? 1 : 0);
