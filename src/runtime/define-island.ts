import type { FunctionComponent } from 'preact';

export type HydrateStrategy = 'load' | 'idle' | 'visible';

export interface IslandDefinition<Props extends object> {
  readonly name: string;
  readonly Component: FunctionComponent<Props>;
}

export type IslandLoader = () => Promise<IslandDefinition<any>>;

export function defineIsland<Props extends object>(
  name: string,
  Component: FunctionComponent<Props>,
): IslandDefinition<Props> {
  return { name, Component };
}
