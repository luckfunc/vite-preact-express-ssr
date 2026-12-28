import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { basename, extname, join, relative, resolve } from 'node:path';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';
import less from 'less';
import { build as viteBuild } from 'vite';
import {
  type BuildManifest,
  type BundleBudget,
  MANIFEST_SCHEMA_VERSION,
} from '../src/shared/manifest.ts';

interface ViteManifestEntry {
  file: string;
  isEntry?: boolean;
  dynamicImports?: string[];
  imports?: string[];
}

const ROOT = resolve(import.meta.dirname, '..');
const DIST_DIR = join(ROOT, 'dist');
const CLIENT_DIR = join(DIST_DIR, 'client');
const PUBLIC_DIR = join(ROOT, 'public');
const STYLES_DIR = join(ROOT, 'src', 'styles');
const BASE_STYLES_DIR = join(STYLES_DIR, 'base');
const PAGE_STYLES_DIR = join(STYLES_DIR, 'pages');

function minifyCss(css: string): string {
  return css
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\s+/g, ' ')
    .replace(/\s*([{}:;,>+~])\s*/g, '$1')
    .replace(/;}/g, '}')
    .trim();
}

async function compileLessFiles(filePaths: string[]): Promise<string> {
  const source = filePaths.map((filePath) => readFileSync(filePath, 'utf8')).join('\n');
  const rendered = await less.render(source, {
    paths: [STYLES_DIR, BASE_STYLES_DIR, PAGE_STYLES_DIR],
  });
  return minifyCss(rendered.css);
}

/**
 * Auto-discovers `src/styles/base/*.less` and `src/styles/pages/*.less` to produce
 * page-isolated minified critical CSS entries (`"base"` plus one entry per page file).
 */
async function buildCriticalCssMap(): Promise<Record<string, string>> {
  const baseFiles = readdirSync(BASE_STYLES_DIR)
    .filter((file) => file.endsWith('.less'))
    .sort((a, b) => (a === 'common.less' ? -1 : b === 'common.less' ? 1 : a.localeCompare(b)))
    .map((file) => join(BASE_STYLES_DIR, file));

  const pageFiles = existsSync(PAGE_STYLES_DIR)
    ? readdirSync(PAGE_STYLES_DIR)
        .filter((file) => file.endsWith('.less'))
        .sort()
    : [];

  const entries = await Promise.all([
    compileLessFiles(baseFiles).then((css) => ['base', css] as const),
    ...pageFiles.map((file) => {
      const pageKey = basename(file, '.less');
      const fullPath = join(PAGE_STYLES_DIR, file);
      return compileLessFiles([...baseFiles, fullPath]).then((css) => [pageKey, css] as const);
    }),
  ]);

  return Object.fromEntries(entries);
}

function copyPublicAssets(srcDir: string, destDir: string): void {
  mkdirSync(destDir, { recursive: true });
  for (const entry of readdirSync(srcDir)) {
    const srcPath = join(srcDir, entry);
    const destPath = join(destDir, entry);
    if (statSync(srcPath).isDirectory()) {
      copyPublicAssets(srcPath, destPath);
    } else {
      copyFileSync(srcPath, destPath);
    }
  }
}

function collectFiles(dir: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir)) {
    if (entry === '.vite') {
      continue;
    }
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      files.push(...collectFiles(full));
    } else if (!entry.endsWith('.br') && !entry.endsWith('.gz')) {
      files.push(full);
    }
  }
  return files;
}

/**
 * Pre-compresses every static asset with Brotli (quality 11) and Gzip (level 9) at build time
 * so the Rust server serves compressed bytes directly from RAM with zero runtime CPU cost.
 */
function precompressAssets(dir: string): BundleBudget {
  let totalJsRawBytes = 0;
  let totalJsGzipBytes = 0;
  let totalJsBrotliBytes = 0;
  let loaderGzipBytes = 0;
  let loaderBrotliBytes = 0;

  for (const file of collectFiles(dir)) {
    const raw = readFileSync(file);
    const br = brotliCompressSync(raw, {
      params: {
        [constants.BROTLI_PARAM_QUALITY]: constants.BROTLI_MAX_QUALITY,
        [constants.BROTLI_PARAM_SIZE_HINT]: raw.length,
      },
    });
    const gz = gzipSync(raw, { level: constants.Z_BEST_COMPRESSION });

    writeFileSync(`${file}.br`, br);
    writeFileSync(`${file}.gz`, gz);

    if (extname(file) === '.js') {
      totalJsRawBytes += raw.length;
      totalJsGzipBytes += gz.length;
      totalJsBrotliBytes += br.length;
      if (relative(dir, file).includes('island-loader')) {
        loaderGzipBytes = gz.length;
        loaderBrotliBytes = br.length;
      }
    }
  }

  return {
    totalJsRawBytes,
    totalJsGzipBytes,
    totalJsBrotliBytes,
    loaderGzipBytes,
    loaderBrotliBytes,
  };
}

async function main(): Promise<void> {
  await viteBuild({ configFile: join(ROOT, 'vite.config.ts') });

  copyPublicAssets(PUBLIC_DIR, CLIENT_DIR);

  const viteManifestPath = join(CLIENT_DIR, '.vite', 'manifest.json');
  const viteManifest = JSON.parse(readFileSync(viteManifestPath, 'utf8')) as Record<
    string,
    ViteManifestEntry
  >;

  const loaderEntry = Object.values(viteManifest).find((entry) => entry.isEntry);
  if (!loaderEntry) {
    throw new Error('Could not find island-loader entry in Vite manifest');
  }

  const criticalCss = await buildCriticalCssMap();
  const bundleBudget = precompressAssets(CLIENT_DIR);

  const manifest: BuildManifest = {
    schemaVersion: MANIFEST_SCHEMA_VERSION,
    islandLoaderUrl: `/${loaderEntry.file}`,
    criticalCss,
    bundleBudget,
  };

  writeFileSync(join(DIST_DIR, 'manifest.json'), JSON.stringify(manifest, null, 2));

  const pageCount = Object.keys(criticalCss).length;
  console.log(
    `[build] Client islands built (${pageCount} CSS bundles): total JS ${bundleBudget.totalJsRawBytes} B raw / ${bundleBudget.totalJsGzipBytes} B gzip / ${bundleBudget.totalJsBrotliBytes} B br (loader: ${bundleBudget.loaderGzipBytes} B gzip)`,
  );
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
