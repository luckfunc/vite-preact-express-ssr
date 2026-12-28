import { effect, signal } from '../signals.ts';

export interface CounterProps {
  initialCount: number;
}

export default function mountCounter(root: HTMLElement, props: CounterProps): void {
  const count = signal(Number.isFinite(props.initialCount) ? props.initialCount : 0);
  const incBtn = root.querySelector<HTMLButtonElement>('[data-action="inc"]');
  const decBtn = root.querySelector<HTMLButtonElement>('[data-action="dec"]');
  const resetBtn = root.querySelector<HTMLButtonElement>('[data-action="reset"]');
  const statusEl = root.querySelector<HTMLElement>('[data-counter-status]');

  effect(() => {
    const value = count.get();
    if (incBtn) {
      incBtn.textContent = `Count: ${value}`;
    }
    if (decBtn) {
      decBtn.disabled = value <= 0;
    }
    if (statusEl) {
      statusEl.textContent = `Hydrated · Signal state: ${value}`;
    }
  });

  incBtn?.addEventListener('click', () => {
    count.set((v) => v + 1);
  });

  decBtn?.addEventListener('click', () => {
    count.set((v) => Math.max(0, v - 1));
  });

  resetBtn?.addEventListener('click', () => {
    count.set(props.initialCount ?? 0);
  });
}
