// Writes .br and .gz next to every text asset in dist/, so the server can send them
// without compressing on every request.
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';

const DIST = new URL('../dist/', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const EXT = /\.(js|css|html|svg|json|map)$/;
let before = 0;
let after = 0;

function walk(dir) {
  for (const name of readdirSync(dir)) {
    const file = join(dir, name);
    if (statSync(file).isDirectory()) walk(file);
    else if (EXT.test(name) && !name.endsWith('.map')) {
      const buf = readFileSync(file);
      if (buf.length < 1024) continue;
      const br = brotliCompressSync(buf, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } });
      writeFileSync(`${file}.br`, br);
      writeFileSync(`${file}.gz`, gzipSync(buf, { level: 9 }));
      before += buf.length;
      after += br.length;
    }
  }
}
walk(DIST);
console.log(`precompressed: ${(before / 1024).toFixed(0)}KB → ${(after / 1024).toFixed(0)}KB brotli`);
