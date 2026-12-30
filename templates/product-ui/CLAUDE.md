# __dir__

> **Git policy — never auto-commit or auto-push.** Run `git commit`, `git push`,
> or publish only when the user explicitly asks in that turn.

__Product__'s presentational UI for its web and React Native apps, from one
source. The apps keep routing, data fetching, auth and platform glue, and
render these components with props. Conventions shared by every product
`_ui` library: `~/projects/ui/docs/product-ui-conventions.md`
(`node ~/projects/ui/scripts/check-product-ui.mjs .` checks them).

- **Import UI only from `@sudobility/ui` subpaths.** No `react-dom`,
  `react-native`, platform packages, DOM elements, `window`/`navigator`,
  routers, i18n, auth, Firebase or DI; lint enforces it. The contract types
  (`~/projects/ui/src/<subpath>/contract.ts`) are what both platforms accept,
  so a typecheck here is the check for both. Need something the contract
  lacks? Add it to `@sudobility/components` and `@sudobility/components-rn`
  and regenerate the contract in `ui`; platform files only as a pair under
  `src/platform/`.
- **Host services come through `__Pascal__UiProvider`** (`src/host.tsx`):
  `texts` (English defaults in `src/texts.ts`, the app maps its i18n onto
  them), `icons` (names in `src/icons.tsx`, defaults from the contract),
  `href`/`navigate`, and `notify` (shaped like `getInfoService().show`).
  Domain actions are ordinary props (`onDelete`, `onSave`).
- Components read `useTexts()`, `useIcon()`/`<Icon>`, `useNavigation()` and
  `useNotify()`; never hard-code a user-facing string.
- Device differences branch on `UI_PLATFORM` or a capability from
  `@sudobility/ui/components` in the same file. A piece that cannot be
  written once is a platform pair under `src/platform/` (`Name.types.ts`,
  `Name.tsx` for web, `Name.native.tsx` for React Native): one interface,
  two internal implementations, only the component exported.
- Merging web and React Native never removes behaviour. A component, page
  or feature that exists on one platform only lives in `src/native/` or
  `src/web/` and is exported from the `./native` or `./web` subpath; the
  app's routing decides whether it is shown.
- Colours are the theme's semantic classes (`text-foreground`,
  `text-muted-foreground`, `bg-muted`, `bg-card`, `border-border`,
  `text-primary`, `text-destructive`) or component `variant`/`color` props,
  never a literal palette class.
- Source lives in `src/<area>/` folders, re-exported from `src/index.ts`.
  Tests live in `tests/<area>.test.tsx` and render through
  `tests/render.tsx`'s `renderWithHost`.
- Build is plain `tsc`; styling is Tailwind class names the host compiles
  (web apps scan `dist`, React Native apps scan `src` through the
  `react-native` export condition).
- Before a release, test against sibling working trees with
  `~/projects/ui/scripts/dev-sync.sh . ../<app>`. Never copy a dev-sync
  script into this repo.

    bun run test:unit   # vitest (never `bun test`)
    bun run verify
