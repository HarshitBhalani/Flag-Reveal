// Simulates typing patterns against the spam guard. Run: npx tsx src/scripts/spamCheck.ts
import { assess, newSpamState, penalize } from '../spamGuard.js';

let bad = 0;
const check = (ok: boolean, msg: string) => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`);
  if (!ok) bad++;
};

/** Feed messages at a fixed interval; return when (if ever) the player got muted / warned. */
function simulate(messages: string[], everyMs: number, isGuess: boolean) {
  const st = newSpamState(0);
  let warnedAt: number | null = null;
  let mutedAt: number | null = null;
  let hidden = 0;
  messages.forEach((m, i) => {
    const t = i * everyMs;
    const v = assess(st, m, { isGuess }, t);
    if (v.warn && warnedAt === null) warnedAt = t;
    if (v.mutedMs && mutedAt === null) mutedAt = t;
    if (!v.broadcast) hidden++;
  });
  return { warnedAt, mutedAt, hidden };
}

const COUNTRIES = 'india iran iraq indonesia italy israel ireland iceland japan jordan kenya korea laos latvia libya mali malta mexico nepal niger norway oman peru poland qatar russia spain sudan syria chad chile china cuba egypt fiji france gabon ghana greece haiti'.split(' ');

// genuine: racing player, a different country every 0.6s for the whole list (~24s non-stop)
const racer = simulate(COUNTRIES, 600, true);
check(racer.mutedAt === null && racer.hidden === 0, 'racing guesser (40 different guesses @0.6s, incl. iran/iraq) never muted or hidden');
const realistic = simulate(COUNTRIES.slice(0, 20), 1500, true);
check(realistic.warnedAt === null, 'realistic fast guesser (a guess every 1.5s) is never even warned');

// genuine: normal chat, a sentence every 2s for a minute
const LINES = [
  'hi everyone', 'ready?', 'this one looks hard', 'i think its in africa', 'red and green maybe',
  'no idea lol', 'gg', 'wow fast', 'how did you get that', 'next round', 'i almost had it',
  'the star gave it away', 'nice one', 'one more game?', 'ok lets go', 'that was mexico right',
  'so many stripes', 'blue sky colour', 'never seen this flag', 'haha', 'too easy', 'brb',
  'back', 'who is winning', 'close game', 'last round', 'good luck', 'well played', 'again?', 'bye',
];
const chatter = simulate(LINES, 2000, false);
check(chatter.warnedAt === null && chatter.mutedAt === null, 'normal chatter (1 msg / 2s) never warned');

// genuine: excited burst of 5 different chat lines quickly, then calm
const burst = simulate(['nice', 'gg', 'that was hard', 'lol', 'next one'], 500, false);
check(burst.mutedAt === null, 'short excited burst is fine');

// spam: same letter mashed like the screenshot
const masher = simulate(Array(12).fill('s'), 350, true);
check(masher.mutedAt !== null && masher.mutedAt <= 2500, `mashing "s" gets muted fast (at ${masher.mutedAt}ms)`);

// spam: same sentence repeated
const repeater = simulate(Array(10).fill('join my discord'), 1500, false);
check(repeater.mutedAt !== null, `repeating a sentence gets muted (at ${repeater.mutedAt}ms)`);

// spam: near-duplicates
const near = simulate(['hello', 'helo', 'hello', 'helloo', 'hello', 'hellooo', 'hello'], 700, false);
check(near.mutedAt !== null, `near-duplicate spam gets muted (at ${near.mutedAt}ms)`);

// spam: keyboard junk
const junk = simulate(['ssssss', 'asasasas', 'dddddd', 'xxxxxx', 'aaaaaaa', 'ffffff'], 600, false);
check(junk.mutedAt !== null, `junk strings get muted (at ${junk.mutedAt}ms)`);

// exact duplicates within 4s are hidden even before any mute
const dup = simulate(['hello there', 'hello there'], 1000, false);
check(dup.hidden === 1, 'exact duplicate within 4s is not re-broadcast');

// escalation: second offence mutes longer
{
  const st = newSpamState(0);
  let t = 0;
  let first = 0;
  let second = 0;
  for (let i = 0; i < 10 && !first; i++) first = assess(st, 's', { isGuess: true }, (t += 300)).mutedMs ?? 0;
  t = st.mutedUntil + 1000;
  for (let i = 0; i < 10 && !second; i++) second = assess(st, 's', { isGuess: true }, (t += 300)).mutedMs ?? 0;
  check(first === 30_000 && second === 60_000, `repeat offender mute escalates (${first / 1000}s → ${second / 1000}s)`);
  check(!assess(st, 'hi', { isGuess: false }, t + 1000).broadcast, 'muted player messages are not broadcast');
}

// rate-limit bypass attempts add pressure
{
  const st = newSpamState(0);
  let muted = false;
  for (let i = 0; i < 8; i++) muted ||= !!penalize(st, 2, i * 100).mutedMs;
  check(muted, 'hammering past the server rate limit leads to a mute');
}

process.exit(bad ? 1 : 0);
