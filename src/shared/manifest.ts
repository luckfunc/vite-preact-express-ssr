/**
 * Shared build manifest contract emitted by `scripts/build.ts` (`dist/manifest.json`)
 * and consumed by `server-rs/src/manifest.rs`.
 *
 * Keep `MANIFEST_SCHEMA_VERSION` and field names in sync with `server-rs/src/manifest.rs`.
 */
export const MANIFEST_SCHEMA_VERSION = 1 as const;

export interface BundleBudget {
  totalJsRawBytes: number;
  totalJsGzipBytes: number;
  totalJsBrotliBytes: number;
  loaderGzipBytes: number;
  loaderBrotliBytes: number;
}

export interface BuildManifest {
  schemaVersion: number;
  islandLoaderUrl: string;
  /**
   * Minified critical CSS keyed by page identifier (e.g., `"home"`, `"about"`, `"base"`).
   * Adding a new `src/styles/pages/<name>.less` file automatically populates `criticalCss[name]`.
   */
  criticalCss: Record<string, string>;
  bundleBudget: BundleBudget;
}
