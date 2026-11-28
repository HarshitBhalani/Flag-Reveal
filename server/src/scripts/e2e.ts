// End-to-end smoke test against a running dev server started with DEBUG_ANSWERS=1.
// Usage: tsx src/scripts/e2e.ts <path-to-server-log> [url]
import fs from 'node:fs';
import { io, type Socket } from 'socket.io-client';
import type { ClientToServerEvents, RevealPatch, RoundEnd, RoundStart, ServerToClientEvents } from '@flag/shared';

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
function answerFor(code: string, round: number): string {
  const lines = fs.readFileSync(LOG, 'utf8').split('\n');
  const line = lines.reverse().find((l) => l.includes(`[debug-answer] ${code} r${round} `));
  if (!line) throw new Error('answer not in log');
  return line.split(`r${round} `)[1].trim();
}

const connect = (token?: string) => io(URL, { transports: ['websocket'], auth: { token }, forceNew: true }) as S;

const s = connect();
const session = await once<{ playerId: string; token: string }>(s, 'session');
check(!!session.token, 'got guest session token');

// invalid input is rejected (separate socket: these attempts also burn its rate limit)
{
  const b = connect();
  await once(b, 'session');
  const bad = await b.emitWithAck('solo:start', { name: '<script>', avatar: '0.1.0.1' } as never);
  check(!bad.ok, `rejects HTML-ish name (${bad.error})`);
  const bad2 = await b.emitWithAck('solo:start', { name: 'Tester', avatar: '💀' } as never);
  check(!bad2.ok, 'rejects unknown avatar');
  const bad3 = await b.emitWithAck('solo:start', { name: 'Tester', avatar: '0.1.0.1', settings: { rounds: 999 } } as never);
  check(!bad3.ok, 'rejects out-of-range settings');
  const bad4 = await b.emitWithAck('solo:start', { name: 'Tester', avatar: '0.1.0.1' });
  check(!bad4.ok && bad4.error === 'Slow down!', 'room-create rate limit after burst');
  b.disconnect();
}

const patches: RevealPatch[] = [];
s.on('reveal:patch', (p) => patches.push(p));

const startP = once<RoundStart>(s, 'round:start');
const ok = await s.emitWithAck('solo:start', {
  name: 'Tester',
  avatar: '0.1.0.1',
  settings: { rounds: 2, roundTime: 30, maxClicks: 3 },
});
check(ok.ok, 'solo game started');
const code = ok.data!.code;
const r1 = await startP;
const ans1 = answerFor(code, 1);
console.log(`      (round 1 answer from server log: ${ans1})`);

// --- the answer must not leak in the round:start payload
const payload = JSON.stringify(r1).toLowerCase();
check(!payload.includes(ans1.toLowerCase()), 'round:start does not contain the answer');
check(/^[_ \-',.()]+$/.test(r1.pattern), `pattern is blanks only: "${r1.pattern}"`);
check([...r1.pattern].filter((c) => c === '_').length === [...ans1].filter((c) => /\p{L}|\p{N}/u.test(c)).length, 'pattern letter count matches');

// --- out-of-bounds click is ignored
s.emit('reveal:click', { roundId: r1.roundId, x: 9999, y: 10 });
s.emit('reveal:click', { roundId: 'fake-round', x: 10, y: 10 });
await sleep(400);
check(patches.length === 0, 'out-of-bounds / wrong-round clicks ignored');

// --- click limit is enforced (5 clicks, limit 3)
for (let i = 0; i < 5; i++) {
  s.emit('reveal:click', { roundId: r1.roundId, x: 100 + i * 80, y: 200 });
  await sleep(350);
}
await sleep(500);
check(patches.length === 3, `click limit enforced (got ${patches.length} patches)`);
check(patches.every((p) => p.w <= 61 && p.h <= 61 && p.png.startsWith('data:image/png;base64,')), 'patches are small circles only');
check(patches.at(-1)?.clicksLeft === 0, 'clicksLeft reaches 0');

// --- wrong guess
s.emit('guess:submit', { roundId: r1.roundId, text: 'zzzzzz' });
const g1 = await once<{ outcome: string }>(s, 'guess:result');
check(g1.outcome === 'wrong', 'wrong guess → wrong');

// --- close guess (drop last letter of a long-enough name)
if (ans1.length >= 6) {
  await sleep(600);
  s.emit('guess:submit', { roundId: r1.roundId, text: ans1.slice(0, -1) });
  const g = await once<{ outcome: string }>(s, 'guess:result');
  check(g.outcome === 'close', `near-miss "${ans1.slice(0, -1)}" → close`);
}

// --- correct guess (case/accents don't matter) → solo round ends early
await sleep(600);
const endP = once<RoundEnd>(s, 'round:end');
s.emit('guess:submit', { roundId: r1.roundId, text: `  ${ans1.toUpperCase()} ` });
const g2 = await once<{ outcome: string; points: number }>(s, 'guess:result');
check(g2.outcome === 'correct' && g2.points > 0, `correct guess → +${g2.points}`);
const end1 = await endP;
check(end1.answer === ans1 && end1.flagPng.startsWith('data:image/png'), 'round:end reveals answer + full flag');

// --- round 2: reconnect keeps state
const r2 = await once<RoundStart>(s, 'round:start', 10000);
patches.length = 0;
s.emit('reveal:click', { roundId: r2.roundId, x: 320, y: 240 });
await sleep(500);
check(patches.length === 1, 'round 2 click revealed');
s.disconnect();
await sleep(300);
const s2 = connect(session.token);
const replay: RevealPatch[] = [];
s2.on('reveal:patch', (p) => replay.push(p));
const again = await once<RoundStart>(s2, 'round:start');
await sleep(300);
check(again.roundId === r2.roundId && replay.length === 1, 'reconnect resumes same round with my reveals');

// --- rate limit: 15 guesses at once
let results = 0;
s2.on('guess:result', () => results++);
for (let i = 0; i < 15; i++) s2.emit('guess:submit', { roundId: r2.roundId, text: `nope${i}` });
await sleep(800);
check(results < 15, `rate limit kicks in (${results}/15 processed)`);

// --- finish game
await sleep(1000);
const ans2 = answerFor(code, 2);
const overP = once<{ results: { total: number }[] }>(s2, 'game:over', 15000);
s2.emit('guess:submit', { roundId: r2.roundId, text: ans2 });
const over = await overP;
check(over.results[0].total > g2.points, `game over with total ${over.results[0].total}`);

s2.disconnect();
console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED');
process.exit(failures ? 1 : 0);
