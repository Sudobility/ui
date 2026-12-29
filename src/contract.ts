/**
 * `@sudobility/ui`: what every platform provides at the package root.
 *
 * This file is the contract TypeScript reads (the `types` condition); the
 * implementations are `index.web.ts` and `index.native.ts`, checked against
 * it in `tests/parity`. Subpaths: `@sudobility/ui/components`,
 * `/building_blocks`, `/building_blocks/firebase`, `/canvas`, `/threed`.
 */

/** The platform the running bundle was resolved for. */
export type UiPlatform = 'web' | 'ios' | 'android' | 'macos' | 'windows';

/**
 * Which implementation this import resolved to: `'web'` from the compiled
 * web entry, the React Native platform (`Platform.OS`) from the source entry
 * Metro takes.
 */
export declare const UI_PLATFORM: UiPlatform;
