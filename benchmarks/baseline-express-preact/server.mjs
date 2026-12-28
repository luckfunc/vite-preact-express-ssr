import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import compression from 'compression';
import express from 'express';
import { h } from 'preact';
import renderToString from 'preact-render-to-string';
import { AboutPage, HomePage } from './shared/pages.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const distDir = resolve(__dirname, 'dist');
const statsPath = resolve(distDir, 'stats.json');
const rootManifestPath = resolve(__dirname, '../../dist/manifest.json');

const bundleStats = existsSync(statsPath)
  ? JSON.parse(readFileSync(statsPath, 'utf8'))
  : { rawBytes: 0, gzipBytes: 0, brotliBytes: 0 };

const criticalCss = existsSync(rootManifestPath)
  ? JSON.parse(readFileSync(rootManifestPath, 'utf8')).criticalCss
  : { home: '', about: '' };

function escapeScriptJson(value) {
  return JSON.stringify(value).replace(/</g, '\\u003c');
}

function renderDocument({ title, description, css, page, props, bodyHtml }) {
  const serialized = escapeScriptJson({ page, props });
  return `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><meta name="description" content="${description}"><style>${css}</style></head><body><div id="app">${bodyHtml}</div><script>window.__INITIAL_DATA__=${serialized};</script><script type="module" src="/assets/client.js"></script></body></html>`;
}

const app = express();
app.disable('x-powered-by');
app.use(compression());
app.use('/assets', express.static(distDir, { maxAge: '1y', immutable: true }));

app.get('/health', (_req, res) => {
  res.type('text/plain').send('ok');
});

app.get('/', (req, res) => {
  const start = process.hrtime.bigint();
  const initialCount = Number.parseInt(String(req.query.count ?? '0'), 10) || 0;
  const props = {
    initialCount,
    renderTimeUs: 0,
    clientGzipBytes: bundleStats.gzipBytes,
  };
  const bodyHtml = renderToString(h(HomePage, props));
  props.renderTimeUs = Number((process.hrtime.bigint() - start) / 1000n);
  const html = renderDocument({
    title: 'Home Page',
    description: 'Baseline Node.js + Express + Preact SSR Home page.',
    css: criticalCss.home || '',
    page: 'home',
    props,
    bodyHtml,
  });
  res.setHeader('Cache-Control', 'no-cache');
  res.type('text/html; charset=utf-8').send(html);
});

app.get('/about', (_req, res) => {
  const bodyHtml = renderToString(h(AboutPage, {}));
  const html = renderDocument({
    title: 'About Us',
    description: 'Baseline Node.js + Express + Preact SSR About page.',
    css: criticalCss.about || '',
    page: 'about',
    props: {},
    bodyHtml,
  });
  res.setHeader('Cache-Control', 'no-cache');
  res.type('text/html; charset=utf-8').send(html);
});

const host = process.env.HOST || '127.0.0.1';
const port = Number.parseInt(process.env.PORT || '0', 10);

const server = app.listen(port, host, () => {
  const address = server.address();
  const boundPort = typeof address === 'object' && address ? address.port : port;
  console.log(`Listening on http://${host}:${boundPort}`);
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    server.close(() => process.exit(0));
  });
}
