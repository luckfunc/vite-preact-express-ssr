import type { HomeProps } from '../../../shared/pages/home.js';
import type { PageAssets } from '../../../shared/ssr.js';
import { renderDocument } from '../../runtime/document.js';
import HomePage from './index.js';

export function render(props: HomeProps, assets: PageAssets): string {
  return renderDocument({
    seo: { title: props.title, description: 'A multi-page Preact SSR demo.' },
    assets,
    children: <HomePage {...props} />,
  });
}
