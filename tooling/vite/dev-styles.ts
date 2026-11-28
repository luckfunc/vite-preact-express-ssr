import type { ViteDevServer } from 'vite';
import type { Stylesheet } from '../../shared/ssr.js';

/** 只遍历 SSR 静态依赖；客户端独有的样式由 Vite 在加载时注入。 */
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
        throw new Error(`无法解析样式：${requestUrl}`);
      }
      styles.set(module.id, {
        href: `${requestUrl}${url.search ? '&' : '?'}direct`,
        'data-vite-dev-id': module.id,
      });
      return;
    }

    const result = await ssr.transformRequest(requestUrl);
    if (!result) {
      throw new Error(`无法加载页面依赖：${requestUrl}`);
    }
    for (const dependency of result.deps ?? []) {
      // SSR 外部依赖由 Node 加载；Vite 管理的依赖已转换为相对路径或模块 URL。
      if (!dependency.startsWith('/') && !dependency.startsWith('.')) {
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
