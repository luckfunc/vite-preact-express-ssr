import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { test } from 'node:test';

async function findFreePort(): Promise<number> {
  const socket = createServer().listen(0);
  await once(socket, 'listening');
  const address = socket.address();
  assert.ok(address && typeof address !== 'string');
  await new Promise<void>((resolve, reject) => {
    socket.close((error) => (error ? reject(error) : resolve()));
  });
  return address.port;
}

for (const mode of ['development', 'production'] as const) {
  test(`${mode}: serves SSR pages, isolated styles and the island entry`, {
    timeout: 20_000,
  }, async (t) => {
    const dev = mode === 'development';
    const hmrPort = dev ? String(await findFreePort()) : '';
    const args = dev ? ['--import', 'tsx', 'server/index.ts'] : ['dist/node/server/index.js'];
    const server = spawn(process.execPath, args, {
      env: { ...process.env, NODE_ENV: mode, PORT: '0', HMR_PORT: hmrPort },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const exited = once(server, 'close');
    t.after(async () => {
      server.kill('SIGKILL');
      await exited;
    });
    let output = '';
    server.stderr.setEncoding('utf8').on('data', (chunk: string) => {
      output += chunk;
    });
    server.stdout.setEncoding('utf8').on('data', (chunk: string) => {
      output += chunk;
    });
    const base = await new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`Server did not start:\n${output}`)), 10_000);
      server.stdout.on('data', () => {
        const port = output.match(/Server listening on http:\/\/localhost:(\d+)/)?.[1];
        if (port) {
          clearTimeout(timer);
          resolve(`http://127.0.0.1:${port}`);
        }
      });
      server.once('close', () => {
        clearTimeout(timer);
        reject(new Error(`Server exited:\n${output}`));
      });
    });

    const health = await fetch(`${base}/health`);
    assert.equal(health.status, 200);
    assert.equal(await health.text(), 'ok');
    const favicon = await fetch(`${base}/favicon.ico`);
    assert.equal(favicon.status, 200);
    assert.match(
      favicon.headers.get('content-type') ?? '',
      /^image\/(?:x-icon|vnd\.microsoft\.icon)/,
    );
    assert.equal((await fetch(`${base}/missing`)).status, 404);

    const routes = [
      { url: '/', title: 'Home Page', css: '.home-page' },
      { url: '/about', title: 'About Us', css: '.about-page' },
    ];
    for (const { url, title, css } of routes) {
      const response = await fetch(`${base}${url}`);
      const html = await response.text();
      assert.equal(response.status, 200, `${url}\n${output}`);
      assert.ok(html.startsWith('<!doctype html>'));
      assert.ok(html.includes(`<title>${title}</title>`));
      assert.match(html, /<link rel="icon" href="\/favicon\.ico"/);
      assert.equal(html.includes('/@vite/client'), dev);
      assert.doesNotMatch(html, /\/@react-refresh/);
      assert.match(html, /stroke-width="2"/);
      const links = [...html.matchAll(/<link rel="stylesheet" href="([^"]+)"/g)];
      assert.ok(links.length > 0);
      const styles = await Promise.all(
        links.map(async ([, href]) => {
          const asset = await fetch(new URL(href, base));
          assert.equal(asset.status, 200, href);
          assert.match(asset.headers.get('content-type') ?? '', /^text\/css/);
          return asset.text();
        }),
      );
      const pageCss = styles.join('\n');
      assert.ok(pageCss.includes(css));
      assert.match(pageCss, /box-sizing:\s*border-box/);
      for (const other of routes) {
        if (other.url !== url) {
          assert.ok(!pageCss.includes(other.css), `${url} loaded ${other.css}`);
        }
      }
      if (url === '/') {
        assert.match(html, /data-island="home-counter"/);
        assert.match(pageCss, /\.footer\s*\{/); // Footer is rendered only on the server.
        if (dev) {
          const stylesheet = '/src/pages/home/components/footer/style.less?direct';
          assert.ok(links.some(([, href]) => href === stylesheet));
        }
        assert.match(html, /<button type="button">Count: 0<\/button>/);
        const data = html.match(
          /<script type="application\/json" data-island-props(?:="")?>([^<]+)<\/script>/,
        )?.[1];
        assert.ok(data);
        assert.deepEqual(JSON.parse(data), { initialCount: 0 });
        const script = [...html.matchAll(/<script type="module" src="([^"]+)"/g)].at(-1)?.[1];
        assert.ok(script);
        const asset = await fetch(new URL(script, base));
        assert.equal(asset.status, 200);
        assert.match(asset.headers.get('content-type') ?? '', /javascript/);
      } else {
        assert.doesNotMatch(html, /data-island=/);
      }
    }
  });
}
