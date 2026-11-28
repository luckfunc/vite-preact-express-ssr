import type { HomeProps } from './shared/pages/home.js';
import type { Seo } from './shared/ssr.js';

export interface PageProps {
  home: HomeProps;
  about: Seo;
  contact: Seo;
}

export type PageName = keyof PageProps;

export const outputDirectories = {
  client: 'dist/client',
  server: 'dist/server',
};

export const pages = {
  home: { client: '/src/pages/home/client.tsx', server: '/src/pages/home/server.tsx' },
  about: { client: '/src/pages/about/client.tsx', server: '/src/pages/about/server.tsx' },
  contact: { client: '/src/pages/contact/client.tsx', server: '/src/pages/contact/server.tsx' },
} satisfies Record<PageName, { client: string; server: string }>;
