// Quick sanity check of answer matching. Run: npx tsx src/scripts/guessCheck.ts
import { COUNTRY_BY_CODE } from '../countries.js';
import { checkGuess } from '../guess.js';

const cases: [string, string, string][] = [
  ['in', 'india', 'correct'],
  ['in', 'INDIA ', 'correct'],
  ['in', 'Bharat', 'correct'],
  ['in', 'indai', 'close'],
  ['in', 'indonesia', 'wrong'],
  ['us', 'USA', 'correct'],
  ['us', 'america', 'correct'],
  ['us', 'united states', 'correct'],
  ['gb', 'UK', 'correct'],
  ['gb', 'england', 'correct'],
  ['ci', "cote d'ivoire", 'correct'],
  ['ci', 'ivory coast', 'correct'],
  ['tr', 'turkey', 'correct'],
  ['tr', 'turkiye', 'correct'],
  ['de', 'germny', 'close'],
  ['cd', 'DRC', 'correct'],
  ['cg', 'congo', 'correct'],
  ['ae', 'uae', 'correct'],
  ['kr', 'south korea', 'correct'],
  ['kr', 'north korea', 'wrong'],
  ['st', 'sao tome and principe', 'correct'],
];
let bad = 0;
for (const [code, g, want] of cases) {
  const got = checkGuess(g, COUNTRY_BY_CODE.get(code)!.accepted);
  if (got !== want) bad++;
  console.log(got === want ? 'PASS' : 'FAIL', code, JSON.stringify(g).padEnd(26), got, got === want ? '' : `(want ${want})`);
}
process.exit(bad ? 1 : 0);
