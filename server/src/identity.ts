import crypto from 'node:crypto';

// Guest identity without login: a random id signed with a server secret.
// The client keeps the token in localStorage and sends it on (re)connect.
// The secret signs guest tokens AND picks the daily flags. Without a stable one in production every restart
// logs everybody out and reshuffles today's daily challenge (letting people replay it), so refuse to start.
const MIN_SECRET_LEN = 32;
const configured = process.env.SESSION_SECRET ?? '';
if (process.env.NODE_ENV === 'production' && configured.length < MIN_SECRET_LEN) {
  console.error(
    `[identity] SESSION_SECRET must be set to at least ${MIN_SECRET_LEN} characters in production.\n` +
      `  Generate one: node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`,
  );
  process.exit(1);
}
const SECRET = configured || crypto.randomBytes(32).toString('hex'); // dev: random per boot is fine

/** Derive a purpose-specific key from the server secret (e.g. for picking the daily flags). */
export const deriveKey = (purpose: string) => crypto.createHmac('sha256', SECRET).update(purpose).digest();

const sign = (id: string) => crypto.createHmac('sha256', SECRET).update(id).digest('base64url');

export function issue(): { playerId: string; token: string } {
  const playerId = crypto.randomBytes(12).toString('base64url');
  return { playerId, token: `${playerId}.${sign(playerId)}` };
}

export function verify(token: unknown): string | null {
  if (typeof token !== 'string' || token.length > 100) return null;
  const [id, sig] = token.split('.');
  if (!id || !sig) return null;
  const expected = sign(id);
  if (sig.length !== expected.length) return null;
  return crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected)) ? id : null;
}

export const randomId = (bytes = 9) => crypto.randomBytes(bytes).toString('base64url');
