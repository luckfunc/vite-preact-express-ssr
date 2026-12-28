/**
 * Hydration trigger directive emitted by Rust (`HydrateStrategy` in `server-rs/src/render/island.rs`).
 */
export type HydrateDirective = 'load' | 'idle' | 'visible' | 'interaction';

/**
 * Contract every island module in `src/islands/<name>.ts` exports as its `default` function.
 */
export type IslandMount<P = Record<string, unknown>> = (root: HTMLElement, props: P) => void;

export interface IslandModule {
  default: IslandMount<never>;
}
