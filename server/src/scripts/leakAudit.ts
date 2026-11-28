// Attacker's-eye audit: record EVERYTHING the browser receives during a round (raw socket frames,
// patch PNG bytes, HTTP responses) and search it for the answer in any form.
// Needs a dev server started with DEBUG_ANSWERS=1. Usage: tsx src/scripts/leakAudit.ts <server-log> [url]
import fs from 'node:fs';
import { io, type Socket } from 'socket.io-client';
import type { ClientToServerEvents, RevealPatch, RoundStart, ServerToClientEvents } from '@flag/shared';
import { COUNTRIES } from '../countries.js';
import { normalize } from '../guess.js';

type S = Socket<ServerToClientEvents, ClientToServerEvents>;
const LOG = process.argv[2];
const URL = process.argv[3] ?? 'http://localhost:3099';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let leaks = 0;
const report = (ok: boolean, msg: string) => {
  console.log(`${ok ? 'PASS' : 'LEAK'}  ${msg}`);
  if (!ok) leaks++;
};
const answerFor = (code: string, round: number) =>
  fs.readFileSync(LOG, 'utf8').split('\n').reverse().find((l) => l.includes(`[debug-answer] ${code} r${round} `))!.split(`r${round} `)[1].trim();

function connect(): { s: S; frames: string[] } {
  const s = io(URL, { transports: ['websocket'], forceNew: true }) as S;
  const frames: string[] = [];
  s.io.on('packet', (p: { data?: unknown }) => frames.push(JSON.stringify(p.data ?? p)));
  s.io.engine?.on('packet', (p: { data?: unknown }) => frames.push(String(p.data ?? '')));
  s.on('connect', () => s.io.engine.on('packet', (p: { data?: unknown }) => frames.push(String(p.data ?? ''))));
  return { s, frames };
}

/** Every way the answer could show up in what the client received. */
function findLeak(blob: string, countryName: string): string | null {
  const c = COUNTRIES.find((x) => x.name === countryName)!;
  const lower = blob.toLowerCase();
  const flat = normalize(blob);
  if (lower.includes(countryName.toLowerCase())) return `name "${countryName}"`;
  for (const a of c.accepted) if (a.length >= 4 && flat.includes(a)) return `alias "${a}"`;
  for (const needle of [`${c.code}.svg`, `"code":"${c.code}"`, `/flags/${c.code}`, `"country":"${c.code}"`]) {
    if (lower.includes(needle)) return `code "${needle}"`;
  }
  return null;
}

/** Chunk types, plus the raw bytes of any non-pixel chunk so we can prove it's identical for every flag. */
function pngChunks(dataUrl: string): string[] {
  const buf = Buffer.from(dataUrl.split(',')[1], 'base64');
  const out: string[] = [];
  for (let i = 8; i < buf.length; ) {
    const len = buf.readUInt32BE(i);
    const type = buf.toString('ascii', i + 4, i + 8);
    out.push(['IDAT', 'IHDR', 'IEND'].includes(type) ? type : `${type}:${buf.subarray(i + 8, i + 8 + len).toString('hex')}`);
    i += 12 + len;
  }
  return out;
}

// ---------------- solo: 3 rounds ----------------
const { s, frames } = connect();
await new Promise((r) => s.once('session', r));
const patches: RevealPatch[] = [];
s.on('reveal:patch', (p) => patches.push(p));
const startP = new Promise<RoundStart>((r) => s.once('round:start', r));
const created = await s.emitWithAck('solo:start', {
  name: 'Auditor',
  avatar: '1.1.1.1',
  settings: { rounds: 3, roundTime: 30, maxClicks: 12 },
});
const code = created.data!.code;
let r: RoundStart = await startP;
const seenChunks = new Set<string>();
for (let round = 1; round <= 3; round++) {
  if (round > 1) r = await new Promise<RoundStart>((res) => s.once('round:start', res));
  const answer = answerFor(code, round);
  const from = frames.length;
  for (let i = 0; i < 12; i++) {
    s.emit('reveal:click', { roundId: r.roundId, x: 40 + i * 50, y: 60 + (i % 4) * 110 });
    await sleep(320);
  }
  await sleep(600);
  // a wrong guess and a near miss: their results must not reveal the answer either
  const sent = ['atlantis', answer.slice(0, -1)];
  for (const t of sent) {
    s.emit('guess:submit', { roundId: r.roundId, text: t });
    await sleep(600);
  }
  // the server may echo the player's OWN text back ("'Saudi Arabi' is very close!"); that's not a leak,
  // so strip what we typed ourselves before searching
  let during = frames.slice(from).join('\n');
  for (const t of sent) during = during.split(t).join('<own-text>');
  const hit = findLeak(during, answer);
  report(!hit, `round ${round}: ${frames.length - from} frames before answering contain no trace of the answer (${answer})${hit ? ` → found ${hit}` : ''}`);
  for (const p of patches.splice(0)) pngChunks(p.png).forEach((c) => seenChunks.add(c));
  const endP = new Promise((res) => s.once('round:end', res));
  s.emit('guess:submit', { roundId: r.roundId, text: answer });
  await endP;
}
// pHYs (pixel density) is fine as long as it is the same constant for every flag; anything text-like is not
const meta = [...seenChunks].filter((c) => !['IHDR', 'IDAT', 'IEND'].includes(c));
const onlyConstantDensity = meta.every((c) => c.startsWith('pHYs:')) && meta.length <= 1;
report(onlyConstantDensity, `patch PNGs carry no identifying metadata (extra chunks across all flags: ${meta.join(', ') || 'none'})`);
s.disconnect();

