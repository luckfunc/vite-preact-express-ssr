import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Manifest, ViteDevServer } from 'vite';
import {
  clientEntry,
  outputDirectories,
  type PageConfig,
  type PageName,
  type PageProps,
  pages,
} from '../pages.config.js';
import type { PageAssets } from '../shared/ssr.js';
import { collectPageStyles } from '../tooling/vite/dev-styles.js';
import { isProduction, root } from './env.js';

type RenderFn = (props: unknown, assets: PageAssets) => unknown;

interface ResolvedPage {
  render: RenderFn;
  assets: PageAssets;
}

let vite: ViteDevServer;
const productionPages = new Map<PageName, ResolvedPage>();

function readRender(entry: unknown, serverPath: string): RenderFn {
  if (
    typeof entry !== 'object' ||
    entry === null ||
    !('render' in entry) ||
    typeof entry.render !== 'function'
  ) {
    throw new TypeError(`${serverPath} must export a render function`);
  }
  return entry.render as RenderFn;
}

// Pre-resolve SSR page modules and build-emitted PageAssets once at startup in production.
if (isProduction) {
  const [pageAssetsMap, serverManifest] = await Promise.all([
    readFile(path.join(root, outputDirectories.client, '.vite/page-assets.json'), 'utf8').then(
      (raw): Record<PageName, PageAssets> => JSON.parse(raw),
    ),
    readFile(path.join(root, outputDirectories.server, '.vite/manifest.json'), 'utf8').then(
      (raw): Manifest => JSON.parse(raw),
    ),
  ]);

  await Promise.all(
    (Object.entries(pages) as [PageName, PageConfig][]).map(async ([name, config]) => {
      const source = config.server.slice(1);
      const output = serverManifest[source];
      if (!output) {
        throw new Error(`SSR manifest is missing the page entry: ${source}`);
      }
      const assets = pageAssetsMap[name];
      if (!assets) {
        throw new Error(`Client page-assets manifest is missing page: ${name}`);
      }
      const entry: unknown = await import(
        pathToFileURL(path.join(root, outputDirectories.server, output.file)).href
      );
      productionPages.set(name, { render: readRender(entry, config.server), assets });
    }),
  );
} else {
  ({ vite } = await import('./vite.js'));
}

function resolveProductionPage(page: PageName): ResolvedPage {
  const resolved = productionPages.get(page);
  if (!resolved) {
    throw new Error(`Unknown page: ${page}`);
  }
  return resolved;
}

async function resolveDevelopmentPage(page: PageName): Promise<ResolvedPage> {
  const { server, islands } = pages[page];
  const entry: unknown = await vite.ssrLoadModule(server);
  const styles = await collectPageStyles(vite, server);
  const assets: PageAssets = islands ? { script: clientEntry, styles } : { styles };
  return { render: readRender(entry, server), assets };
}

export async function renderPage<Name extends PageName>(
  page: Name,
  props: PageProps[Name],
  url: string,
): Promise<string> {
  const { render, assets } = isProduction
    ? resolveProductionPage(page)
    : await resolveDevelopmentPage(page);

  const html = render(props, assets);
  if (typeof html !== 'string') {
    throw new TypeError(`The render function in ${pages[page].server} must return an HTML string`);
  }
  return isProduction ? html : vite.transformIndexHtml(url, html);
}
