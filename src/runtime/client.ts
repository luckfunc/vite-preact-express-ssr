import type { IslandDefinition } from './define-island.js';
import { hydrateIslands } from './hydrate.js';

const islands = import.meta.glob<IslandDefinition<any>>(
  ['/src/islands/**/*.island.tsx', '/src/pages/*/islands/**/*.island.tsx'],
  { import: 'default' },
);

hydrateIslands(islands);
