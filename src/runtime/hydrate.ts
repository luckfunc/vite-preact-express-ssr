import type { FunctionComponent } from 'preact';
import type { HydrateStrategy, IslandLoader } from './define-island.js';

export type IslandRegistry = Readonly<Record<string, IslandLoader>>;

type LoaderMap = Map<string, IslandLoader>;

function readIslandProps(container: HTMLElement, name: string): Record<string, unknown> {
  const json = container.dataset.props;
  if (!json) {
    throw new Error(`Missing props for island "${name}"`);
  }
  const props: unknown = JSON.parse(json);
  if (props === null || typeof props !== 'object' || Array.isArray(props)) {
    throw new TypeError(`Invalid props for island "${name}"`);
  }
  return props as Record<string, unknown>;
}

async function mountIsland(container: HTMLElement, loaders: LoaderMap): Promise<void> {
  if (container.dataset.hydrated === '1' || container.dataset.hydrating === '1') {
    return;
  }
  const name = container.dataset.island;
  const load = name ? loaders.get(name) : undefined;
  if (!name || !load) {
    console.error(`Unregistered island "${name}"`);
    return;
  }

  container.dataset.hydrating = '1';
  try {
    const props = readIslandProps(container, name);
    const [{ h, hydrate }, definition] = await Promise.all([import('preact'), load()]);
    const HydratedComponent = definition.Component as FunctionComponent<Record<string, unknown>>;
    hydrate(h(HydratedComponent, props), container);
    container.dataset.hydrated = '1';
  } catch (error) {
    console.error(`Failed to hydrate island "${name}"`, error);
  } finally {
    delete container.dataset.hydrating;
  }
}

function scheduleIsland(container: HTMLElement, loaders: LoaderMap): void {
  const strategy = (container.dataset.hydrate || 'load') as HydrateStrategy;

  if (strategy === 'load') {
    void mountIsland(container, loaders);
    return;
  }

  if (strategy === 'idle') {
    if ('requestIdleCallback' in window) {
      window.requestIdleCallback(
        () => {
          void mountIsland(container, loaders);
        },
        { timeout: 1500 },
      );
    } else {
      globalThis.setTimeout(() => {
        void mountIsland(container, loaders);
      }, 150);
    }
    return;
  }

  if (strategy === 'visible') {
    if ('IntersectionObserver' in window) {
      const observer = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (entry.isIntersecting) {
              observer.disconnect();
              void mountIsland(container, loaders);
              break;
            }
          }
        },
        { rootMargin: '200px' },
      );
      observer.observe(container);
    } else {
      void mountIsland(container, loaders);
    }
  }
}

export function hydrateIslands(registry: IslandRegistry): void {
  const loaders: LoaderMap = new Map(Object.entries(registry));
  const bootstrap = () => {
    for (const container of document.querySelectorAll<HTMLElement>('[data-island]')) {
      scheduleIsland(container, loaders);
    }
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootstrap, { once: true });
  } else {
    bootstrap();
  }
}
