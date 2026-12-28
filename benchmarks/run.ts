import { type ChildProcess, execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { cpus, platform, release } from 'node:os';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { brotliCompressSync, constants as zlibConstants, gzipSync } from 'node:zlib';
import type { BuildManifest } from '../src/shared/manifest.ts';
import { measureWebVitals, type WebVitalsResult } from './vitals.ts';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '..');
const baselineDir = resolve(__dirname, 'baseline-express-preact');
const loadgenSrc = resolve(__dirname, 'loadgen.rs');
const loadgenBinDir = resolve(__dirname, '.bin');
const loadgenBin = resolve(loadgenBinDir, 'loadgen');
const rustServerBin = resolve(rootDir, 'target/release/ssr-server');
const manifestPath = resolve(rootDir, 'dist/manifest.json');

const CONNECTIONS = Number.parseInt(process.env.BENCH_CONNECTIONS ?? '64', 10);
const WARMUP_SECS = Number.parseInt(process.env.BENCH_WARMUP_SECS ?? '1', 10);
const DURATION_SECS = Number.parseInt(process.env.BENCH_DURATION_SECS ?? '5', 10);

interface LoadgenResult {
  requests: number;
  errors: number;
  durationSecs: number;
  rps: number;
  throughputMbPerSec: number;
  latencyMs: { avg: number; p50: number; p95: number; p99: number };
  ttfbMs: { avg: number; p50: number; p95: number; p99: number };
}

interface ServerBenchmarkRow {
  target: string;
  route: string;
  encoding: string;
  rps: number;
  ttfbP50Ms: number;
  p50Ms: number;
  p95Ms: number;
  p99Ms: number;
  rssMb: number;
  errors: number;
}

interface PayloadRow {
  label: string;
  htmlRaw: number;
  htmlGzip: number;
  htmlBrotli: number;
  initialJsGzip: number;
  totalJsRaw: number;
  totalJsGzip: number;
  totalJsBrotli: number;
}

interface RunningServer {
  proc: ChildProcess;
  port: number;
  baseUrl: string;
  stop: () => Promise<void>;
}

function measureRssMb(pid: number): number {
  try {
    const statusPath = `/proc/${pid}/status`;
    if (existsSync(statusPath)) {
      const content = readFileSync(statusPath, 'utf8');
      const match = content.match(/^VmRSS:\s+(\d+)\s+kB$/m);
      if (match) {
        return Number((Number.parseInt(match[1], 10) / 1024).toFixed(1));
      }
    }
    const out = execFileSync('ps', ['-o', 'rss=', '-p', String(pid)], { encoding: 'utf8' }).trim();
    return Number((Number.parseInt(out, 10) / 1024).toFixed(1));
  } catch {
    return 0;
  }
}

function ensurePrerequisites(): BuildManifest {
  if (!existsSync(rustServerBin) || !existsSync(manifestPath)) {
    console.log('Building production client & Rust release server...');
    execFileSync('pnpm', ['build'], { cwd: rootDir, stdio: 'inherit' });
  }

  mkdirSync(loadgenBinDir, { recursive: true });
  const needsLoadgenBuild =
    !existsSync(loadgenBin) || statSync(loadgenSrc).mtimeMs > statSync(loadgenBin).mtimeMs;
  if (needsLoadgenBuild) {
    console.log('Compiling native load generator (benchmarks/loadgen.rs)...');
    execFileSync('rustc', ['-O', loadgenSrc, '-o', loadgenBin], { stdio: 'inherit' });
  }

  if (!existsSync(resolve(baselineDir, 'node_modules'))) {
    console.log('Installing isolated baseline Express + Preact dependencies...');
    execFileSync('pnpm', ['install', '--no-lockfile'], {
      cwd: baselineDir,
      stdio: 'inherit',
    });
  }

  if (!existsSync(resolve(baselineDir, 'dist/stats.json'))) {
    console.log('Building baseline Preact client hydration bundle...');
    execFileSync('node', ['build.mjs'], { cwd: baselineDir, stdio: 'inherit' });
  }

  return JSON.parse(readFileSync(manifestPath, 'utf8')) as BuildManifest;
}

