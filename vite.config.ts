import preact from '@preact/preset-vite';
import { defineConfig } from 'vite';
import { outputDirectories, pages } from './pages.config.ts';
import { pageAssets } from './tooling/vite/page-assets.ts';

export default defineConfig(({ isSsrBuild }) => ({
  plugins: [
    preact({ reactAliasesEnabled: false }),
    pageAssets({ pages, serverDirectory: outputDirectories.server }),
  ],
  build: {
    outDir: isSsrBuild ? outputDirectories.server : outputDirectories.client,
    emptyOutDir: true,
    manifest: true,
    ssrEmitAssets: true,
    rolldownOptions: {
      input: Object.fromEntries(
        Object.entries(pages).map(([name, entry]) => [
          name,
          `.${isSsrBuild ? entry.server : entry.client}`,
        ]),
      ),
    },
  },
}));
