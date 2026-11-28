// Bundles the server (and the shared workspace package) into one ESM file: server/dist/index.js.
// npm dependencies stay external and are loaded from node_modules at runtime.
import { build } from 'esbuild';
import { readFileSync } from 'node:fs';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));

await build({
  entryPoints: ['src/index.ts'],
  outfile: 'dist/index.js',
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
  sourcemap: true,
  external: Object.keys(pkg.dependencies ?? {}),
  // dev-only answer logging can never ship
  // the bundle is always a production build; dev-only answer logging can never ship
  define: { 'process.env.DEBUG_ANSWERS': '"0"', 'process.env.NODE_ENV': '"production"' },
  logLevel: 'info',
});
