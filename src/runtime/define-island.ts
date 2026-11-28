import type { FunctionComponent } from 'preact';

export interface IslandDefinition<Props extends object> {
  readonly name: string;
  readonly Component: FunctionComponent<Props>;
}

export function defineIsland<Props extends object>(
  name: string,
  Component: FunctionComponent<Props>,
): IslandDefinition<Props> {
  return { name, Component };
}
