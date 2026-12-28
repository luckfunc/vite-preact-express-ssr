import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export interface WebVitalsResult {
  ttfbMs: number;
  fcpMs: number;
  domContentLoadedMs: number;
  jsRequests: number;
  jsTransferBytes: number;
}

const CANDIDATE_CHROME_PATHS = [
  process.env.CHROME_BIN,
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].filter((p): p is string => Boolean(p));

export function findChromeBinary(): string | null {
  for (const path of CANDIDATE_CHROME_PATHS) {
    if (existsSync(path)) {
      return path;
    }
  }
  return null;
}

class CdpClient {
  private ws: WebSocket;
  private nextId = 1;
  private pending = new Map<
    number,
    { resolve: (val: any) => void; reject: (err: Error) => void }
  >();
  private listeners = new Map<string, Set<(params: any) => void>>();

  private constructor(ws: WebSocket) {
    this.ws = ws;
    ws.addEventListener('message', (event) => {
      const msg = JSON.parse(String(event.data));
      if (typeof msg.id === 'number') {
        const entry = this.pending.get(msg.id);
        if (entry) {
          this.pending.delete(msg.id);
          if (msg.error) {
            entry.reject(new Error(msg.error.message || 'CDP error'));
          } else {
            entry.resolve(msg.result);
          }
        }
      } else if (typeof msg.method === 'string') {
        const handlers = this.listeners.get(msg.method);
        if (handlers) {
          for (const handler of handlers) {
            handler(msg.params);
          }
        }
      }
    });
  }

  static async connect(wsUrl: string): Promise<CdpClient> {
    const ws = new WebSocket(wsUrl);
    await new Promise<void>((resolve, reject) => {
      const onOpen = () => {
        ws.removeEventListener('error', onError);
        resolve();
      };
      const onError = (err: Event) => {
        ws.removeEventListener('open', onOpen);
        reject(new Error(`CDP WebSocket error: ${String(err)}`));
      };
      ws.addEventListener('open', onOpen, { once: true });
      ws.addEventListener('error', onError, { once: true });
    });
    return new CdpClient(ws);
  }

  send(method: string, params: Record<string, unknown> = {}): Promise<any> {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  on(method: string, handler: (params: any) => void): () => void {
    let set = this.listeners.get(method);
    if (!set) {
      set = new Set();
      this.listeners.set(method, set);
    }
    set.add(handler);
    return () => {
      set?.delete(handler);
    };
  }

  close(): void {
    this.ws.close();
  }
}

function median(values: number[]): number {
  if (values.length === 0) {
    return 0;
  }
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) {
    return sorted[mid];
  }
  return (sorted[mid - 1] + sorted[mid]) / 2;
}

