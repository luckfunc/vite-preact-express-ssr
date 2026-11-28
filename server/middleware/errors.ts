import type { ErrorRequestHandler, RequestHandler } from 'express';
import { isProduction } from '../env.js';

export const notFound: RequestHandler = (_req, res) => {
  res.status(404).type('text').send('Not found');
};

export const handleError: ErrorRequestHandler = async (error, _req, res, next) => {
  if (!isProduction && error instanceof Error) {
    const { vite } = await import('../vite.js');
    vite.ssrFixStacktrace(error);
  }
  console.error(error);
  if (res.headersSent) {
    next(error);
    return;
  }
  res.status(500).type('text').send('Internal server error');
};
