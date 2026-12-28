import preact from '@preact/preset-vite';
import { defineConfig } from 'vite';
import { clientEntry, outputDirectories, pages } from './pages.config.ts';
import { islandId } from './tooling/vite/island-id.ts';

export default defineConfig(({ isSsrBuild }) => ({
  plugins: [preact({ reactAliasesEnabled: false }), islandId()],
  build: {
    outDir: isSsrBuild ? outputDirectories.server : outputDirectories.client,
    emptyOutDir: true,
    manifest: true,
    ssrEmitAssets: true,
    target: 'es2022',
    modulePreload: { polyfill: false },
    rolldownOptions: {
      input: isSsrBuild
        ? Object.fromEntries(
            Object.entries(pages).map(([name, entry]) => [name, `.${entry.server}`]),
          )
        : { client: `.${clientEntry}` },
    },
  },
}));
