import { Router } from 'express';
import { renderPage } from '../render.js';

export const pagesRouter = Router();

pagesRouter.get('/', async (req, res) => {
  const html = await renderPage('home', { title: 'Home Page', initialCount: 0 }, req.originalUrl);
  res.send(html);
});

pagesRouter.get('/about', async (req, res) => {
  const seo = { title: 'About Us', description: 'About this SSR demo.' };
  res.send(await renderPage('about', seo, req.originalUrl));
});

pagesRouter.get('/contact', async (req, res) => {
  const seo = { title: 'Contact', description: 'Get in touch with us.' };
  res.send(await renderPage('contact', seo, req.originalUrl));
});
