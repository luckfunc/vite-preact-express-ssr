import { spawn } from 'node:child_process';
import { resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..');

function run(cmd: string, args: string[]): Promise<number> {
  return new Promise((resolveExit, reject) => {
    const child = spawn(cmd, args, {
      cwd: ROOT,
      stdio: 'inherit',
      env: process.env,
    });
    child.on('error', reject);
    child.on('exit', (code) => resolveExit(code ?? 0));
  });
}

async function main(): Promise<void> {
  const buildCode = await run('pnpm', ['build:client']);
  if (buildCode !== 0) {
    process.exit(buildCode);
  }

  const server = spawn('cargo', ['run'], {
    cwd: ROOT,
    stdio: 'inherit',
    env: { ...process.env, RUST_ENV: 'development' },
  });

  const shutdown = () => {
    server.kill('SIGTERM');
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  server.on('exit', (code) => {
    process.exit(code ?? 0);
  });
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
