import { effect, signal } from '../runtime/signals.ts';

export interface ThemeProps {
  defaultTheme: 'light' | 'dark';
}

/**
 * Theme preference toggle (`data-island="home-theme"`, `data-hydrate="idle"`).
 * Hydrates during browser idle time so it never competes with first paint.
 */
export default function mountThemeToggle(root: HTMLElement, props: ThemeProps): void {
  const stored = localStorage.getItem('ssr-theme');
  const initial = stored === 'dark' || stored === 'light' ? stored : props.defaultTheme;
  const theme = signal<'light' | 'dark'>(initial);
  const btn = root.querySelector<HTMLButtonElement>('button');

  effect(() => {
    const current = theme.get();
    document.documentElement.dataset.theme = current;
    if (btn) {
      btn.setAttribute('aria-pressed', String(current === 'dark'));
      btn.textContent = current === 'dark' ? 'Theme: Dark' : 'Theme: Light';
    }
  });

  btn?.addEventListener('click', () => {
    const next = theme.get() === 'dark' ? 'light' : 'dark';
    theme.set(next);
    localStorage.setItem('ssr-theme', next);
  });
}
