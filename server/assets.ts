import type { Manifest } from 'vite';
import type { PageAssets } from '../shared/ssr.js';

// Collect assets for this entry and its dependencies, not for other pages.
export function getPageAssets(clientManifest: Manifest, clientEntry: string): PageAssets {
  const key = clientEntry.replace(/^\//, '');
  const entry = clientManifest[key];
  if (!entry) {
    throw new Error(`Client manifest is missing the page entry: ${clientEntry}`);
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
      throw new Error(`Client manifest is missing a dependency: ${name}`);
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
