import preact from '@preact/preset-vite';
import { defineConfig } from 'vite';
import { outputDirectory, pages } from './pages.config.ts';

export default defineConfig({
  plugins: [preact({ reactAliasesEnabled: false })],
  server: {
    strictPort: true,
  },
  build: {
    outDir: outputDirectory,
    emptyOutDir: true,
    manifest: true,
    rolldownOptions: {
      input: Object.fromEntries(Object.entries(pages).map(([name, entry]) => [name, `.${entry}`])),
    },
  },
});
