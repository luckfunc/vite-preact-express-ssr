import type { PageAssets, Seo } from '../../../shared/ssr.js';
import { renderDocument } from '../../runtime/document.js';
import ContactPage from './index.js';

export function render(seo: Seo, assets: PageAssets): string {
  return renderDocument({ seo, assets, children: <ContactPage /> });
}
