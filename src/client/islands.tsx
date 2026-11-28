import type { FunctionComponent } from 'react';
import { hydrateRoot } from 'react-dom/client';
import type { IslandDefinition } from '../islands/definition.js';

export function hydrateIslands(definitions: readonly IslandDefinition<never>[]) {
  const components = new Map(definitions.map(({ name, Component }) => [name, Component] as const));

  for (const root of document.querySelectorAll<HTMLElement>('[data-island]')) {
    const { island: name, islandPrefix } = root.dataset;
    const Component = name ? components.get(name) : undefined;
    if (!Component) {
      console.error(`Unregistered island "${name}"`);
      continue;
    }

    try {
      const script = root.nextElementSibling;
      if (!(script instanceof HTMLScriptElement) || !script.hasAttribute('data-island-props')) {
        throw new Error(`Missing props for island "${name}"`);
      }
      const props: unknown = JSON.parse(script.textContent ?? '');
      if (props === null || typeof props !== 'object' || Array.isArray(props)) {
        throw new TypeError(`Invalid props for island "${name}"`);
      }
      const HydratedComponent = Component as FunctionComponent<object>;
      hydrateRoot(root, <HydratedComponent {...props} />, { identifierPrefix: islandPrefix });
    } catch (error) {
      console.error(`Failed to hydrate island "${name}"`, error);
    }
  }
}
