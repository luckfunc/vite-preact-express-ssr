import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { brotliCompressSync, constants as zlibConstants, gzipSync } from 'node:zlib';
import { build } from 'esbuild';

const __dirname = dirname(fileURLToPath(import.meta.url));
const outDir = resolve(__dirname, 'dist');
mkdirSync(outDir, { recursive: true });

await build({
  entryPoints: [resolve(__dirname, 'client.mjs')],
  bundle: true,
  minify: true,
  format: 'esm',
  target: 'es2022',
  outfile: resolve(outDir, 'client.js'),
});

const raw = readFileSync(resolve(outDir, 'client.js'));
const gz = gzipSync(raw, { level: 9 });
const br = brotliCompressSync(raw, {
  params: { [zlibConstants.BROTLI_PARAM_QUALITY]: 11 },
});

const stats = {
  rawBytes: raw.length,
  gzipBytes: gz.length,
  brotliBytes: br.length,
};

writeFileSync(resolve(outDir, 'stats.json'), JSON.stringify(stats, null, 2));
