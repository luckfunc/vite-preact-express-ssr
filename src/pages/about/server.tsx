import type { PageAssets, Seo } from '../../../shared/ssr.js';
import { renderDocument } from '../../ssr/document.js';
import AboutPage from './index.js';

export function render(seo: Seo, assets: PageAssets): string {
  return renderDocument({ seo, assets, children: <AboutPage /> });
}
