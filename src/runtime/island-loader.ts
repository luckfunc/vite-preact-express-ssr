import type { HydrateDirective, IslandModule, IslandMount } from './types.ts';

type IslandImporter = () => Promise<IslandModule>;

/**
 * Auto-discovered lazy island registry powered by Vite's `import.meta.glob`.
 *
 * Dropping a new file at `src/islands/<name>.ts` automatically registers it as
 * `data-island="<name>"` and code-splits it into its own async chunk—zero edits required here.
 */
const ISLAND_GLOBS = import.meta.glob<IslandModule>('../islands/*.ts');

function resolveImporter(name: string): IslandImporter | undefined {
  return ISLAND_GLOBS[`../islands/${name}.ts`];
}

function readProps(el: HTMLElement): Record<string, unknown> {
  const script = el.querySelector<HTMLScriptElement>('script[data-island-props]');
  if (!script?.textContent) {
    return {};
  }
  try {
    return JSON.parse(script.textContent) as Record<string, unknown>;
  } catch {
    return {};
  }
}

async function hydrateIsland(el: HTMLElement, replayTarget?: HTMLElement | null): Promise<void> {
  if (el.dataset.hydrated === '1' || el.dataset.hydrating === '1') {
    return;
  }
  const name = el.dataset.island;
  const load = name ? resolveImporter(name) : undefined;
  if (!load) {
    return;
  }

  el.dataset.hydrating = '1';
  try {
    const mod = await load();
    const mount = mod.default as IslandMount;
    mount(el, readProps(el));
    el.dataset.hydrated = '1';
    // Replay the user's initial click after lazy hydration finishes so zero clicks are ever lost.
    if (replayTarget && el.contains(replayTarget)) {
      replayTarget.click();
    }
  } finally {
    delete el.dataset.hydrating;
  }
}

function scheduleIsland(el: HTMLElement): void {
  const directive = (el.dataset.hydrate || 'load') as HydrateDirective;

  if (directive === 'load') {
    void hydrateIsland(el);
    return;
  }

  if (directive === 'idle') {
    if ('requestIdleCallback' in window) {
      window.requestIdleCallback(() => {
        void hydrateIsland(el);
      });
    } else {
      globalThis.setTimeout(() => {
        void hydrateIsland(el);
      }, 150);
    }
    return;
  }

  if (directive === 'visible') {
    if ('IntersectionObserver' in window) {
      const observer = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (entry.isIntersecting) {
              observer.disconnect();
              void hydrateIsland(el);
              break;
            }
          }
        },
        { rootMargin: '200px' },
      );
      observer.observe(el);
    } else {
      void hydrateIsland(el);
    }
    return;
  }

  if (directive === 'interaction') {
    const events: Array<keyof HTMLElementEventMap> = [
      'pointerover',
      'focusin',
      'touchstart',
      'click',
    ];
    const onTrigger = (event: Event) => {
      for (const type of events) {
        el.removeEventListener(type, onTrigger, true);
      }
      const target = event.type === 'click' ? (event.target as HTMLElement | null) : null;
      if (target) {
        event.stopImmediatePropagation();
      }
      void hydrateIsland(el, target);
    };
    for (const type of events) {
      el.addEventListener(type, onTrigger, { capture: true, passive: true });
    }
  }
}

function bootstrap(): void {
  const nodes = document.querySelectorAll<HTMLElement>('[data-island]');
  for (const el of nodes) {
    scheduleIsland(el);
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bootstrap, { once: true });
} else {
  bootstrap();
}
