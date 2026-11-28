// Run: npx tsx src/scripts/keepAliveCheck.ts
import { hourIn, inWindow, parseWindow } from '../keepAlive.js';
let bad = 0;
const check = (ok: boolean, msg: string) => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`);
  if (!ok) bad++;
};
const day = parseWindow('08-24');
check(JSON.stringify(day) === '{"from":8,"to":24}', 'parses "08-24"');
check([8, 12, 23].every((h) => inWindow(day, h)) && [0, 3, 7].every((h) => !inWindow(day, h)), '08-24: awake 8 AM..midnight, sleeps 0-7');
const wrap = parseWindow('20-02');
check([20, 23, 0, 1].every((h) => inWindow(wrap, h)) && [2, 10, 19].every((h) => !inWindow(wrap, h)), '20-02 wraps past midnight');
check(parseWindow('') === null && inWindow(null, 3), 'empty = always on');
check(parseWindow('25-3') === null && parseWindow('9-9') === null && parseWindow('abc') === null, 'invalid windows rejected');
// 2026-11-28 20:00 UTC = 01:30 IST next day
const t = new Date('2026-11-28T20:00:00Z');
check(hourIn('Asia/Kolkata', t) === 1 && hourIn('UTC', t) === 20, 'hour is read in the configured timezone (IST vs UTC)');
process.exit(bad ? 1 : 0);
