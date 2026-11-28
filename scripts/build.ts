import { build } from 'vite';

// Build SSR first to discover page styles, then bundle browser assets.
await build({ build: { ssr: true } });
await build();
