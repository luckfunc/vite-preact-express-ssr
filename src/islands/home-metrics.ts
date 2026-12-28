export interface LiveMetricsProps {
  jsBudgetBytes: number;
}

/**
 * Below-the-fold Web Vitals inspector (`data-island="home-metrics"`, `data-hydrate="visible"`).
 * Hydrates via IntersectionObserver when scrolled near the viewport.
 */
export default function mountLiveMetrics(root: HTMLElement, props: LiveMetricsProps): void {
  const ttfbEl = root.querySelector<HTMLElement>('[data-metric="ttfb"]');
  const fcpEl = root.querySelector<HTMLElement>('[data-metric="fcp"]');
  const jsEl = root.querySelector<HTMLElement>('[data-metric="js"]');
  const statusEl = root.querySelector<HTMLElement>('[data-metrics-status]');

  const nav = performance.getEntriesByType('navigation')[0] as
    | PerformanceNavigationTiming
    | undefined;
  if (nav && ttfbEl) {
    const ttfb = Math.max(0, nav.responseStart - nav.requestStart);
    ttfbEl.textContent = `${ttfb.toFixed(1)} ms`;
  }

  const paint = performance.getEntriesByName('first-contentful-paint')[0];
  if (paint && fcpEl) {
    fcpEl.textContent = `${paint.startTime.toFixed(1)} ms`;
  }

  if (jsEl && props.jsBudgetBytes > 0) {
    jsEl.textContent = `${(props.jsBudgetBytes / 1024).toFixed(2)} KB gz`;
  }

  if (statusEl) {
    statusEl.textContent = 'Hydrated on visibility';
  }
}
