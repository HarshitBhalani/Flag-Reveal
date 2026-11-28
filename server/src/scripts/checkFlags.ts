// Verifies that every country has a flag that renders and a sane answer set.
// Run: npm run check-flags -w server
import { COUNTRIES, filterCountries } from '../countries.js';
import { warmFlags } from '../flags.js';

const { ok, failed } = await warmFlags();
console.log(`Total entries: ${COUNTRIES.length}`);
console.log(`Rendered OK:  ${ok}`);
console.log(`Countries pool (sovereign): ${filterCountries('countries', 'all').length}`);
console.log(`All pool (incl. territories): ${filterCountries('all', 'all').length}`);
for (const r of ['Africa', 'Americas', 'Asia', 'Europe', 'Oceania'] as const) {
  console.log(`  ${r}: ${filterCountries('countries', r).length} countries / ${filterCountries('all', r).length} all`);
}
console.log(
  `Difficulty (countries pool): easy ${filterCountries('countries', 'all', 'easy').length}, hard ${filterCountries('countries', 'all', 'hard').length}`,
);
for (const r of ['Africa', 'Americas', 'Asia', 'Europe', 'Oceania'] as const) {
  console.log(`  ${r}: easy ${filterCountries('countries', r, 'easy').length}, hard ${filterCountries('countries', r, 'hard').length}`);
}
const noAnswers = COUNTRIES.filter((c) => c.accepted.size === 0).map((c) => c.name);
if (noAnswers.length) console.log('No accepted answers:', noAnswers);
if (failed.length) {
  console.error('FAILED:', failed);
  process.exit(1);
}
console.log('All flags OK ✔');
