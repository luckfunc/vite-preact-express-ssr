import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { build, type Manifest } from 'vite';
import { clientEntry, outputDirectories, type PageName, pages } from '../pages.config.ts';
import type { PageAssets } from '../shared/ssr.ts';
import { mergeSsrAssets } from '../tooling/vite/merge-assets.ts';

function collectCssInOrder(manifest: Manifest, entryKey: string): string[] {
  const styles = new Set<string>();
  const visited = new Set<string>();

  function visit(key: string) {
    if (visited.has(key)) {
      return;
    }
    visited.add(key);
    const chunk = manifest[key];
    if (!chunk) {
      throw new Error(`SSR manifest is missing a dependency: ${key}`);
    }
    // Emit shared dependency stylesheets before page-level stylesheets to preserve cascade order.
    for (const dependency of chunk.imports ?? []) {
      visit(dependency);
    }
    for (const cssFile of chunk.css ?? []) {
      styles.add(`/${cssFile}`);
    }
  }

  visit(entryKey);
  return [...styles];
}

function collectPreloads(manifest: Manifest, entryKey: string): string[] {
  const preloads = new Set<string>();
  const visited = new Set<string>();

  function visit(key: string, isRoot: boolean) {
    if (visited.has(key)) {
      return;
    }
    visited.add(key);
    const chunk = manifest[key];
    if (!chunk) {
      throw new Error(`Client manifest is missing a dependency: ${key}`);
    }
    if (!isRoot && chunk.file.endsWith('.js')) {
      preloads.add(`/${chunk.file}`);
    }
    for (const dependency of chunk.imports ?? []) {
      visit(dependency, false);
    }
  }

  visit(entryKey, true);
  return [...preloads];
}

async function emitPageAssets(serverDir: string, clientDir: string): Promise<void> {
  const [serverManifest, clientManifest] = (await Promise.all([
    readFile(path.join(serverDir, '.vite/manifest.json'), 'utf8').then(
      (raw) => JSON.parse(raw) as Manifest,
    ),
    readFile(path.join(clientDir, '.vite/manifest.json'), 'utf8').then(
      (raw) => JSON.parse(raw) as Manifest,
    ),
  ])) as [Manifest, Manifest];

  const clientKey = clientEntry.replace(/^\//, '');
  const clientChunk = clientManifest[clientKey];
  if (!clientChunk) {
    throw new Error(`Client manifest is missing runtime entry: ${clientEntry}`);
  }
  const clientScript = `/${clientChunk.file}`;
  const clientPreloads = collectPreloads(clientManifest, clientKey);

  const pageAssets = {} as Record<PageName, PageAssets>;
  for (const [name, config] of Object.entries(pages) as [PageName, (typeof pages)[PageName]][]) {
    const serverKey = config.server.replace(/^\//, '');
    const styles = collectCssInOrder(serverManifest, serverKey).map((href) => ({ href }));
    pageAssets[name] = {
      ...(config.islands ? { script: clientScript } : {}),
      ...(config.islands && clientPreloads.length > 0 ? { preloads: clientPreloads } : {}),
      styles,
    };
  }

  const outFile = path.join(clientDir, '.vite/page-assets.json');
  await mkdir(path.dirname(outFile), { recursive: true });
  await writeFile(outFile, `${JSON.stringify(pageAssets, null, 2)}\n`);
}

const root = process.cwd();
const serverDir = path.resolve(root, outputDirectories.server);
const clientDir = path.resolve(root, outputDirectories.client);

// 1. Build SSR bundles (emitting first-paint CSS and static assets).
await build({ build: { ssr: true } });
// 2. Build the unified lazy island runtime & code-split *.island.tsx chunks.
await build();
// 3. Copy SSR-emitted CSS/static assets into dist/client and emit flat page-assets.json.
await mergeSsrAssets(serverDir, clientDir);
await emitPageAssets(serverDir, clientDir);
