/**
 * Keep-alive for hosts that put idle apps to sleep (Render free sleeps after 15 min without inbound traffic).
 * The ping goes out to our PUBLIC url and comes back in through the host's proxy, so it counts as traffic.
 *
 * KEEP_ALIVE=1            turn it on
 * KEEP_ALIVE_URL          public base url (on Render, RENDER_EXTERNAL_URL is used automatically)
 * KEEP_ALIVE_MINUTES      ping interval, default 10 (max 14 so we always beat the 15-min sleep)
 * KEEP_ALIVE_HOURS        only ping inside this daily window, e.g. "08-24" (8 AM to midnight).
 *                         Windows may wrap past midnight ("20-02"). Empty = all day.
 * KEEP_ALIVE_TZ           timezone for that window, default Asia/Kolkata
 *
 * Outside the window we simply stop pinging, so the host can put the app to sleep at night.
 * A sleeping app can't wake itself: the first visitor (or an external morning ping) wakes it.
 */

export interface Window {
  from: number; // hour 0-23
  to: number; // hour 1-24 (exclusive)
}

/** "08-24" → { from: 8, to: 24 }. Returns null for "" / invalid (= always on). */
export function parseWindow(spec: string | undefined): Window | null {
  const m = /^\s*(\d{1,2})\s*-\s*(\d{1,2})\s*$/.exec(spec ?? '');
  if (!m) return null;
  const from = Number(m[1]);
  const to = Number(m[2]);
  if (from < 0 || from > 23 || to < 1 || to > 24 || from === to) return null;
  return { from, to };
}

export function hourIn(timeZone: string, now = new Date()): number {
  const h = new Intl.DateTimeFormat('en-GB', { timeZone, hour: 'numeric', hourCycle: 'h23' }).format(now);
  return Number(h);
}

export function inWindow(w: Window | null, hour: number): boolean {
  if (!w) return true;
  return w.from < w.to ? hour >= w.from && hour < w.to : hour >= w.from || hour < w.to; // wraps midnight
}

export function startKeepAlive(env = process.env) {
  if (env.KEEP_ALIVE !== '1') return;
  const base = env.KEEP_ALIVE_URL || env.RENDER_EXTERNAL_URL;
  let target: URL;
  try {
    target = new URL('/healthz', base);
  } catch {
    console.warn('[keep-alive] KEEP_ALIVE=1 but no valid KEEP_ALIVE_URL / RENDER_EXTERNAL_URL, not pinging');
    return;
  }
  const minutes = Math.min(14, Math.max(1, Number(env.KEEP_ALIVE_MINUTES) || 10));
  const window = parseWindow(env.KEEP_ALIVE_HOURS);
  if (env.KEEP_ALIVE_HOURS && !window) console.warn(`[keep-alive] ignoring invalid KEEP_ALIVE_HOURS="${env.KEEP_ALIVE_HOURS}" (use e.g. 08-24)`);
  let tz = env.KEEP_ALIVE_TZ || 'Asia/Kolkata';
  try {
    hourIn(tz);
  } catch {
    console.warn(`[keep-alive] unknown KEEP_ALIVE_TZ="${tz}", using Asia/Kolkata`);
    tz = 'Asia/Kolkata';
  }

  let wasActive: boolean | null = null;
  const tick = async () => {
    const active = inWindow(window, hourIn(tz));
    if (active !== wasActive) {
      wasActive = active;
      console.log(
        active
          ? `[keep-alive] active: pinging ${target.origin} every ${minutes} min${window ? ` (${window.from}:00-${window.to}:00 ${tz})` : ''}`
          : `[keep-alive] outside ${window!.from}:00-${window!.to}:00 ${tz}: pausing, the app may sleep until the next visitor`,
      );
    }
    if (!active) return;
    try {
      const res = await fetch(target, { headers: { 'user-agent': 'flag-reveal-keepalive' }, signal: AbortSignal.timeout(10_000) });
      if (!res.ok) console.warn(`[keep-alive] ${target} → HTTP ${res.status}`);
    } catch (e) {
      console.warn(`[keep-alive] ping failed: ${(e as Error).message}`);
    }
  };
  setInterval(tick, minutes * 60_000).unref();
  setTimeout(tick, 30_000).unref(); // first check shortly after boot
}
