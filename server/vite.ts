import { createServer } from 'vite';
import { root } from './env.js';

// Only loaded in development; the exported server is ready to use.
export const vite = await createServer({
  root,
  appType: 'custom',
  server: {
    middlewareMode: true,
    ws: { port: Number(process.env.HMR_PORT ?? 24678) },
  },
});