async function startServer(
  command: string,
  args: string[],
  cwd: string,
  env: Record<string, string>,
): Promise<RunningServer> {
  const proc = spawn(command, args, {
    cwd,
    env: { ...process.env, ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  const port = await new Promise<number>((resolvePort, rejectPort) => {
    let logs = '';
    const timeout = setTimeout(() => {
      proc.kill('SIGTERM');
      rejectPort(new Error(`Server startup timeout (${command}). Output:\n${logs}`));
    }, 15_000);

    const onChunk = (chunk: Buffer) => {
      logs += chunk.toString();
      const match = logs.match(/listening on http:\/\/[^:]+:(\d+)/i);
      if (match) {
        clearTimeout(timeout);
        resolvePort(Number.parseInt(match[1], 10));
      }
    };

    proc.stdout?.on('data', onChunk);
    proc.stderr?.on('data', onChunk);
    proc.once('exit', (code) => {
      clearTimeout(timeout);
      rejectPort(new Error(`Server exited early (${code}). Output:\n${logs}`));
    });
  });

  const baseUrl = `http://127.0.0.1:${port}`;
  const health = await fetch(`${baseUrl}/health`);
  if (!health.ok) {
    proc.kill('SIGTERM');
    throw new Error(`Health check failed for ${command}: ${health.status}`);
  }

  return {
    proc,
    port,
    baseUrl,
    stop: async () => {
      if (proc.exitCode !== null) {
        return;
      }
      proc.kill('SIGTERM');
      await new Promise<void>((resolveStop) => {
        const timer = setTimeout(() => {
          proc.kill('SIGKILL');
          resolveStop();
        }, 3000);
        proc.once('exit', () => {
          clearTimeout(timer);
          resolveStop();
        });
      });
    },
  };
}

function runLoadgen(port: number, path: string, encoding: string): LoadgenResult {
  const output = execFileSync(
    loadgenBin,
    [
      '--host',
      '127.0.0.1',
      '--port',
      String(port),
      '--path',
      path,
      '--encoding',
      encoding,
      '--connections',
      String(CONNECTIONS),
      '--warmup',
      String(WARMUP_SECS),
      '--duration',
      String(DURATION_SECS),
    ],
    { encoding: 'utf8' },
  );
  return JSON.parse(output.trim()) as LoadgenResult;
}

async function measureHtmlSizes(
  url: string,
): Promise<{ raw: number; gzip: number; brotli: number }> {
  const res = await fetch(url, { headers: { 'Accept-Encoding': 'identity' } });
  const rawBuf = Buffer.from(await res.arrayBuffer());
  const gz = gzipSync(rawBuf, { level: 9 });
  const br = brotliCompressSync(rawBuf, {
    params: { [zlibConstants.BROTLI_PARAM_QUALITY]: 11 },
  });
  return { raw: rawBuf.length, gzip: gz.length, brotli: br.length };
}

function formatNumber(n: number): string {
  return Math.round(n).toLocaleString('en-US');
}

function formatBytes(bytes: number): string {
  if (bytes === 0) {
    return '0 B';
  }
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  return `${(bytes / 1024).toFixed(2)} KB`;
}

function printMarkdownTables(
  serverRows: ServerBenchmarkRow[],
  payloadRows: PayloadRow[],
  vitals: Record<string, WebVitalsResult> | null,
): void {
  const rustcVersion = execFileSync('rustc', ['--version'], { encoding: 'utf8' }).trim();
  const cpuModel = cpus()[0]?.model ?? 'Unknown CPU';
  const cpuCount = cpus().length;

  console.log('\n## Benchmark Environment\n');
  console.log(`- **OS**: ${platform()} ${release()}`);
  console.log(`- **CPU**: ${cpuModel} (${cpuCount} cores)`);
  console.log(`- **Rust**: ${rustcVersion}`);
  console.log(`- **Node.js**: ${process.version}`);
  console.log(
    `- **Load Profile**: ${CONNECTIONS} concurrent HTTP/1.1 keep-alive connections, ${WARMUP_SECS}s warmup + ${DURATION_SECS}s measurement`,
  );

  console.log('\n## Server-Side Benchmarks\n');
  console.log(
    '| Server | Route | Encoding | RPS | TTFB P50 | Latency P50 | Latency P95 | Latency P99 | RSS (MB) | Errors |',
  );
  console.log('| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |');
  for (const r of serverRows) {
    console.log(
      `| ${r.target} | \`${r.route}\` | \`${r.encoding}\` | **${formatNumber(r.rps)}** | ${r.ttfbP50Ms.toFixed(2)} ms | ${r.p50Ms.toFixed(2)} ms | ${r.p95Ms.toFixed(2)} ms | ${r.p99Ms.toFixed(2)} ms | ${r.rssMb.toFixed(1)} MB | ${r.errors} |`,
    );
  }

  console.log('\n## Client-Side & Payload Budgets\n');
  console.log(
    '| Target / Route | HTML Raw | HTML Gzip | HTML Brotli | Initial JS (Gzip) | Total JS Raw | Total JS Gzip | Total JS Brotli |',
  );
  console.log('| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |');
  for (const p of payloadRows) {
    console.log(
      `| ${p.label} | ${formatBytes(p.htmlRaw)} | ${formatBytes(p.htmlGzip)} | ${formatBytes(p.htmlBrotli)} | **${formatBytes(p.initialJsGzip)}** | ${formatBytes(p.totalJsRaw)} | **${formatBytes(p.totalJsGzip)}** | **${formatBytes(p.totalJsBrotli)}** |`,
    );
  }

  if (vitals) {
    console.log('\n## Headless Chrome Web Vitals (Cold Load, Median of 3 Runs)\n');
    console.log('| Target / Route | TTFB | FCP | DOMContentLoaded | JS Requests | JS Transfer |');
    console.log('| --- | ---: | ---: | ---: | ---: | ---: |');
    for (const [label, v] of Object.entries(vitals)) {
      console.log(
        `| ${label} | ${v.ttfbMs.toFixed(2)} ms | ${v.fcpMs.toFixed(2)} ms | ${v.domContentLoadedMs.toFixed(2)} ms | **${v.jsRequests}** | **${formatBytes(v.jsTransferBytes)}** |`,
      );
    }
  } else {
    console.log('\n_Headless Chrome not found — skipping Chrome Web Vitals measurement._\n');
  }
}

async function main(): Promise<void> {
  const manifest = ensurePrerequisites();
  const baselineStats = JSON.parse(
    readFileSync(resolve(baselineDir, 'dist/stats.json'), 'utf8'),
  ) as { rawBytes: number; gzipBytes: number; brotliBytes: number };

  const rustServer = await startServer(rustServerBin, [], rootDir, {
    HOST: '127.0.0.1',
    PORT: '0',
    DIST_DIR: resolve(rootDir, 'dist'),
  });

  const baselineServer = await startServer('node', ['server.mjs'], baselineDir, {
    HOST: '127.0.0.1',
    PORT: '0',
    NODE_ENV: 'production',
  });

  try {
    const serverRows: ServerBenchmarkRow[] = [];

    const cases: Array<{
      target: string;
      server: RunningServer;
      route: string;
      displayRoute: string;
      encoding: string;
    }> = [
      {
        target: 'Rust SSR (streaming)',
        server: rustServer,
        route: '/',
        displayRoute: 'GET /',
        encoding: 'identity',
      },
      {
        target: 'Rust SSR (cached 0-JS)',
        server: rustServer,
        route: '/about',
        displayRoute: 'GET /about',
        encoding: 'br',
      },
      {
        target: 'Rust SSR (cached 0-JS)',
        server: rustServer,
        route: '/about',
        displayRoute: 'GET /about',
        encoding: 'identity',
      },
      {
        target: 'Rust SSR (zero-copy asset)',
        server: rustServer,
        route: manifest.islandLoaderUrl,
        displayRoute: 'GET /assets/<loader>.js',
        encoding: 'br',
      },
      {
        target: 'Express + Preact SSR',
        server: baselineServer,
        route: '/',
        displayRoute: 'GET /',
        encoding: 'identity',
      },
      {
        target: 'Express + Preact SSR',
        server: baselineServer,
        route: '/',
        displayRoute: 'GET /',
        encoding: 'br',
      },
      {
        target: 'Express + Preact SSR',
        server: baselineServer,
        route: '/about',
        displayRoute: 'GET /about',
        encoding: 'identity',
      },
      {
        target: 'Express + Preact SSR',
        server: baselineServer,
        route: '/about',
        displayRoute: 'GET /about',
        encoding: 'br',
      },
    ];

    for (const c of cases) {
      console.log(`Benchmarking ${c.target} ${c.displayRoute} (${c.encoding})...`);
      const res = runLoadgen(c.server.port, c.route, c.encoding);
      const rssMb = measureRssMb(c.server.proc.pid!);
      serverRows.push({
        target: c.target,
        route: c.displayRoute,
        encoding: c.encoding,
        rps: res.rps,
        ttfbP50Ms: res.ttfbMs.p50,
        p50Ms: res.latencyMs.p50,
        p95Ms: res.latencyMs.p95,
        p99Ms: res.latencyMs.p99,
        rssMb,
        errors: res.errors,
      });
    }

    console.log('Measuring HTML & JS payload budgets...');
    const [rustAboutHtml, rustHomeHtml, baseHomeHtml, baseAboutHtml] = await Promise.all([
      measureHtmlSizes(`${rustServer.baseUrl}/about`),
      measureHtmlSizes(`${rustServer.baseUrl}/`),
      measureHtmlSizes(`${baselineServer.baseUrl}/`),
      measureHtmlSizes(`${baselineServer.baseUrl}/about`),
    ]);

    const payloadRows: PayloadRow[] = [
      {
        label: 'Rust SSR `/about` (0-JS)',
        htmlRaw: rustAboutHtml.raw,
        htmlGzip: rustAboutHtml.gzip,
        htmlBrotli: rustAboutHtml.brotli,
        initialJsGzip: 0,
        totalJsRaw: 0,
        totalJsGzip: 0,
        totalJsBrotli: 0,
      },
      {
        label: 'Rust SSR `/` (Selective Islands)',
        htmlRaw: rustHomeHtml.raw,
        htmlGzip: rustHomeHtml.gzip,
        htmlBrotli: rustHomeHtml.brotli,
        initialJsGzip: manifest.bundleBudget.loaderGzipBytes,
        totalJsRaw: manifest.bundleBudget.totalJsRawBytes,
        totalJsGzip: manifest.bundleBudget.totalJsGzipBytes,
        totalJsBrotli: manifest.bundleBudget.totalJsBrotliBytes,
      },
      {
        label: 'Express + Preact `/` (Full Hydration)',
        htmlRaw: baseHomeHtml.raw,
        htmlGzip: baseHomeHtml.gzip,
        htmlBrotli: baseHomeHtml.brotli,
        initialJsGzip: baselineStats.gzipBytes,
        totalJsRaw: baselineStats.rawBytes,
        totalJsGzip: baselineStats.gzipBytes,
        totalJsBrotli: baselineStats.brotliBytes,
      },
      {
        label: 'Express + Preact `/about` (Full Hydration)',
        htmlRaw: baseAboutHtml.raw,
        htmlGzip: baseAboutHtml.gzip,
        htmlBrotli: baseAboutHtml.brotli,
        initialJsGzip: baselineStats.gzipBytes,
        totalJsRaw: baselineStats.rawBytes,
        totalJsGzip: baselineStats.gzipBytes,
        totalJsBrotli: baselineStats.brotliBytes,
      },
    ];

    console.log('Measuring Headless Chrome Web Vitals...');
    const vitals = await measureWebVitals({
      'Rust SSR `/about` (0-JS)': `${rustServer.baseUrl}/about`,
      'Rust SSR `/` (Selective Islands)': `${rustServer.baseUrl}/`,
      'Express + Preact `/about`': `${baselineServer.baseUrl}/about`,
      'Express + Preact `/`': `${baselineServer.baseUrl}/`,
    });

    printMarkdownTables(serverRows, payloadRows, vitals);
  } finally {
    await Promise.all([rustServer.stop(), baselineServer.stop()]);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
