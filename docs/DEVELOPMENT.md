# Developer guide

Technical notes for running, testing and deploying the game. The player-facing description is in the [README](../README.md).

## How it stays fair
The full flag never leaves the server while a round is running. The client sends only the point it clicked, `{x, y}`. The server sends back a small circular patch, and only to that player. The answer, the full flag and the scoring are all handled on the server. Each round's flag is also zoomed and shifted by a random amount, so patches can't be matched pixel-for-pixel against a public flag set.

## Run
```bash
npm install
npm run dev        # server :3001 + Vite client :5173
```
Production without Docker:
```bash
npm run build      # client → client/dist (+ .br/.gz), server → server/dist/index.js
SESSION_SECRET=... npm start
```
The server serves the built client itself, so only one process and one port are needed.

## Deploy
The game keeps rooms in memory. **Run exactly one instance.** Scale up by giving it a bigger machine, not by adding instances. The host must support WebSockets. Deploys and restarts end any games in progress. Players see a "server is restarting" message and can start a new game straight away.

Every option below uses the `Dockerfile`. It does a multi-stage build, runs as a non-root user and includes a health check.

**Render (free, one click):** push to GitHub, then on Render choose New → Blueprint and pick the repo. `render.yaml` sets everything up: Docker, the free plan, `/healthz`, an auto-generated `SESSION_SECRET`, and `KEEP_ALIVE=1`. With keep-alive on, the server pings its own public URL (`RENDER_EXTERNAL_URL`) every 10 minutes, so the free instance never reaches the 15-minute sleep. It does this only between 8 AM and midnight IST (`KEEP_ALIVE_HOURS=08-24`). At night it may sleep, which saves about 250 of the 750 free hours a month. To have it awake before the first morning player, add a free cron-job.org job that opens `/healthz` at 07:55 IST. Free Render has no persistent disk, so the daily leaderboard resets whenever the service redeploys or restarts.

**Railway / Fly.io / other Docker hosts**
1. Push the repo to GitHub, then create a new web service from it. The host detects the Dockerfile.
2. Set these env vars: `SESSION_SECRET` (a random 64-char hex string), `TRUST_PROXY=1`, and `ALLOWED_ORIGINS=https://<your-domain>`.
3. Set the health check path to `/healthz` and the instance count to 1.
4. Free tiers usually sleep when idle, so the first visit after a sleep takes a few seconds.

**Any VPS: easiest is [`deploy/docker-compose.yml`](../deploy/docker-compose.yml)** (app + Caddy with automatic HTTPS + a persistent leaderboard volume):
```bash
cd deploy && cp .env.example .env   # fill in DOMAIN + SESSION_SECRET
docker compose up -d --build
```
Or run it by hand with Docker + Caddy:
```bash
docker build -t flag-reveal .
docker run -d --name flag --restart unless-stopped -p 127.0.0.1:3001:3001 \
  -e SESSION_SECRET=$(openssl rand -hex 32) -e TRUST_PROXY=1 \
  -e ALLOWED_ORIGINS=https://flag.example.com flag-reveal
```
Caddyfile (Caddy proxies WebSockets automatically):
```
flag.example.com {
    reverse_proxy 127.0.0.1:3001
}
```
Put Cloudflare in front (proxied DNS) if you want DDoS protection. Keep `TRUST_PROXY=1`. Caddy then has to trust Cloudflare's IP ranges, or the per-IP limits will see Cloudflare's IP instead of the player's.

## Environment variables (server)
| Var | Default | Purpose |
|---|---|---|
| `PORT` | 3001 | HTTP / WebSocket port |
| `SESSION_SECRET` | **required in production** | At least 32 characters. Signs guest tokens and picks the daily flags. In production the server **refuses to start** without it. Keep it the same across deploys, or everyone is logged out and the day's daily challenge changes. |
| `ALLOWED_ORIGINS` | `http://localhost:5173` | Comma-separated origins allowed to open a socket in production |
| `TRUST_PROXY` | off | Set to `1` behind a reverse proxy, so the client IP comes from `X-Forwarded-For` |
| `MAX_CONN_PER_IP` | 40 | Maximum simultaneous sockets per IP |
| `IP_CREATE_BURST` | 12 | Rooms or solo games one IP can create in a burst. After the burst, one more every 15s. |
| `DATA_DIR` | `./data` | Where the daily-challenge leaderboard is stored, as a SQLite file. Mount a persistent volume here in production. |
| `DAILY_MAX_PER_IP` | 5 | Daily-challenge attempts allowed per IP per day. Stops leaderboard farming from private windows. |
| `KEEP_ALIVE` | off | `1` makes the server ping its own public URL (`KEEP_ALIVE_URL`, or `RENDER_EXTERNAL_URL` on Render) every `KEEP_ALIVE_MINUTES` (default 10, max 14), so free hosts that sleep after 15 idle minutes stay awake. |
| `KEEP_ALIVE_HOURS` | all day | Only keep awake inside this daily window, for example `08-24` for 8 AM to midnight. A window can wrap past midnight (`20-02`). Outside the window the app may sleep. A sleeping app can't wake itself: the next visitor wakes it (about 1 minute), or schedule a morning ping. |
| `KEEP_ALIVE_TZ` | `Asia/Kolkata` | Timezone for `KEEP_ALIVE_HOURS`. |
| `DEBUG_ANSWERS` | off | Dev only: logs each round's answer to the server console. Ignored when `NODE_ENV=production`. |

## Tests (server workspace)
```bash
npm run check-flags -w server        # every flag renders, pool sizes
npm run check-guess -w server        # answer matching / typo tolerance
npm run check-moderation -w server   # chat & name filter
```
The suites below need a running server on a spare port:
```bash
# terminal 1
cd server && PORT=3099 DEBUG_ANSWERS=1 node --import tsx src/index.ts > server.log
# terminal 2
npm run e2e -w server -- server/server.log http://localhost:3099
npm run e2e-multi -w server -- server/server.log http://localhost:3099
npm run e2e-security -w server -- http://localhost:3099
# daily needs: SESSION_SECRET=anything DAILY_MAX_PER_IP=3 DATA_DIR=<empty temp dir> on the server
npm run e2e-daily -w server -- server/server.log http://localhost:3099
```
Load test: start the server with `MAX_CONN_PER_IP=5000 IP_CREATE_BURST=5000`, then run `npm run load-test -w server -- http://localhost:3099 50 8 40`. The arguments are rooms, players per room and seconds.

More checks:
```bash
npm run check-spam -w server        # chat spam detection simulations
npm run check-keepalive -w server    # keep-alive time window logic
# attacker's-eye audit: everything the browser receives is searched for the answer, plus a brute-force attempt
npm run audit-leaks -w server -- server/server.log http://localhost:3099
```

## Data & licences
- Country names and aliases: [`world-countries`](https://github.com/mledoze/countries) (ODbL)
- Flag SVGs: [`flag-icons`](https://github.com/lipis/flag-icons) (MIT)
- Fonts: Lilita One and Nunito (SIL Open Font License), self-hosted in `client/public/fonts`
