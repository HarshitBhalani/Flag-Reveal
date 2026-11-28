// Abuse / hardening tests. Run against a dev server on a spare port:
//   PORT=3099 node --import tsx src/index.ts   then   tsx src/scripts/e2eSecurity.ts http://localhost:3099
import { io, type Socket } from 'socket.io-client';
import type { ChatMessage, ClientToServerEvents, RoomState, ServerToClientEvents } from '@flag/shared';

type S = Socket<ServerToClientEvents, ClientToServerEvents>;
const URL = process.argv[2] ?? 'http://localhost:3099';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const check = (cond: boolean, msg: string) => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${msg}`);
  if (!cond) failures++;
};
interface Client {
  s: S;
  id: string;
  chat: ChatMessage[];
  state: RoomState | null;
  kicked: boolean;
}
async function client(): Promise<Client> {
  const s = io(URL, { transports: ['websocket'], forceNew: true, reconnection: false }) as S;
  const c: Client = { s, id: '', chat: [], state: null, kicked: false };
  s.on('chat:message', (m) => c.chat.push(m));
  s.on('room:state', (st) => (c.state = st));
  s.on('room:kicked', () => (c.kicked = true));
  c.id = await new Promise<string>((res) => s.once('session', (x) => res(x.playerId)));
  return c;
}
const av = '2.3.1.0';

// ---------- names ----------
const n = await client();
const r1 = await n.s.emitWithAck('room:create', { name: 'Chutiya99', avatar: av, isPublic: false });
check(!r1.ok && r1.error === 'Please pick a different name', 'offensive name rejected');
const r2 = await n.s.emitWithAck('room:create', { name: 'Ana', avatar: '99.0.0.0', isPublic: false });
check(!r2.ok, 'out-of-range avatar part rejected');
n.s.disconnect();

// ---------- chat moderation ----------
const A = await client();
const B = await client();
const C = await client();
const room = await A.s.emitWithAck('room:create', { name: 'Host', avatar: av, isPublic: false });
const code = room.data!.code;
await B.s.emitWithAck('room:join', { name: 'Bee', avatar: av, code });
await C.s.emitWithAck('room:join', { name: 'Cee', avatar: av, code });
await sleep(200);

B.s.emit('guess:submit', { roundId: 'lobby', text: 'what the fuck is this' });
await sleep(300);
const seen = A.chat.find((m) => m.name === 'Bee');
check(!!seen && !seen.text.includes('fuck') && seen.text.includes('****'), `profanity masked for others: "${seen?.text}"`);

B.s.emit('guess:submit', { roundId: 'lobby', text: 'same thing' });
await sleep(600);
B.s.emit('guess:submit', { roundId: 'lobby', text: 'same thing' });
await sleep(300);
check(A.chat.filter((m) => m.text === 'same thing').length === 1, 'duplicate message within 4s not re-broadcast');

// ---------- flood → mute ----------
for (let i = 0; i < 25; i++) C.s.emit('guess:submit', { roundId: 'lobby', text: `spam ${i}` });
await sleep(400);
check(C.chat.some((m) => m.kind === 'warn' && m.text.includes('muted')), 'flooding player gets muted');
await sleep(2500); // let the rate-limit bucket refill
const before = A.chat.length;
C.s.emit('guess:submit', { roundId: 'lobby', text: 'can anyone hear me' });
await sleep(400);
check(A.chat.length === before && C.chat.some((m) => m.text === 'can anyone hear me'), 'muted player sees own message, others do not');

// ---------- vote kick ----------
B.s.emit('room:votekick', { playerId: C.id });
await sleep(300);
check(A.chat.some((m) => m.text.includes('voted to kick Cee (1/2)')), 'vote-kick shows progress 1/2');
B.s.emit('room:votekick', { playerId: C.id });
await sleep(300);
check(!C.kicked, 'repeated vote from same player does not count twice');
A.s.emit('room:votekick', { playerId: C.id });
await sleep(400);
check(C.kicked && !A.state!.players.some((p) => p.id === C.id), 'majority vote kicks the player');

// vote-kick the host
const D = await client();
await D.s.emitWithAck('room:join', { name: 'Dee', avatar: av, code });
await sleep(200);
B.s.emit('room:votekick', { playerId: A.id });
D.s.emit('room:votekick', { playerId: A.id });
await sleep(400);
check(A.kicked && B.state!.hostId !== A.id, 'abusive host can be vote-kicked, host migrates');

// ---------- malformed / hostile payloads ----------
const E = await client();
const junk: [keyof ClientToServerEvents, unknown][] = [
  ['reveal:click', { roundId: 'x', x: 'ten', y: null }],
  ['reveal:click', { roundId: { $gt: '' }, x: 1, y: 1 }],
  ['guess:submit', { roundId: 'lobby', text: { toString: 1 } }],
  ['guess:submit', null],
  ['room:join', { name: 'x'.repeat(500), avatar: av, code: 'AAAAAA' }],
  ['room:settings', { rounds: -5, __proto__: { admin: true } }],
  ['room:kick', 'not-an-object'],
  ['solo:start', { name: 'Ok', avatar: av, settings: { rounds: 5, extra: 1 } }],
];
const rawEmit = E.s as unknown as { emit: (event: string, payload: unknown) => void };
for (const [ev, payload] of junk) rawEmit.emit(ev, payload);
await sleep(500);
check(E.s.connected, 'junk payloads are ignored without disconnecting or crashing');

let dropped = false;
E.s.on('disconnect', () => (dropped = true));
E.s.emit('guess:submit', { roundId: 'lobby', text: 'x'.repeat(10_000) });
await sleep(800);
check(dropped, 'oversized message (>4KB) closes the socket');
const health = await fetch(`${URL}/healthz`).then((r) => r.json());
check(health.ok === true, `server still healthy (rss ${health.rssMB}MB, lag ${health.lagMs}ms)`);

// ---------- per-IP room creation limit ----------
const makers = await Promise.all(Array.from({ length: 5 }, client));
let created = 0;
let refused = 0;
for (let i = 0; i < 20; i++) {
  const m = makers[i % makers.length];
  const r = await m.s.emitWithAck('solo:start', { name: 'Maker', avatar: av });
  if (r.ok) created++;
  else refused++;
}
check(refused > 0 && created <= 15, `per-IP creation limit: ${created} created, ${refused} refused (5 sockets)`);

// ---------- per-IP connection cap ----------
const extra: S[] = [];
let rejected = 0;
await Promise.all(
  Array.from({ length: 45 }, async () => {
    const s = io(URL, { transports: ['websocket'], forceNew: true, reconnection: false }) as S;
    extra.push(s);
    await new Promise<void>((res) => {
      s.once('connect', () => res());
      s.once('connect_error', () => {
        rejected++;
        res();
      });
    });
  }),
);
check(rejected > 0, `per-IP connection cap enforced (${rejected} of 45 extra refused)`);

for (const s of extra) s.disconnect();
for (const c of [A, B, C, D, ...makers]) c.s.disconnect();
console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED');
process.exit(failures ? 1 : 0);
