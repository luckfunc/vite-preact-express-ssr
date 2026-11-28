import type { HomeProps } from '../../../shared/pages/home.js';
import type { PageAssets } from '../../../shared/ssr.js';
import { renderDocument } from '../../ssr/document.js';
import HomePage from './index.js';

export function render(props: HomeProps, assets: PageAssets): string {
  return renderDocument({
    seo: { title: props.title, description: 'A multi-page React SSR demo.' },
    assets,
    children: <HomePage {...props} />,
  });
}
