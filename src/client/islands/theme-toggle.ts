import { effect, signal } from '../signals.ts';

export interface ThemeProps {
  defaultTheme: 'light' | 'dark';
}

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
