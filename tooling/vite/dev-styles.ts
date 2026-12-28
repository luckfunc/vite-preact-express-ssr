import type { ViteDevServer } from 'vite';
import type { Stylesheet } from '../../shared/ssr.js';

/** Follow static SSR imports only. Vite injects client-only styles when their modules load. */
export async function collectPageStyles(
  vite: ViteDevServer,
  serverEntry: string,
): Promise<Stylesheet[]> {
  const { ssr, client } = vite.environments;
  const styles = new Map<string, Stylesheet>();
  const visited = new Set<string>();

  async function visit(url: URL): Promise<void> {
    url.searchParams.delete('t');
    const requestUrl = `${url.pathname}${url.search}`;
    if (visited.has(requestUrl)) {
      return;
    }
    visited.add(requestUrl);

    if (/\.(css|less)$/.test(url.pathname)) {
      if (
        ['inline', 'url', 'raw', 'inline-css'].some((query) => {
          return url.searchParams.has(query);
        })
      ) {
        return;
      }
      const module = await client.moduleGraph.ensureEntryFromUrl(requestUrl);
      if (!module.id) {
        throw new Error(`Could not resolve stylesheet: ${requestUrl}`);
      }
      styles.set(module.id, {
        href: `${requestUrl}${url.search ? '&' : '?'}direct`,
        'data-vite-dev-id': module.id,
      });
      return;
    }

    const result = await ssr.transformRequest(requestUrl);
    if (!result) {
      throw new Error(`Could not load page dependency: ${requestUrl}`);
    }
    for (const dependency of result.deps ?? []) {
      // Node loads external SSR dependencies; `/@id/` points to virtual modules without styles.
      if (
        dependency.startsWith('/@id/') ||
        (!dependency.startsWith('/') && !dependency.startsWith('.'))
      ) {
        continue;
      }
      const resolved = new URL(dependency, url);
      if (resolved.origin === url.origin) {
        await visit(resolved);
      }
    }
  }

  await visit(new URL(serverEntry, 'http://vite.local'));
  return [...styles.values()];
}
