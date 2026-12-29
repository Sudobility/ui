# Product `_ui` library conventions

Every product's presentational UI lives in one `@sudobility/<product>_ui`
library that runs on web and React Native from one source (plan
`sudobility/plans/ui.md`). All of them follow the same patterns, so an app
wires any of them the same way and a change in one reads like a change in
another.

- Template: `templates/product-ui/`. New library:
  `node scripts/new-product-ui.mjs ../<product>_ui --product "<Product>"`
  (`--owner johnqh` for a personal repo). Re-sync the shared files of an
  existing one: `--files-only`.
- Check: `node scripts/check-product-ui.mjs ../<product>_ui` must print `✓`.
  It compares the shared files with the template and checks the rules below
  that can be checked mechanically.

## The library

| Concern | Convention |
| --- | --- |
| Imports | UI only from `@sudobility/ui` subpaths. No `react-dom`, `react-native`, platform packages, DOM elements, browser globals, routers, i18n, auth, Firebase, DI, heroicons. `eslint.config.js` (identical everywhere) enforces it. |
| Host services | One provider, `src/host.tsx`: `<Pascal>UiProvider` with optional `texts`, `icons`, `href`, `navigate`, `notify`. Hooks: `useTexts()`, `useIcon(name)` / `<Icon name>`, `useNavigation()` (`href`, `go`, `canNavigate`), `useNotify()`. Copied from the template; only the names change. |
| Texts | Every user-facing string comes from `useTexts()`. `src/texts.ts` holds `<Pascal>Texts` (grouped by area) and `DEFAULT_<CONST>_TEXTS` in English; values with variables use `{name}` placeholders filled by `fill()`; a list of strings is a `string[]` value; a count-dependent text is a `<key>One` / `<key>Other` pair chosen with `plural(count, one, other)` (the host maps each from its i18n with count 1 and a plural count). No i18n import or peer. |
| Icons | Components ask by name (`src/icons.tsx`: `<Pascal>IconName`, `DEFAULT_<CONST>_ICONS` from the contract, `glyph()` where the contract has none). A host passes its own set once. Not-an-icon content (a map, a media preview, a favourite button) is a slot prop (`renderPreview`, `accessory`). |
| Navigation | A press that only goes to an app page is a link: the component takes the path (`backPath`) or a path function for items (`projectPath(id)`), and uses `useNavigation()`'s `href(path)` for the link and `go(path, e)` for the press. A pressable area that contains its own buttons (a card with a delete button) uses `go(path, e)` without `href`, since a nested button inside a web link would still follow it. A callback prop is for a press that does something else (`onDelete`, `onSelect` that changes state). No router import, no `onNavigate` props. |
| Toasts | `useNotify()`; shape of `getInfoService().show` (`title, message, InfoType, durationMs?`). |
| Domain actions | Ordinary props: `onDelete(id)`, `onSave(values)`, async where the host awaits a request. Data comes in as props; the library fetches nothing. |
| Types | Props types exported as `<Component>Props`. Use the product's `_types` where they exist; structural types where a component serves more than one product. |
| Platform differences | A branch on `UI_PLATFORM` or a capability (`canShare()`, `canCopyText()`) in the same file. No `.web.tsx` / `.native.tsx`. |
| Colours | Theme semantic classes or component `variant` / `color` props. Never a literal palette class. |
| Layout | `src/<area>/<Component>.tsx`, `src/index.ts` re-exports `./host`, `./texts`, `./icons` and every area. Helpers in `src/format.ts` (or `src/<area>/` when area-specific). |
| Tests | `tests/setup.ts` (template), `tests/render.tsx` (`renderWithHost`), `tests/<area>.test.tsx`. Vitest + Testing Library; `bun run test:unit`. |
| package.json | Scripts, exports, files, license, author, publishConfig as the template. Peers: `react ^18.0.0 \|\| ^19.0.0`, `@sudobility/ui >=0.0.6`, `@sudobility/types ^1.11.3`, plus the product's `_types` / `_lib` (`>=` for 0.0.x, `^` from 0.1.0), each also a devDependency. No runtime `dependencies`. |
| Repo | Same `.github/workflows/ci-cd.yml`, `.npmrc`, prettier, tsconfig, vitest config. `scripts/` holds only `fix-esm-imports.mjs`; dev-sync with `~/projects/ui/scripts/dev-sync.sh`. `CLAUDE.md` and `README.md` follow the template's outline. |

## The app

| Concern | Convention |
| --- | --- |
| Host file | One file, `src/config/<product>Ui.tsx`, exporting only `<Pascal>UiHost` (a component wrapping `<Pascal>UiProvider`; a sole component export keeps `react-refresh/only-export-components` quiet). The texts mapping is an unexported `use<Pascal>UiTexts()` in the same file. It maps the app's i18n onto the library's texts, passes the app's icons, `href` (language prefix on web), `navigate` (React Router / React Navigation) and `notify` (`getInfoService().show`). Mounted once, inside the router and i18n providers. |
| Containers | Pages / screens fetch data, read the router and render library components with props. |
| Tailwind | Web: `./node_modules/@sudobility/<product>_ui/dist/**/*.js`. RN: `./node_modules/@sudobility/<product>_ui/src/**/*.{ts,tsx}`. |
| Dependency | `"@sudobility/<product>_ui": ">=0.0.1"` (0.0.x) in `dependencies`. |
