import express from 'express';
import helmet from 'helmet';
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Server } from 'socket.io';
import type { ZodType } from 'zod';
import type { ClientToServerEvents, ServerToClientEvents } from '@flag/shared';
import { DAILY_SETTINGS } from '@flag/shared';
import { COUNTRIES, COUNTRY_OPTIONS, FLAG_DIR } from './countries.js';
import { buildBoard, dailyPlan, dayKey } from './daily.js';
import { closeDb, pruneOld, saveDaily, startDaily } from './db.js';
import { startKeepAlive } from './keepAlive.js';
import { warmFlags } from './flags.js';
import { issue, verify } from './identity.js';
import { Bucket, ConnCounter, LIMITS } from './rateLimit.js';
import { RoomManager } from './rooms.js';
import {
  clickSchema,
  createRoomSchema,
  guessSchema,
  joinRoomSchema,
  kickSchema,
  profileSchema,
  settingsSchema,
  soloStartSchema,
} from './schemas.js';

const PORT = Number(process.env.PORT) || 3001;
const PROD = process.env.NODE_ENV === 'production';
const TRUST_PROXY = process.env.TRUST_PROXY === '1';
const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS ?? 'http://localhost:5173')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);
// generous: a whole classroom/office can share one public IP
const MAX_CONN_PER_IP = Number(process.env.MAX_CONN_PER_IP) || 40;
const IP_CREATE_BURST = Number(process.env.IP_CREATE_BURST) || 12;

// ---------- HTTP ----------
const app = express();
app.disable('x-powered-by');
// The bundle bakes NODE_ENV in at build time, but Express reads it at runtime: tell it explicitly.
app.set('env', PROD ? 'production' : 'development');
if (TRUST_PROXY) app.set('trust proxy', 1);
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        imgSrc: ["'self'", 'data:'],
        connectSrc: ["'self'", 'ws:', 'wss:'],
        styleSrc: ["'self'", "'unsafe-inline'"],
        scriptSrc: ["'self'"],
        fontSrc: ["'self'"],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
        frameAncestors: ["'none'"],
        // everything is same-origin, so there is nothing to upgrade; leaving this on breaks plain-http setups
        upgradeInsecureRequests: null,
      },
    },
  }),
);
app.get('/healthz', (_req, res) =>
  res.json({ ok: true, flags: COUNTRIES.length, rssMB: Math.round(process.memoryUsage().rss / 1e6), lagMs: loopLag }),
);

// Country list for the profile picker + flag images for avatar badges.
// (Flags are public anyway; the round's flag identity never leaves the server, so this leaks nothing.)
const countriesJson = JSON.stringify(COUNTRY_OPTIONS);
app.get('/api/countries', (_req, res) => {
  res.setHeader('Cache-Control', 'public, max-age=86400');
  res.type('json').send(countriesJson);
});
app.use(
  '/flags',
  express.static(FLAG_DIR, {
    index: false,
    fallthrough: false, // unknown flag → 404, never the SPA page
    setHeaders: (res) => res.setHeader('Cache-Control', 'public, max-age=2592000, immutable'),
  }),
);

// event-loop lag sampler: the best single signal that the server is overloaded
let loopLag = 0;
{
  let last = performance.now();
  setInterval(() => {
    const now = performance.now();
    loopLag = Math.max(0, Math.round(now - last - 500));
    last = now;
  }, 500).unref();
}

const clientDist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../client/dist');
function cacheHeaders(res: express.Response, file: string) {
  if (file.includes(`${path.sep}assets${path.sep}`)) {
    // Vite output is content-hashed → safe to cache forever
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  } else if (/\.html(\.br|\.gz)?$/.test(file)) {
    res.setHeader('Cache-Control', 'no-cache');
  } else {
    res.setHeader('Cache-Control', 'public, max-age=604800'); // fonts, favicon
  }
}

