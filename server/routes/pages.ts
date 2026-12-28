import { Router } from 'express';
import { isProduction } from '../env.js';
import { renderPage } from '../render.js';

export const pagesRouter = Router();

pagesRouter.get('/', async (req, res) => {
  const html = await renderPage('home', { title: 'Home Page', initialCount: 0 }, req.originalUrl);
  res.setHeader('Cache-Control', 'no-cache');
  res.send(html);
});

pagesRouter.get('/about', async (req, res) => {
  const seo = { title: 'About Us', description: 'About this SSR demo.' };
  const html = await renderPage('about', seo, req.originalUrl);
  if (isProduction) {
    res.setHeader('Cache-Control', 'public, max-age=60, stale-while-revalidate=300');
  }
  res.send(html);
});
