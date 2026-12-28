import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { request as httpRequest } from 'node:http';
import { resolve } from 'node:path';
import { test } from 'node:test';
import { brotliDecompressSync, gunzipSync } from 'node:zlib';
import { type BuildManifest, MANIFEST_SCHEMA_VERSION } from '../src/shared/manifest.ts';

const ROOT = resolve(import.meta.dirname, '..');
const BINARY = resolve(ROOT, 'target/release/ssr-server');

interface RawResponse {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  body: Buffer;
}

function rawGet(url: string, headers: Record<string, string> = {}): Promise<RawResponse> {
  return new Promise((resolveReq, reject) => {
    const req = httpRequest(url, { method: 'GET', headers }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (chunk: Buffer) => chunks.push(chunk));
      res.on('end', () => {
        resolveReq({
          status: res.statusCode ?? 0,
          headers: res.headers,
          body: Buffer.concat(chunks),
        });
      });
    });
    req.on('error', reject);
    req.end();
  });
}

async function startServer(t: { after: (fn: () => Promise<void>) => void }): Promise<string> {
  const server = spawn(BINARY, [], {
    cwd: ROOT,
    env: { ...process.env, HOST: '127.0.0.1', PORT: '0' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const exited = once(server, 'close');
  t.after(async () => {
    server.kill('SIGTERM');
    await exited;
  });

  let output = '';
  server.stdout.setEncoding('utf8').on('data', (chunk: string) => {
    output += chunk;
  });
  server.stderr.setEncoding('utf8').on('data', (chunk: string) => {
    output += chunk;
  });

  return new Promise<string>((resolveBase, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`Rust server did not start:\n${output}`)),
      8000,
    );
    server.stdout.on('data', () => {
      const match = output.match(/Server listening on http:\/\/localhost:(\d+)/);
      if (match) {
        clearTimeout(timer);
        resolveBase(`http://127.0.0.1:${match[1]}`);
      }
    });
    server.once('close', () => {
      clearTimeout(timer);
      reject(new Error(`Rust server exited early:\n${output}`));
    });
  });
}

test('client island JS bundle stays within ultra-lightweight size budgets', () => {
  const manifest = JSON.parse(
    readFileSync(resolve(ROOT, 'dist/manifest.json'), 'utf8'),
  ) as BuildManifest;

  assert.equal(manifest.schemaVersion, MANIFEST_SCHEMA_VERSION);
  assert.ok(manifest.criticalCss.base, 'Manifest must include base critical CSS');
  assert.ok(manifest.criticalCss.home, 'Manifest must include home critical CSS');
  assert.ok(manifest.criticalCss.about, 'Manifest must include about critical CSS');
  assert.match(manifest.islandLoaderUrl, /^\/assets\/island-loader-[\w-]+\.js$/);
  // Total JS across loader + signals + all 3 islands must stay under 3.5 KB gzipped and 3 KB Brotli
  assert.ok(
    manifest.bundleBudget.totalJsGzipBytes < 3500,
    `Expected total JS gzip < 3500 B, got ${manifest.bundleBudget.totalJsGzipBytes} B`,
  );
  assert.ok(
    manifest.bundleBudget.totalJsBrotliBytes < 3000,
    `Expected total JS brotli < 3000 B, got ${manifest.bundleBudget.totalJsBrotliBytes} B`,
  );
  // Initial loader alone must be under 2 KB gzipped
  assert.ok(
    manifest.bundleBudget.loaderGzipBytes < 2048,
    `Expected loader gzip < 2048 B, got ${manifest.bundleBudget.loaderGzipBytes} B`,
  );
});

