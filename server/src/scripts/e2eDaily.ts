// Daily challenge test. Server must run with DEBUG_ANSWERS=1, a fixed SESSION_SECRET,
// DAILY_MAX_PER_IP=3 and a throwaway DATA_DIR.
// Usage: tsx src/scripts/e2eDaily.ts <server-log> [url]
import fs from 'node:fs';
import { io, type Socket } from 'socket.io-client';
import type { ClientToServerEvents, DailyBoard, RevealPatch, RoundStart, ServerToClientEvents } from '@flag/shared';

type S = Socket<ServerToClientEvents, ClientToServerEvents>;
const LOG = process.argv[2];
const URL = process.argv[3] ?? 'http://localhost:3099';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const check = (cond: boolean, msg: string) => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${msg}`);
  if (!cond) failures++;
};
const once = <T>(s: S, ev: keyof ServerToClientEvents, ms = 10000) =>
  new Promise<T>((res, rej) => {
    const t = setTimeout(() => rej(new Error(`timeout ${ev}`)), ms);
    s.once(ev as never, ((d: T) => {
      clearTimeout(t);
      res(d);
    }) as never);
  });
const answer = (code: string, round: number) =>
  fs
    .readFileSync(LOG, 'utf8')
    .split('\n')
    .reverse()
    .find((l) => l.includes(`[debug-answer] ${code} r${round} `))!
    .split(`r${round} `)[1]
    .trim();
const connect = (token?: string) => io(URL, { transports: ['websocket'], forceNew: true, auth: { token } }) as S;
async function session(s: S) {
  return once<{ playerId: string; token: string }>(s, 'session');
}
const board = async (s: S) => (await s.emitWithAck('daily:board')).data as DailyBoard;

const A = connect();
const sa = await session(A);
const B = connect();
await session(B);

const b0 = await board(A);
check(b0.mine === null && b0.resetsInMs > 0 && b0.resetsInMs <= 86_400_000, `board before playing: not played, resets in ${Math.round(b0.resetsInMs / 60000)}m`);

// both start today's challenge
const aStart = once<RoundStart>(A, 'round:start');
const bStart = once<RoundStart>(B, 'round:start');
const ra = await A.emitWithAck('daily:start', { name: 'Asha', avatar: '1.1.1.1' });
const rb = await B.emitWithAck('daily:start', { name: 'Bilal', avatar: '2.2.2.2' });
check(ra.ok && rb.ok && ra.data!.code !== rb.data!.code, 'two players get their own daily rooms');
const [a1, b1] = await Promise.all([aStart, bStart]);
check(a1.maxClicks === 6 && a1.totalRounds === 5 && a1.duration === 45_000, 'fixed daily rules: 5 flags, 45s, 6 peeks');
const ansA = answer(ra.data!.code, 1);
const ansB = answer(rb.data!.code, 1);
check(ansA === ansB && a1.pattern === b1.pattern, `same first flag for everyone (${ansA})`);

// identical crop: the same click must return the exact same pixels
const pa = once<RevealPatch>(A, 'reveal:patch');
const pb = once<RevealPatch>(B, 'reveal:patch');
A.emit('reveal:click', { roundId: a1.roundId, x: 200, y: 150 });
B.emit('reveal:click', { roundId: b1.roundId, x: 200, y: 150 });
const [patchA, patchB] = await Promise.all([pa, pb]);
check(patchA.png === patchB.png, 'same zoom/offset: identical patch pixels for both players');

// progress is saved after every correct guess, not only at the end
A.emit('guess:submit', { roundId: a1.roundId, text: ansA });
await sleep(500);
const mid = await board(B);
const asha = mid.top.find((e) => e.name === 'Asha');
check(!!asha && asha.score > 0 && asha.correct === 1, `score saved mid-run (Asha ${asha?.score}, 1/5)`);

// a second attempt the same day is refused (a new tab would take over this socket, so ask on A itself)
const again = await A.emitWithAck('daily:start', { name: 'Asha', avatar: '1.1.1.1' });
check(!again.ok && /already played/.test(again.error ?? ''), 'second attempt the same day is refused');
void sa;

// play out the rest; A answers everything, B only round 1 (slower) and skips the rest by waiting
const play = async (s: S, code: string, first: RoundStart, guessFrom: number, guessTo: number, delay: number) => {
  let r = first;
  for (let round = 1; round <= 5; round++) {
    if (round > 1) r = await once<RoundStart>(s, 'round:start', 60_000);
    if (round >= guessFrom && round <= guessTo && !(s === A && round === 1)) {
      await sleep(delay);
      s.emit('guess:submit', { roundId: r.roundId, text: answer(code, round) });
    }
  }
  return once<{ results: { total: number }[] }>(s, 'game:over', 60_000);
};
const [overA, overB] = await Promise.all([
  play(A, ra.data!.code, a1, 1, 5, 300),
  play(B, rb.data!.code, b1, 1, 5, 2500),
]);
for (let r = 2; r <= 5; r++) check(answer(ra.data!.code, r) === answer(rb.data!.code, r), `flag ${r} identical for both (${answer(ra.data!.code, r)})`);
await sleep(300);
const fin = await board(A);
check(fin.mine?.finished === true && fin.mine.correct === 5, `Asha finished 5/5 with ${fin.mine?.score}`);
check(fin.top[0].name === 'Asha' && fin.top[1].name === 'Bilal' && fin.mine?.rank === 1, 'faster player ranks first');
check(overA.results[0].total === fin.mine?.score, 'leaderboard score matches the game result');
A.emit('game:again');
await sleep(500);
check((await board(A)).mine?.score === fin.mine?.score, 'game:again cannot replay the daily');

// per-IP cap (server started with DAILY_MAX_PER_IP=3): A + B used 2, one more allowed, then refused
const C = connect();
await session(C);
const D = connect();
await session(D);
const rc = await C.emitWithAck('daily:start', { name: 'Chen', avatar: '3.3.3.3' });
const rd = await D.emitWithAck('daily:start', { name: 'Dana', avatar: '4.4.4.4' });
check(rc.ok && !rd.ok && /limit/.test(rd.error ?? ''), `per-IP daily cap: 3rd allowed, 4th refused (${rd.error})`);

for (const s of [A, B, C, D]) s.disconnect();
void overB;
console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED');
process.exit(failures ? 1 : 0);
