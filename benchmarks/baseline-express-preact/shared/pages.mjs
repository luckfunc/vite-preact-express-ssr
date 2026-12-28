import { h } from 'preact';
import { useState } from 'preact/hooks';

function Header({ currentPath, showTheme }) {
  const [dark, setDark] = useState(false);

  const toggleTheme = () => {
    const next = !dark;
    setDark(next);
    if (typeof document !== 'undefined') {
      document.documentElement.dataset.theme = next ? 'dark' : 'light';
    }
  };

  return h(
    'header',
    { class: 'header' },
    h('a', { href: '/', class: 'logo' }, 'Express + Preact SSR'),
    h(
      'div',
      { class: 'header-right' },
      h(
        'nav',
        { class: 'navigation', 'aria-label': 'Primary' },
        h('a', { href: '/', 'aria-current': currentPath === '/' ? 'page' : undefined }, 'Home'),
        h(
          'a',
          { href: '/about', 'aria-current': currentPath === '/about' ? 'page' : undefined },
          'About',
        ),
      ),
      showTheme
        ? h(
            'button',
            {
              type: 'button',
              class: 'theme-btn',
              'aria-pressed': String(dark),
              onClick: toggleTheme,
            },
            dark ? 'Theme: Dark' : 'Theme: Light',
          )
        : null,
    ),
  );
}

export function HomePage({ initialCount = 0, renderTimeUs = 0, clientGzipBytes = 0 }) {
  const [count, setCount] = useState(initialCount);

  return h(
    'div',
    { class: 'home-page' },
    h(Header, { currentPath: '/', showTheme: true }),
    h(
      'div',
      { class: 'main-content' },
      h(
        'aside',
        { class: 'sidebar', 'aria-label': 'Quick navigation' },
        h('a', { href: '/', class: 'sidebar-item' }, 'Home'),
        h('a', { href: '/about', class: 'sidebar-item' }, 'About'),
      ),
      h(
        'main',
        { class: 'content' },
        h(
          'section',
          { class: 'hero' },
          h('span', { class: 'badge' }, 'Node.js · Express · Preact SSR'),
          h('h1', null, 'Express + Preact SSR Baseline'),
          h(
            'p',
            null,
            'Traditional Node.js + Express + Preact server-side rendering with full client-side VDOM hydration.',
          ),
        ),
        h(
          'section',
          { class: 'card' },
          h('h2', null, 'Interactive Counter'),
          h(
            'p',
            { class: 'card-desc' },
            'Hydrated via full-page Preact client bundle on initial page load.',
          ),
          h(
            'div',
            { class: 'counter-controls' },
            h(
              'button',
              { type: 'button', class: 'primary', onClick: () => setCount((c) => c + 1) },
              `Count: ${count}`,
            ),
            h(
              'button',
              {
                type: 'button',
                disabled: count <= 0,
                onClick: () => setCount((c) => Math.max(0, c - 1)),
              },
              'Decrement',
            ),
            h('button', { type: 'button', onClick: () => setCount(0) }, 'Reset'),
          ),
        ),
        h(
          'section',
          { class: 'card' },
          h('h2', null, 'Server Render Telemetry'),
          h(
            'div',
            { class: 'metrics-grid' },
            h(
              'div',
              { class: 'metric-box' },
              h('div', { class: 'metric-label' }, 'SSR Runtime'),
              h('div', { class: 'metric-value' }, 'Node.js + Express'),
            ),
            h(
              'div',
              { class: 'metric-box' },
              h('div', { class: 'metric-label' }, 'Render Time'),
              h('div', { class: 'metric-value' }, `${renderTimeUs} µs`),
            ),
            h(
              'div',
              { class: 'metric-box' },
              h('div', { class: 'metric-label' }, 'Client Bundle'),
              h('div', { class: 'metric-value' }, `${clientGzipBytes} B gz`),
            ),
          ),
        ),
      ),
    ),
    h('footer', { class: 'footer' }, h('a', { href: '/about' }, 'About')),
  );
}

export function AboutPage() {
  return h(
    'div',
    { class: 'about-page' },
    h(Header, { currentPath: '/about', showTheme: false }),
    h(
      'main',
      { class: 'about-content' },
      h('span', { class: 'zero-js-badge' }, 'Preact SSR + Full Hydration'),
      h('h1', null, 'About Us'),
      h(
        'p',
        null,
        'This baseline page is rendered on each request by Node.js, Express, and preact-render-to-string, shipping the full Preact hydration bundle to the browser.',
      ),
      h(
        'ul',
        { class: 'feature-list' },
        h('li', null, 'Runtime VDOM tree construction via Preact + preact-render-to-string'),
        h('li', null, 'Full client hydration script loaded on every page'),
        h('li', null, 'Dynamic Express compression middleware'),
      ),
      h('a', { href: '/', class: 'home-link' }, 'Go back to Home'),
    ),
  );
}
