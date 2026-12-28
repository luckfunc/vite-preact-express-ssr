import type { ComponentChildren } from 'preact';
import { renderToString } from 'preact-render-to-string';
import type { PageAssets, Seo } from '../../shared/ssr.js';
import '../assets/css/common.less';

interface DocumentProps {
  seo: Seo;
  assets: PageAssets;
  children: ComponentChildren;
}

function Document({ seo, assets, children }: DocumentProps) {
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <link rel="icon" href="/favicon.ico" sizes="16x16 32x32 48x48" />
        <title>{seo.title}</title>
        <meta name="description" content={seo.description} />
        {seo.canonical && <link rel="canonical" href={seo.canonical} />}
        {assets.preloads?.map((href) => (
          <link key={href} rel="modulepreload" href={href} />
        ))}
        {assets.styles.map((style) => (
          <link key={style.href} rel="stylesheet" {...style} />
        ))}
      </head>
      <body>
        <div id="root">{children}</div>
        {assets.script && <script type="module" src={assets.script} />}
      </body>
    </html>
  );
}

export function renderDocument(props: DocumentProps): string {
  return `<!doctype html>${renderToString(<Document {...props} />)}`;
}