if (fs.existsSync(clientDist)) {
  // Serve the .br / .gz files produced at build time when the browser accepts them.
  const ENCODINGS: [string, string][] = [
    ['br', '.br'],
    ['gzip', '.gz'],
  ];
  app.use((req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    const m = /\.(js|css|svg)$/.exec(req.path);
    if (!m) return next();
    const accept = String(req.headers['accept-encoding'] ?? '');
    for (const [enc, ext] of ENCODINGS) {
      if (!accept.includes(enc)) continue;
      const file = path.join(clientDist, req.path + ext);
      if (!file.startsWith(clientDist + path.sep) || !fs.existsSync(file)) continue;
      res.setHeader('Content-Encoding', enc);
      res.setHeader('Vary', 'Accept-Encoding');
      res.type(m[1]);
      cacheHeaders(res, file);
      return res.sendFile(file);
    }
    next();
  });
  app.use(express.static(clientDist, { index: false, setHeaders: cacheHeaders }));
  // SPA fallback only for page-like paths; a missing /assets/x.js must be a real 404, not HTML
  app.get(/^\/(?!socket\.io|api\/|flags\/)[^.]*$/, (_req, res) => {
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(path.join(clientDist, 'index.html'));
  });
} else if (PROD) {
  console.warn(`[http] ${clientDist} not found — run "npm run build" first`);
}

// Last in the chain: plain-text errors only. Never send stack traces or file paths to the browser.
app.use((_req: express.Request, res: express.Response) => {
  res.status(404).type('text/plain').send('Not found');
});
app.use((err: Error & { status?: number; statusCode?: number }, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  const status = err.status ?? err.statusCode ?? 500;
  if (status >= 500) console.error('[http]', err);
  if (res.headersSent) return;
  const text = status === 404 ? 'Not found' : status === 403 ? 'Forbidden' : status < 500 ? 'Bad request' : 'Something went wrong';
  res.status(status).type('text/plain').send(text);
});

const server = http.createServer(app);

// ---------- Socket.IO ----------
const io = new Server<ClientToServerEvents, ServerToClientEvents>(server, {
  maxHttpBufferSize: 4_000, // no client message needs more than a few hundred bytes
  pingInterval: 20_000,
  pingTimeout: 20_000,
  cors: PROD ? { origin: ALLOWED_ORIGINS } : { origin: true },
  allowRequest: (req, cb) => {
    // block cross-site websocket hijacking in production
    const origin = req.headers.origin;
    if (!PROD || !origin) return cb(null, true);
    const host = req.headers.host;
    cb(null, ALLOWED_ORIGINS.includes(origin) || origin === `https://${host}` || origin === `http://${host}`);
  },
});

const rooms = new RoomManager(io);
const conns = new ConnCounter(MAX_CONN_PER_IP);

// Room creation is limited per IP as well as per socket, so opening many tabs doesn't help.
const ipCreate = new Map<string, Bucket>();
function ipMayCreate(ip: string): boolean {
  let b = ipCreate.get(ip);
  if (!b) ipCreate.set(ip, (b = new Bucket(IP_CREATE_BURST, 1 / 15))); // burst, then 1 every 15s
  return b.take();
}
setInterval(() => ipCreate.clear(), 30 * 60_000).unref();
pruneOld(dayKey());
setInterval(() => pruneOld(dayKey()), 6 * 3600_000).unref();

process.on('unhandledRejection', (e) => console.error('[unhandledRejection]', e));
process.on('uncaughtException', (e) => {
  console.error('[uncaughtException]', e);
  process.exit(1); // state may be corrupt: let the process manager restart us
});

function clientIp(socket: { handshake: { address: string; headers: Record<string, unknown> } }) {
  if (TRUST_PROXY) {
    // Use the RIGHTMOST entry: it was appended by our own proxy. Entries to the left come from
    // the client and can be forged to dodge per-IP limits.
    const xff = socket.handshake.headers['x-forwarded-for'];
    if (typeof xff === 'string') {
      const last = xff.split(',').pop()?.trim();
      if (last) return last;
    }
  }
  return socket.handshake.address;
}

