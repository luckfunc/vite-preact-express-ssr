import type { Manifest } from 'vite';
import type { PageAssets } from '../shared/ssr.js';

// 只收集当前入口及其公共依赖，不加载其他页面的资源。
export function getPageAssets(clientManifest: Manifest, clientEntry: string): PageAssets {
  const key = clientEntry.replace(/^\//, '');
  const entry = clientManifest[key];
  if (!entry) {
    throw new Error(`构建清单缺少页面入口：${clientEntry}`);
  }
  const styles = new Set<string>();
  const visited = new Set<string>();

  function collectStyles(graph: Manifest, name: string) {
    if (visited.has(name)) {
      return;
    }
    visited.add(name);
    const chunk = graph[name];
    if (!chunk) {
      throw new Error(`构建清单缺少依赖：${name}`);
    }
    for (const dependency of chunk.imports ?? []) {
      collectStyles(graph, dependency);
    }
    for (const css of chunk.css ?? []) {
      styles.add(`/${css}`);
    }
  }

  collectStyles(clientManifest, key);
  return {
    script: `/${entry.file}`,
    styles: [...styles].map((href) => {
      return { href };
    }),
  };
}
