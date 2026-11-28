import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Manifest, ViteDevServer } from 'vite';
import { outputDirectories, pages } from '../pages.config.js';
import type { PageName, PageProps } from '../pages.config.js';
import type { PageAssets } from '../shared/ssr.js';
import { getPageAssets } from './assets.js';
import { root, isProduction } from './env.js';

let clientManifest: Manifest;
let serverManifest: Manifest;
let vite: ViteDevServer;
let getDevelopmentAssets: typeof import('../tooling/vite/page-assets.js').getDevelopmentAssets;

// Initialize resources for the active environment once, before handling requests.
if (isProduction) {
  clientManifest = JSON.parse(
    await readFile(path.join(root, outputDirectories.client, '.vite/manifest.json'), 'utf8'),
  );
  serverManifest = JSON.parse(
    await readFile(path.join(root, outputDirectories.server, '.vite/manifest.json'), 'utf8'),
  );
} else {
  ({ vite } = await import('./vite.js'));
  ({ getDevelopmentAssets } = await import('../tooling/vite/page-assets.js'));
}

export async function renderPage<Name extends PageName>(
  page: Name,
  props: PageProps[Name],
  url: string,
): Promise<string> {
  let entry: Record<string, unknown>;
  let assets: PageAssets;

  if (isProduction) {
    const source = pages[page].server.slice(1);
    const output = serverManifest[source];
    if (!output) {
      throw new Error(`SSR manifest is missing the page entry: ${source}`);
    }
    entry = await import(
      pathToFileURL(path.join(root, outputDirectories.server, output.file)).href
    );
    assets = getPageAssets(clientManifest, pages[page].client);
  } else {
    entry = await vite.ssrLoadModule(pages[page].server);
    assets = await getDevelopmentAssets(vite, page);
  }

  if (typeof entry.render !== 'function') {
    throw new TypeError(`${pages[page].server} must export a render function`);
  }
  const html: unknown = entry.render(props, assets);
  if (typeof html !== 'string') {
    throw new TypeError(`The render function in ${pages[page].server} must return an HTML string`);
  }

  if (isProduction) {
    return html;
  }
  return vite.transformIndexHtml(url, html);
}
