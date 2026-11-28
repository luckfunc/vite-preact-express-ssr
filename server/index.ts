import path from 'node:path';
import express from 'express';
import { outputDirectories } from '../pages.config.js';
import { isProduction, port, root } from './env.js';
import { handleError, notFound } from './middleware/errors.js';
import { healthRouter } from './routes/health.js';
import { pagesRouter } from './routes/pages.js';

const app = express();
app.disable('x-powered-by');
app.use(healthRouter);

const vite = isProduction ? undefined : (await import('./vite.js')).vite;
if (vite) {
  app.use(vite.middlewares);
} else {
  app.use(express.static(path.join(root, outputDirectories.client), { index: false }));
}

app.use(pagesRouter);
app.use(notFound);
app.use(handleError);

const server = app.listen(port, () => {
  const address = server.address();
  if (address && typeof address !== 'string') {
    console.log(`Server listening on http://localhost:${address.port}`);
  }
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, async () => {
    server.close();
    await vite?.close();
  });
}