// ---------------- multiplayer: does anyone else's correct guess leak it? ----------------
const A = connect();
const B = connect();
await Promise.all([new Promise((r) => A.s.once('session', r)), new Promise((r) => B.s.once('session', r))]);
const room = await A.s.emitWithAck('room:create', { name: 'Alpha', avatar: '1.1.1.1', isPublic: false, settings: { rounds: 1, roundTime: 30 } });
await B.s.emitWithAck('room:join', { name: 'Bravo', avatar: '2.2.2.2', code: room.data!.code });
const rs = new Promise<RoundStart>((res) => A.s.once('round:start', res));
await A.s.emitWithAck('room:start');
const ra = await rs;
const ans = answerFor(room.data!.code, 1);
const fromA = A.frames.length;
B.s.emit('guess:submit', { roundId: ra.roundId, text: ans }); // B gets it right
await sleep(800);
B.s.emit('guess:submit', { roundId: ra.roundId, text: `it was ${ans} lol` }); // B tries to tell everyone
await sleep(800);
const hitA = findLeak(A.frames.slice(fromA).join('\n'), ans);
report(!hitA, `opponent guessing correctly (and trying to spoil it in chat) leaks nothing to others${hitA ? ` → found ${hitA}` : ''}`);
A.s.disconnect();
B.s.disconnect();

// ---------------- brute force: try every country with the right letter count ----------------
{
  const { s: bot } = connect();
  await new Promise((r) => bot.once('session', r));
  const st = new Promise<RoundStart>((res) => bot.once('round:start', res));
  const made = await bot.emitWithAck('solo:start', { name: 'BruteBot', avatar: '3.3.3.3', settings: { rounds: 1, roundTime: 60 } });
  const rr = await st;
  const answer = answerFor(made.data!.code, 1);
  const shape = (n: string) => [...n].map((c) => (/\p{L}|\p{N}/u.test(c) ? '_' : c)).join('');
  const wrong = COUNTRIES.filter((c) => c.sovereign && shape(c.name) === rr.pattern && c.name !== answer).map((c) => c.name);
  // pad with other countries if the pattern group is small, then put the real answer 11th
  const fillers = COUNTRIES.filter((c) => c.name !== answer && !wrong.includes(c.name)).map((c) => c.name);
  const tries = [...wrong, ...fillers].slice(0, 10).concat(answer);
  const results: string[] = [];
  bot.on('guess:result', (g) => results.push(g.outcome));
  for (const t of tries) {
    bot.emit('guess:submit', { roundId: rr.roundId, text: t });
    await sleep(550); // stay under the rate limit so every guess is actually evaluated
  }
  await sleep(500);
  report(
    results.length === 11 && results[10] === 'locked' && !results.includes('correct'),
    `brute force capped: the answer on try #11 is not even checked (${results.slice(-2).join(' → ')})`,
  );
  bot.disconnect();
}

// ---------------- static/HTTP surface ----------------
const html = await fetch(URL).then((x) => x.text());
const jsPath = /src="(\/assets\/[^"]+\.js)"/.exec(html)?.[1];
const js = jsPath ? await fetch(URL + jsPath).then((x) => x.text()) : '';
report(!/world-countries|altSpellings|"cca2"/.test(js), 'client JS bundle contains no country/answer database');
report(!/DEBUG_ANSWERS|debug-answer/.test(js), 'client JS bundle contains no debug hooks');

console.log(leaks ? `\n${leaks} LEAK(S) FOUND` : '\nNO LEAKS FOUND');
process.exit(leaks ? 1 : 0);
