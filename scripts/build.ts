import {
  copyFileSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { extname, join, relative, resolve } from 'node:path';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';
import less from 'less';
import { build as viteBuild } from 'vite';

interface ViteManifestEntry {
  file: string;
  isEntry?: boolean;
  dynamicImports?: string[];
  imports?: string[];
}

export interface BuildManifest {
  islandLoaderUrl: string;
  criticalCss: {
    home: string;
    about: string;
    notFound: string;
  };
  bundleBudget: {
    totalJsRawBytes: number;
    totalJsGzipBytes: number;
    totalJsBrotliBytes: number;
    loaderGzipBytes: number;
    loaderBrotliBytes: number;
  };
}

const ROOT = resolve(import.meta.dirname, '..');
const DIST_DIR = join(ROOT, 'dist');
const CLIENT_DIR = join(DIST_DIR, 'client');
const PUBLIC_DIR = join(ROOT, 'public');
const STYLES_DIR = join(ROOT, 'src', 'styles');

function minifyCss(css: string): string {
  return css
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\s+/g, ' ')
    .replace(/\s*([{}:;,>+~])\s*/g, '$1')
    .replace(/;}/g, '}')
    .trim();
}

async function compileCriticalCss(files: string[]): Promise<string> {
  const source = files.map((file) => readFileSync(join(STYLES_DIR, file), 'utf8')).join('\n');
  const rendered = await less.render(source, {
    paths: [STYLES_DIR],
  });
  return minifyCss(rendered.css);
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

function precompressAssets(dir: string): {
  totalJsRawBytes: number;
  totalJsGzipBytes: number;
  totalJsBrotliBytes: number;
  loaderGzipBytes: number;
  loaderBrotliBytes: number;
} {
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

  const [homeCss, aboutCss, notFoundCss] = await Promise.all([
    compileCriticalCss(['common.less', 'header.less', 'home.less']),
    compileCriticalCss(['common.less', 'header.less', 'about.less']),
    compileCriticalCss(['common.less', 'header.less']),
  ]);

  const bundleBudget = precompressAssets(CLIENT_DIR);

  const manifest: BuildManifest = {
    islandLoaderUrl: `/${loaderEntry.file}`,
    criticalCss: {
      home: homeCss,
      about: aboutCss,
      notFound: notFoundCss,
    },
    bundleBudget,
  };

  writeFileSync(join(DIST_DIR, 'manifest.json'), JSON.stringify(manifest, null, 2));

  console.log(
    `[build] Client islands built: total JS ${bundleBudget.totalJsRawBytes} B raw / ${bundleBudget.totalJsGzipBytes} B gzip / ${bundleBudget.totalJsBrotliBytes} B br (loader: ${bundleBudget.loaderGzipBytes} B gzip)`,
  );
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