async function measureSingleNavigation(debugPort: number, url: string): Promise<WebVitalsResult> {
  const targetRes = await fetch(`http://127.0.0.1:${debugPort}/json/new?about:blank`, {
    method: 'PUT',
  });
  const target = (await targetRes.json()) as { id: string; webSocketDebuggerUrl: string };
  const client = await CdpClient.connect(target.webSocketDebuggerUrl);

  try {
    await client.send('Page.enable');
    await client.send('Network.enable');
    await client.send('Runtime.enable');
    await client.send('Network.setCacheDisabled', { cacheDisabled: true });

    const jsRequestIds = new Set<string>();
    let jsTransferBytes = 0;

    client.on('Network.responseReceived', (params) => {
      const mime = String(params?.response?.mimeType ?? '').toLowerCase();
      const reqUrl = String(params?.response?.url ?? '');
      if (mime.includes('javascript') || /\.m?js(\?|$)/.test(reqUrl)) {
        jsRequestIds.add(String(params.requestId));
      }
    });

    client.on('Network.loadingFinished', (params) => {
      const reqId = String(params?.requestId ?? '');
      if (jsRequestIds.has(reqId)) {
        jsTransferBytes += Number(params?.encodedDataLength ?? 0);
      }
    });

    const loaded = new Promise<void>((resolve) => {
      const off = client.on('Page.loadEventFired', () => {
        off();
        resolve();
      });
    });

    await client.send('Page.navigate', { url });
    await loaded;
    // Allow FCP paint entry and idle/visible island scheduling to settle.
    await new Promise((r) => setTimeout(r, 150));

    const evalRes = await client.send('Runtime.evaluate', {
      expression: `(() => {
        const nav = performance.getEntriesByType('navigation')[0];
        const fcp = performance.getEntriesByName('first-contentful-paint')[0];
        return {
          ttfbMs: nav ? Math.max(0, nav.responseStart - nav.requestStart) : 0,
          fcpMs: fcp ? fcp.startTime : 0,
          domContentLoadedMs: nav ? Math.max(0, nav.domContentLoadedEventEnd - nav.startTime) : 0,
        };
      })()`,
      returnByValue: true,
    });

    const timing = evalRes?.result?.value ?? {
      ttfbMs: 0,
      fcpMs: 0,
      domContentLoadedMs: 0,
    };

    return {
      ttfbMs: Number(timing.ttfbMs) || 0,
      fcpMs: Number(timing.fcpMs) || 0,
      domContentLoadedMs: Number(timing.domContentLoadedMs) || 0,
      jsRequests: jsRequestIds.size,
      jsTransferBytes,
    };
  } finally {
    client.close();
    await fetch(`http://127.0.0.1:${debugPort}/json/close/${target.id}`).catch(() => {});
  }
}

export async function measureWebVitals(
  urls: Record<string, string>,
  runsPerUrl = 3,
): Promise<Record<string, WebVitalsResult> | null> {
  const chromeBin = findChromeBinary();
  if (!chromeBin) {
    return null;
  }

  const userDataDir = mkdtempSync(join(tmpdir(), 'ssr-bench-chrome-'));
  const chrome = spawn(
    chromeBin,
    [
      '--headless=new',
      '--no-sandbox',
      '--disable-gpu',
      '--disable-dev-shm-usage',
      '--remote-debugging-port=0',
      `--user-data-dir=${userDataDir}`,
      'about:blank',
    ],
    { stdio: ['ignore', 'ignore', 'pipe'] },
  );

  try {
    const debugPort = await new Promise<number>((resolve, reject) => {
      let stderr = '';
      const timeout = setTimeout(() => {
        reject(new Error(`Timed out waiting for Chrome DevTools port. stderr: ${stderr}`));
      }, 15_000);

      chrome.stderr?.on('data', (chunk: Buffer) => {
        stderr += chunk.toString();
        const match = stderr.match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//);
        if (match) {
          clearTimeout(timeout);
          resolve(Number.parseInt(match[1], 10));
        }
      });

      chrome.once('exit', (code) => {
        clearTimeout(timeout);
        reject(new Error(`Chrome exited early (${code}). stderr: ${stderr}`));
      });
    });

    const results: Record<string, WebVitalsResult> = {};
    for (const [label, url] of Object.entries(urls)) {
      // Warmup navigation to eliminate cold renderer startup noise
      await measureSingleNavigation(debugPort, url);

      const samples: WebVitalsResult[] = [];
      for (let i = 0; i < runsPerUrl; i++) {
        samples.push(await measureSingleNavigation(debugPort, url));
      }

      results[label] = {
        ttfbMs: Number(median(samples.map((s) => s.ttfbMs)).toFixed(2)),
        fcpMs: Number(median(samples.map((s) => s.fcpMs)).toFixed(2)),
        domContentLoadedMs: Number(median(samples.map((s) => s.domContentLoadedMs)).toFixed(2)),
        jsRequests: Math.round(median(samples.map((s) => s.jsRequests))),
        jsTransferBytes: Math.round(median(samples.map((s) => s.jsTransferBytes))),
      };
    }

    return results;
  } finally {
    chrome.kill('SIGTERM');
    await new Promise((r) => setTimeout(r, 150));
    rmSync(userDataDir, { recursive: true, force: true });
  }
}
