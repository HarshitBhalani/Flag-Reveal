import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

/**
 * Tiny persistence layer for the daily challenge (built-in node:sqlite, no extra dependency).
 * DATA_DIR should point at a persistent volume in production; otherwise scores reset on redeploy.
 */
const DIR = path.resolve(process.env.DATA_DIR ?? 'data');
fs.mkdirSync(DIR, { recursive: true });

const db = new DatabaseSync(path.join(DIR, 'flag.db'));
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA synchronous = NORMAL;
  CREATE TABLE IF NOT EXISTS daily_scores (
    day        TEXT    NOT NULL,
    player_id  TEXT    NOT NULL,
    ip         TEXT    NOT NULL,
    name       TEXT    NOT NULL,
    avatar     TEXT    NOT NULL,
    score      INTEGER NOT NULL DEFAULT 0,
    correct    INTEGER NOT NULL DEFAULT 0,
    finished   INTEGER NOT NULL DEFAULT 0,
    started_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (day, player_id)
  );
  CREATE INDEX IF NOT EXISTS idx_daily_rank ON daily_scores (day, score DESC, updated_at ASC);
  CREATE INDEX IF NOT EXISTS idx_daily_ip ON daily_scores (day, ip);
`);

// migrations for databases created by older versions
const cols = (db.prepare("SELECT name FROM pragma_table_info('daily_scores')").all() as { name: string }[]).map((c) => c.name);
if (!cols.includes('country')) db.exec("ALTER TABLE daily_scores ADD COLUMN country TEXT NOT NULL DEFAULT ''");

// Guests can make new identities in a private window, so also cap attempts per IP per day.
const MAX_ATTEMPTS_PER_IP = Number(process.env.DAILY_MAX_PER_IP) || 5;

const q = {
  get: db.prepare('SELECT * FROM daily_scores WHERE day = ? AND player_id = ?'),
  ipCount: db.prepare('SELECT COUNT(*) AS n FROM daily_scores WHERE day = ? AND ip = ?'),
  insert: db.prepare(
    'INSERT INTO daily_scores (day, player_id, ip, name, avatar, country, started_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
  ),
  update: db.prepare(
    'UPDATE daily_scores SET score = ?, correct = ?, finished = MAX(finished, ?), updated_at = ? WHERE day = ? AND player_id = ?',
  ),
  top: db.prepare(
    'SELECT player_id, name, avatar, country, score, correct, finished, updated_at FROM daily_scores WHERE day = ? ORDER BY score DESC, updated_at ASC LIMIT ?',
  ),
  // "competition" ranking: equal scores share a rank (1, 1, 3)
  rank: db.prepare('SELECT COUNT(*) + 1 AS r FROM daily_scores WHERE day = ? AND score > ?'),
  count: db.prepare('SELECT COUNT(*) AS n FROM daily_scores WHERE day = ?'),
  prune: db.prepare('DELETE FROM daily_scores WHERE day < ?'),
};

export interface DailyRow {
  player_id: string;
  name: string;
  avatar: string;
  country: string;
  score: number;
  correct: number;
  finished: number;
  updated_at: number;
}

export type StartResult = 'ok' | 'played' | 'ip-limit';

export function startDaily(day: string, playerId: string, ip: string, name: string, avatar: string, country: string): StartResult {
  if (q.get.get(day, playerId)) return 'played';
  if (((q.ipCount.get(day, ip) as { n: number }).n ?? 0) >= MAX_ATTEMPTS_PER_IP) return 'ip-limit';
  const now = Date.now();
  q.insert.run(day, playerId, ip, name, avatar, country, now, now);
  return 'ok';
}

export function saveDaily(day: string, playerId: string, score: number, correct: number, finished: boolean) {
  q.update.run(score, correct, finished ? 1 : 0, Date.now(), day, playerId);
}

export function dailyRow(day: string, playerId: string): DailyRow | undefined {
  return q.get.get(day, playerId) as DailyRow | undefined;
}

export function dailyTop(day: string, limit: number): DailyRow[] {
  return q.top.all(day, limit) as unknown as DailyRow[];
}

export function dailyRank(day: string, row: DailyRow): number {
  return (q.rank.get(day, row.score) as { r: number }).r;
}

export function dailyCount(day: string): number {
  return (q.count.get(day) as { n: number }).n;
}

/** Keep the table small: scores older than 30 days aren't shown anywhere. */
export function pruneOld(today: string) {
  const d = new Date(`${today}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 30);
  q.prune.run(d.toISOString().slice(0, 10));
}

export function closeDb() {
  db.close();
}
