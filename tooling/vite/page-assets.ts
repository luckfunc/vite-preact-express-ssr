import { realpathSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { normalizePath, type Plugin, type ViteDevServer } from 'vite';
import type { PageAssets } from '../../shared/ssr.js';
import { collectPageStyles } from './dev-styles.js';
import { mergeSsrAssets } from './merge-assets.js';

type PageEntries = Record<string, { server: string; client: string }>;
interface PageAssetsOptions {
  pages: PageEntries;
  serverDirectory: string;
}
interface PageAssetsApi {
  getAssets(page: string): Promise<PageAssets>;
}
const pluginName = 'page-assets';
const metadataFile = '.vite/page-styles.json';

/** Discover styles in the SSR build, then bundle them in the client build. */
export function pageAssets({ pages, serverDirectory }: PageAssetsOptions): Plugin<PageAssetsApi> {
  let root: string;
  let ssr: boolean;
  let outputDirectory: string;
  let vite: ViteDevServer;
  let pageStyles: Record<string, string[]>;
  const clientEntries = new Map<string, string>();
  const injectedStyles = new Set<string>();
  const entryPath = (entry: string) => {
    return normalizePath(path.resolve(root, entry.replace(/^\//, '')));
  };

  return {
    name: pluginName,
    enforce: 'pre',
    configResolved(config) {
      root = realpathSync(config.root);
      ssr = Boolean(config.build.ssr);
      outputDirectory = path.resolve(root, config.build.outDir);
      clientEntries.clear();
      for (const [name, entries] of Object.entries(pages)) {
        clientEntries.set(entryPath(entries.client), name);
      }
    },
    configureServer(server) {
      vite = server;
    },
    api: {
      async getAssets(page) {
        const entries = pages[page];
        if (!entries) {
          throw new Error(`Unknown page: ${page}`);
        }
        return { script: entries.client, styles: await collectPageStyles(vite, entries.server) };
      },
    },
    async buildStart() {
      // The dev server also calls buildStart but does not use build metadata.
      if (this.environment.mode !== 'build' || ssr) {
        return;
      }
      pageStyles = JSON.parse(
        await readFile(path.resolve(root, serverDirectory, metadataFile), 'utf8'),
      );
      injectedStyles.clear();
      for (const styles of Object.values(pageStyles)) {
        for (const id of styles) {
          injectedStyles.add(id);
        }
      }
    },
    moduleParsed(module) {
      if (this.environment.mode === 'build' && !ssr && injectedStyles.has(module.id)) {
        // Keep browser styles even when CSS module exports are only used by SSR.
        const info = this.getModuleInfo(module.id);
        if (info) {
          info.moduleSideEffects = 'no-treeshake';
        }
      }
    },
    transform(code, id) {
      if (this.environment.mode !== 'build' || ssr) {
        return;
      }
      const name = clientEntries.get(id);
      if (!name) {
        return;
      }
      const styles = pageStyles[name];
      if (!styles) {
        this.error(`Missing SSR style metadata for page ${name}. Run the SSR build first.`);
      }
      return {
        code: `${styles
          .map((style) => {
            return `import ${JSON.stringify(style)};`;
          })
          .join('\n')}\n${code}`,
        map: null,
      };
    },
    generateBundle() {
      if (!ssr) {
        return;
      }
      const collected: Record<string, string[]> = {};
      for (const [name, entries] of Object.entries(pages)) {
        const entry = entryPath(entries.server);
        if (!this.getModuleInfo(entry)) {
          this.error(`SSR build is missing the page entry: ${name}`);
        }
        const visited = new Set<string>();
        const styles: string[] = [];
        const visit = (id: string) => {
          if (visited.has(id)) {
            return;
          }
          visited.add(id);
          const [file, query = ''] = id.split('?');
          if (/\.(css|less)$/.test(file)) {
            const params = new URLSearchParams(query);
            if (
              !['inline', 'url', 'raw', 'inline-css'].some((key) => {
                return params.has(key);
              })
            ) {
              styles.push(id);
            }
            // Let Vite handle CSS @import and composes without traversing internal modules.
            return;
          }
          for (const dependency of this.getModuleInfo(id)?.importedIds ?? []) {
            visit(dependency);
          }
        };
        visit(entry);
        collected[name] = styles;
      }
      this.emitFile({ type: 'asset', fileName: metadataFile, source: JSON.stringify(collected) });
    },
    writeBundle: {
      order: 'post',
      sequential: true,
      async handler() {
        if (!ssr) {
          await mergeSsrAssets(path.resolve(root, serverDirectory), outputDirectory);
        }
      },
    },
  };
}

export function getDevelopmentAssets(vite: ViteDevServer, page: string): Promise<PageAssets> {
  const plugin = vite.config.plugins.find((plugin): plugin is Plugin<PageAssetsApi> => {
    return plugin.name === pluginName;
  });
  if (!plugin?.api) {
    throw new Error('The Vite config is missing the pageAssets plugin');
  }
  return plugin.api.getAssets(page);
}
