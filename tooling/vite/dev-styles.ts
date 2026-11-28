import { init, parse } from 'es-module-lexer';
import type { DevEnvironment, ViteDevServer } from 'vite';
import type { Stylesheet } from '../../shared/ssr.js';

/** 首屏依赖按服务端、客户端顺序收集；CSS 链接统一使用浏览器环境的模块 ID。 */
export async function collectPageStyles(
  vite: ViteDevServer,
  entries: { server: string; client: string },
): Promise<Stylesheet[]> {
  await init();
  const styles = new Map<string, Stylesheet>();
  const visited = new Set<string>();

  async function visit(environment: DevEnvironment, url: URL): Promise<void> {
    url.searchParams.delete('t');
    const requestUrl = `${url.pathname}${url.search}`;
    const key = `${environment.name}:${requestUrl}`;
    if (visited.has(key)) {
      return;
    }
    visited.add(key);

    if (/\.(css|less)$/.test(url.pathname)) {
      if (
        ['inline', 'url', 'raw', 'inline-css'].some((query) => {
          return url.searchParams.has(query);
        })
      ) {
        return;
      }
      const module = await vite.environments.client.moduleGraph.ensureEntryFromUrl(requestUrl);
      if (!module.id) {
        throw new Error(`无法解析样式：${requestUrl}`);
      }
      styles.set(module.id, {
        href: `${requestUrl}${url.search ? '&' : '?'}direct`,
        'data-vite-dev-id': module.id,
      });
      return;
    }

    const result = await environment.transformRequest(requestUrl);
    if (!result) {
      throw new Error(`无法加载页面依赖：${requestUrl}`);
    }
    const dependencies =
      environment.name === 'ssr'
        ? (result.deps ?? [])
        : parse(result.code)[0].flatMap((dependency) => {
            return dependency.type === 'static' || dependency.type === 'reexport-star'
              ? [dependency.specifier]
              : [];
          });
    for (const dependency of dependencies) {
      // SSR 外部依赖由 Node 加载；Vite 管理的依赖已转换为相对路径或模块 URL。
      if (!dependency.startsWith('/') && !dependency.startsWith('.')) {
        continue;
      }
      const resolved = new URL(dependency, url);
      if (resolved.origin === url.origin) {
        await visit(environment, resolved);
      }
    }
  }

  await visit(vite.environments.ssr, new URL(entries.server, 'http://vite.local'));
  await visit(vite.environments.client, new URL(entries.client, 'http://vite.local'));
  return [...styles.values()];
}