io.use((socket, next) => {
  const ip = clientIp(socket);
  if (!conns.add(ip)) return next(new Error('Too many connections'));
  socket.data.ip = ip;
  const existing = verify(socket.handshake.auth?.token);
  if (existing) socket.data.playerId = existing;
  else {
    const s = issue();
    socket.data.playerId = s.playerId;
    socket.data.newToken = s.token;
  }
  next();
});

io.on('connection', (socket) => {
  const playerId: string = socket.data.playerId;
  socket.emit('session', { playerId, token: socket.data.newToken ?? socket.handshake.auth.token });

  // If this player is the same guest from before (refresh / reconnect), put them back.
  const prev = rooms.roomOf(playerId);
  if (prev) {
    // only one live socket per player: kick the older tab
    const old = prev.players.get(playerId)?.socketId;
    if (old && old !== socket.id) io.sockets.sockets.get(old)?.disconnect(true);
    prev.reattach(socket, playerId);
  }

  const flood = LIMITS.any();
  const buckets = { click: LIMITS.click(), guess: LIMITS.guess(), room: LIMITS.room(), control: LIMITS.control() };

  /** Wraps a handler with flood protection, per-event rate limit and schema validation. */
  function on<T>(
    event: keyof ClientToServerEvents,
    bucket: Bucket | null,
    schema: ZodType<T> | null,
    fn: (data: T, ack?: (a: unknown) => void) => unknown,
  ) {
    socket.on(event, async (...args: unknown[]) => {
      // events without a payload (e.g. room:start) send the ack callback as the only argument
      const last = args[args.length - 1];
      const ack = typeof last === 'function' ? (last as (a: unknown) => void) : undefined;
      const raw = typeof args[0] === 'function' ? undefined : args[0];
      if (!flood.take() || (bucket && !bucket.take())) {
        // repeatedly hammering chat/guess gets the player muted for a while
        if (event === 'guess:submit') rooms.roomOf(playerId)?.noteFlood(playerId);
        ack?.({ ok: false, error: 'Slow down!' });
        return;
      }
      let data = raw as T;
      if (schema) {
        const parsed = schema.safeParse(raw);
        if (!parsed.success) {
          ack?.({ ok: false, error: parsed.error.issues[0]?.message ?? 'Invalid input' });
          return;
        }
        data = parsed.data;
      }
      try {
        await fn(data, ack);
      } catch (e) {
        console.error(`[${event}]`, e);
        ack?.({ ok: false, error: (e as Error).message || 'Server error' });
      }
    });
  }

  const ip: string = socket.data.ip;

  on('solo:start', buckets.room, soloStartSchema, (d, ack) => {
    if (!ipMayCreate(ip)) return ack?.({ ok: false, error: 'Too many games started from your network, wait a minute' });
    const room = rooms.create('solo', playerId, false, d.settings);
    rooms.join(room, socket, playerId, ip, d);
    room.start();
    ack?.({ ok: true, data: { code: room.code } });
  });

  on('daily:start', buckets.room, profileSchema, (d, ack) => {
    const plan = dailyPlan();
    const res = startDaily(plan.day, playerId, ip, d.name, d.avatar, d.country);
    if (res === 'played') return ack?.({ ok: false, error: "You've already played today's challenge. Come back tomorrow!" });
    if (res === 'ip-limit') return ack?.({ ok: false, error: 'Daily challenge limit reached for your network today' });
    const room = rooms.create('daily', playerId, false, DAILY_SETTINGS);
    room.daily = {
      plan,
      onProgress: (p, finished) => saveDaily(plan.day, p.id, p.score, p.correct, finished),
    };
    rooms.join(room, socket, playerId, ip, d);
    room.start();
    ack?.({ ok: true, data: { code: room.code } });
  });

  on('daily:board', buckets.control, null, (_d, ack) => ack?.({ ok: true, data: buildBoard(playerId) }));

  on('room:create', buckets.room, createRoomSchema, (d, ack) => {
    if (!ipMayCreate(ip)) return ack?.({ ok: false, error: 'Too many rooms created from your network, wait a minute' });
    const room = rooms.create('multi', playerId, d.isPublic, d.settings);
    rooms.join(room, socket, playerId, ip, d);
    ack?.({ ok: true, data: { code: room.code } });
  });

  on('room:join', buckets.room, joinRoomSchema, (d, ack) => {
    const room = rooms.get(d.code);
    // same message for "doesn't exist" and "solo room" so codes can't be probed
    const err = room ? room.joinError(playerId, ip) : 'Room not found';
    if (!room || err) return ack?.({ ok: false, error: err ?? 'Room not found' });
    rooms.join(room, socket, playerId, ip, d);
    ack?.({ ok: true, data: { code: room.code } });
  });

  on('room:quick', buckets.room, profileSchema, (d, ack) => {
    let room = rooms.findPublic(playerId, ip);
    if (!room) {
      if (!ipMayCreate(ip)) return ack?.({ ok: false, error: 'Too many rooms created from your network, wait a minute' });
      room = rooms.create('multi', playerId, true);
    }
    rooms.join(room, socket, playerId, ip, d);
    ack?.({ ok: true, data: { code: room.code } });
  });

  on('room:settings', buckets.control, settingsSchema, (d) => rooms.roomOf(playerId)?.updateSettings(playerId, d));

  on('room:start', buckets.control, null, (_d, ack) => {
    const room = rooms.roomOf(playerId);
    const err = room ? room.hostStart(playerId) : 'Not in a room';
    ack?.(err ? { ok: false, error: err } : { ok: true });
  });

  on('room:kick', buckets.control, kickSchema, (d) => {
    const room = rooms.roomOf(playerId);
    if (!room) return;
    room.kick(playerId, d.playerId);
    if (!room.players.has(d.playerId)) rooms.forget(d.playerId, room.code);
  });

  on('room:votekick', buckets.control, kickSchema, (d) => {
    const room = rooms.roomOf(playerId);
    if (!room) return;
    room.voteKick(playerId, d.playerId);
    if (!room.players.has(d.playerId)) rooms.forget(d.playerId, room.code);
  });

  on('room:leave', null, null, () => rooms.leave(playerId));

  on('reveal:click', buckets.click, clickSchema, (d) =>
    rooms.roomOf(playerId)?.handleClick(playerId, d.roundId, d.x, d.y),
  );

  on('guess:submit', buckets.guess, guessSchema, (d, ack) => {
    rooms.roomOf(playerId)?.handleGuess(playerId, d.roundId, d.text);
    ack?.({ ok: true });
  });

  on('game:again', buckets.control, null, () => rooms.roomOf(playerId)?.again(playerId));

  socket.on('disconnect', () => {
    conns.remove(socket.data.ip);
    const room = rooms.roomOf(playerId);
    // ignore if this player already reconnected on a newer socket
    if (room && room.players.get(playerId)?.socketId === socket.id) room.markDisconnected(playerId);
  });
});

// Graceful shutdown (deploys / restarts send SIGTERM): warn players, then close cleanly.
// Rooms live in memory, so games in progress end; players can start a new one right away.
let shuttingDown = false;
function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[${signal}] shutting down, ${rooms.count} rooms open`);
  io.emit('error:toast', 'Server is restarting for an update. Please rejoin in a moment');
  server.close();
  setTimeout(() => {
    io.close();
    closeDb();
    process.exit(0);
  }, 1500).unref();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

server.listen(PORT, () => {
  console.log(`Flag server on http://localhost:${PORT} (${COUNTRIES.length} flags, ${PROD ? 'prod' : 'dev'})`);
  void warmFlags().then(({ ok, failed }) => {
    console.log(`Pre-rendered ${ok} flags`);
    if (failed.length) console.error('Flag render failures:', failed);
  });
  startKeepAlive();
});
