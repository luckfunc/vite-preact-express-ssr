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

/** 组件照常 import 样式；服务端发现依赖，浏览器构建统一负责 CSS 产出。 */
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
          throw new Error(`未知页面：${page}`);
        }
        return { script: entries.client, styles: await collectPageStyles(vite, entries.server) };
      },
    },
    async buildStart() {
      // 开发服务器也会调用 buildStart，不读取构建元数据。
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
        // CSS Modules 的导出只在 SSR 使用时，仍需保留浏览器端的样式副作用。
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
        this.error(`页面 ${name} 缺少 SSR 样式清单，请先构建 SSR`);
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
          this.error(`SSR 缺少页面入口：${name}`);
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
            // CSS 内部的 @import / composes 交给 Vite；不暴露内部转换模块。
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
    throw new Error('Vite 配置缺少 pageAssets 插件');
  }
  return plugin.api.getAssets(page);
}
