// Load test: N rooms × M bots playing at the same time.
// Start the server with relaxed per-IP limits (all bots share one IP):
//   PORT=3099 MAX_CONN_PER_IP=5000 IP_CREATE_BURST=5000 node --import tsx src/index.ts
// Then: tsx src/scripts/loadTest.ts http://localhost:3099 50 8 40
import { io, type Socket } from 'socket.io-client';
import type { ClientToServerEvents, RoundStart, ServerToClientEvents } from '@flag/shared';

type S = Socket<ServerToClientEvents, ClientToServerEvents>;
const URL = process.argv[2] ?? 'http://localhost:3099';
const ROOMS = Number(process.argv[3] ?? 50);
const PER_ROOM = Number(process.argv[4] ?? 8);
const SECONDS = Number(process.argv[5] ?? 40);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const AV = '4.1.2.3';

const latencies: number[] = [];
let patches = 0;
let guesses = 0;
let errors = 0;
const sockets: S[] = [];
const lags: number[] = [];

function connect(): Promise<S> {
  return new Promise((res, rej) => {
    const s = io(URL, { transports: ['websocket'], forceNew: true, reconnection: false }) as S;
    s.once('session', () => res(s));
    s.once('connect_error', (e) => {
      errors++;
      rej(e);
    });
    sockets.push(s);
  });
}

/** Bot behaviour: click every ~1s (measuring patch latency) and guess wrong every ~2s. */
function play(s: S) {
  let roundId = '';
  let timers: NodeJS.Timeout[] = [];
  s.on('round:start', (r: RoundStart) => {
    roundId = r.roundId;
    timers.forEach(clearTimeout);
    timers = [];
    for (let i = 0; i < r.maxClicks; i++) {
      timers.push(
        setTimeout(() => {
          const sent = performance.now();
          const onPatch = () => latencies.push(performance.now() - sent);
          s.once('reveal:patch', onPatch);
          s.emit('reveal:click', { roundId, x: rnd(10, 630), y: rnd(10, 470) });
        }, 600 + i * rnd(900, 1300)),
      );
    }
    for (let i = 0; i < 6; i++) {
      timers.push(
        setTimeout(() => {
          guesses++;
          s.emit('guess:submit', { roundId, text: `guess ${Math.floor(rnd(0, 1e6))}` });
        }, 1500 + i * rnd(1800, 2600)),
      );
    }
  });
  s.on('reveal:patch', () => patches++);
}

console.log(`Spinning up ${ROOMS} rooms × ${PER_ROOM} players = ${ROOMS * PER_ROOM} sockets…`);
const t0 = performance.now();
await Promise.all(
  Array.from({ length: ROOMS }, async (_, r) => {
    await sleep(r * 30); // stagger a little like real traffic
    const host = await connect();
    const created = await host.emitWithAck('room:create', {
      name: `Host${r}`,
      avatar: AV,
      isPublic: false,
      settings: { rounds: 5, roundTime: 30, maxClicks: 10 },
    });
    if (!created.ok) {
      errors++;
      return;
    }
    play(host);
    for (let p = 1; p < PER_ROOM; p++) {
      const s = await connect();
      const j = await s.emitWithAck('room:join', { name: `Bot${r}x${p}`, avatar: AV, code: created.data!.code });
      if (!j.ok) errors++;
      play(s);
    }
    const st = await host.emitWithAck('room:start');
    if (!st.ok) errors++;
  }),
);
console.log(`All rooms started in ${Math.round(performance.now() - t0)}ms`);

const end = Date.now() + SECONDS * 1000;
while (Date.now() < end) {
  await sleep(2000);
  const h = await fetch(`${URL}/healthz`).then((r) => r.json());
  lags.push(h.lagMs);
  process.stdout.write(`  t+${Math.round((SECONDS * 1000 - (end - Date.now())) / 1000)}s patches=${patches} rss=${h.rssMB}MB lag=${h.lagMs}ms\n`);
}

const sorted = [...latencies].sort((a, b) => a - b);
const pct = (p: number) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))].toFixed(0) : '–');
console.log('\n=== results ===');
console.log(`sockets: ${sockets.length}, connect/join errors: ${errors}`);
console.log(`reveal patches: ${patches} (${(patches / SECONDS).toFixed(0)}/s), wrong guesses sent: ${guesses}`);
console.log(`patch latency ms: p50 ${pct(50)}  p95 ${pct(95)}  p99 ${pct(99)}  max ${pct(100)}`);
console.log(`event-loop lag ms: max ${Math.max(...lags)}  avg ${(lags.reduce((a, b) => a + b, 0) / lags.length).toFixed(0)}`);
for (const s of sockets) s.disconnect();
process.exit(0);
