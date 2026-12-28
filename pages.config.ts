import type { HomeProps } from './shared/pages/home.js';
import type { Seo } from './shared/ssr.js';

export interface PageProps {
  home: HomeProps;
  about: Seo;
}

export type PageName = keyof PageProps;

export interface PageConfig {
  server: string;
  /** Set true for pages that render one or more `<Island>` components. */
  islands?: boolean;
}

export const outputDirectories = {
  client: 'dist/client',
  server: 'dist/server',
};

export const clientEntry = '/src/runtime/client.ts';

export const pages: Record<PageName, PageConfig> = {
  home: { server: '/src/pages/home/server.tsx', islands: true },
  about: { server: '/src/pages/about/server.tsx' },
};
