type IslandMount = (root: HTMLElement, props: any) => void;
type IslandImporter = () => Promise<{ default: IslandMount }>;
type HydrateDirective = 'load' | 'idle' | 'visible' | 'interaction';

const ISLANDS: Record<string, IslandImporter> = {
  'home-counter': () => import('./islands/counter.ts'),
  'home-metrics': () => import('./islands/live-metrics.ts'),
  'home-theme': () => import('./islands/theme-toggle.ts'),
};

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
  if (!name || !(name in ISLANDS)) {
    return;
  }
  el.dataset.hydrating = '1';
  try {
    const mod = await ISLANDS[name]();
    mod.default(el, readProps(el));
    el.dataset.hydrated = '1';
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
