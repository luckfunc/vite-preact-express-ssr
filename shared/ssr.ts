export interface Seo {
  title: string;
  description: string;
  canonical?: string;
}

export interface Stylesheet {
  href: string;
  'data-vite-dev-id'?: string;
}

export interface PageAssets {
  script: string;
  styles: Stylesheet[];
}