test('Rust SSR server: health, 404, streaming SSR, 0-JS static page, caching & pre-compressed assets', {
  timeout: 15_000,
}, async (t) => {
  const base = await startServer(t);

  // 1. Health & 404 & favicon
  const health = await fetch(`${base}/health`);
  assert.equal(health.status, 200);
  assert.equal(await health.text(), 'ok');

  const missing = await fetch(`${base}/missing-route`);
  assert.equal(missing.status, 404);
  assert.equal(missing.headers.get('x-content-type-options'), 'nosniff');

  const favicon = await fetch(`${base}/favicon.ico`);
  assert.equal(favicon.status, 200);
  assert.match(favicon.headers.get('content-type') ?? '', /^image\/x-icon/);

  // 2. Interactive Home page (`/`): streaming SSR, inlined critical CSS, selective islands
  const homeRes = await fetch(`${base}/`);
  assert.equal(homeRes.status, 200);
  assert.equal(homeRes.headers.get('x-ssr-mode'), 'streaming');
  const homeHtml = await homeRes.text();

  assert.ok(homeHtml.startsWith('<!DOCTYPE html>'));
  assert.ok(homeHtml.includes('<title>Home Page</title>'));
  assert.match(homeHtml, /<style>.*box-sizing:border-box.*<\/style>/);
  assert.ok(homeHtml.includes('.home-page'));
  assert.ok(homeHtml.includes('.footer'));
  assert.ok(homeHtml.includes('@view-transition{navigation:auto}'));
  assert.ok(!homeHtml.includes('.about-page'), 'Home page must not include About CSS');
  assert.doesNotMatch(homeHtml, /<link rel="stylesheet"/, 'Critical CSS must be inlined');
  assert.match(homeHtml, /<script type="speculationrules">/);
  assert.match(homeHtml, /data-island="home-counter" data-hydrate="interaction"/);
  assert.match(homeHtml, /data-island="home-metrics" data-hydrate="visible"/);
  assert.match(homeHtml, /data-island="home-theme" data-hydrate="idle"/);
  assert.match(homeHtml, /data-streamed-chunk="true"/);
  assert.match(homeHtml, /Count: 0/);

  const propsMatch = homeHtml.match(
    /data-island="home-counter"[\s\S]*?<script type="application\/json" data-island-props>([^<]+)<\/script>/,
  );
  assert.ok(propsMatch);
  assert.deepEqual(JSON.parse(propsMatch[1]), { initialCount: 0 });

  // 3. True streaming verification: `<head>` arrives before delayed async chunk completes
  const streamCheck = await new Promise<{ firstChunkMs: number; totalMs: number; html: string }>(
    (resolveStream, reject) => {
      const start = performance.now();
      let firstChunkMs = -1;
      const chunks: Buffer[] = [];
      const req = httpRequest(`${base}/?delay=80`, { method: 'GET' }, (res) => {
        res.on('data', (chunk: Buffer) => {
          if (firstChunkMs < 0) {
            firstChunkMs = performance.now() - start;
          }
          chunks.push(chunk);
        });
        res.on('end', () => {
          resolveStream({
            firstChunkMs,
            totalMs: performance.now() - start,
            html: Buffer.concat(chunks).toString('utf8'),
          });
        });
      });
      req.on('error', reject);
      req.end();
    },
  );
  assert.ok(
    streamCheck.firstChunkMs < 50,
    `Expected <head> chunk to flush immediately (<50ms), got ${streamCheck.firstChunkMs.toFixed(1)}ms`,
  );
  assert.ok(
    streamCheck.totalMs >= 75,
    `Expected delayed tail chunk to complete after ~80ms, got ${streamCheck.totalMs.toFixed(1)}ms`,
  );
  assert.ok(streamCheck.html.includes('data-streamed-chunk="true"'));

  // 4. Static About page (`/about`): 0 bytes of executable JS, isolated critical CSS, smart cache HIT
  const about1 = await fetch(`${base}/about`);
  assert.equal(about1.status, 200);
  assert.equal(about1.headers.get('x-cache'), 'MISS');
  assert.match(about1.headers.get('cache-control') ?? '', /stale-while-revalidate/);
  const aboutHtml = await about1.text();

  assert.ok(aboutHtml.includes('<title>About Us</title>'));
  assert.ok(aboutHtml.includes('.about-page'));
  assert.ok(!aboutHtml.includes('.home-page'), 'About page must not include Home CSS');
  assert.doesNotMatch(aboutHtml, /data-island=/);
  assert.doesNotMatch(aboutHtml, /<script[^>]+src=/, 'About page must ship 0 executable JS');
  assert.doesNotMatch(aboutHtml, /<script type="module"/);

  const about2 = await fetch(`${base}/about`);
  assert.equal(about2.status, 200);
  assert.equal(about2.headers.get('x-cache'), 'HIT');

  // 5. Pre-compressed zero-copy asset serving (Brotli, Gzip, ETag 304, immutable cache headers)
  const loaderScript = homeHtml.match(/<script type="module" src="([^"]+)"/)?.[1];
  assert.ok(loaderScript, 'Home page must include island loader module script');

  const brRes = await rawGet(`${base}${loaderScript}`, { 'Accept-Encoding': 'gzip, br' });
  assert.equal(brRes.status, 200);
  assert.equal(brRes.headers['content-encoding'], 'br');
  assert.equal(brRes.headers['cache-control'], 'public, max-age=31536000, immutable');
  assert.ok(brRes.headers.etag);
  const brDecoded = brotliDecompressSync(brRes.body).toString('utf8');
  assert.ok(brDecoded.includes('data-island'));

  const gzRes = await rawGet(`${base}${loaderScript}`, { 'Accept-Encoding': 'gzip' });
  assert.equal(gzRes.status, 200);
  assert.equal(gzRes.headers['content-encoding'], 'gzip');
  const gzDecoded = gunzipSync(gzRes.body).toString('utf8');
  assert.equal(gzDecoded, brDecoded);

  const notModified = await rawGet(`${base}${loaderScript}`, {
    'Accept-Encoding': 'br',
    'If-None-Match': String(brRes.headers.etag),
  });
  assert.equal(notModified.status, 304);
});
