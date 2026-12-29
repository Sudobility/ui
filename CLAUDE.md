# ui

> **Git policy — never auto-commit or auto-push.** Leave work in the working tree.
> Run `git commit`, `git push`, `gh pr create`, or `scripts/push_all.sh` **only when the
> user explicitly asks in that turn**. Approval for an earlier change does not carry
> forward. Stay on `main`; do not create feature branches.

`@sudobility/ui`: one UI import for web and React Native. Each subpath is a
**contract** (types TypeScript reads) plus **entries** that re-export the
existing implementation per platform. The plan is
`~/projects/sudobility/plans/ui.md`; read it before changing the structure.

| Import | Web (`default`, compiled) | React Native (`react-native`, source) |
| --- | --- | --- |
| `@sudobility/ui` | `UI_PLATFORM = 'web'` | `UI_PLATFORM = Platform.OS` |
| `/components` | `@sudobility/components` | `@sudobility/components-rn` |
| `/building_blocks`, `/building_blocks/firebase` | `@sudobility/building_blocks` | `@sudobility/building_blocks_rn` |
| `/canvas` | HTML canvas | Skia; `@sudobility/windows_canvas_rn` on Windows |
| `/threed` | `three` + `@react-three/fiber` | `react-native-webgpu`; `@sudobility/threejs_windows` on Windows |

## Commands

- `bun run verify` — format, typecheck (includes the parity checks), lint,
  tests, build.
- `bun run test:unit` — vitest (node).
- `bun run contract` — regenerate every generated contract and its two
  entries (`scripts/gen-contract.mjs`, verified by tsc; one target with
  `node scripts/gen-contract.mjs <target>`):
  `components` → `src/components/{contract,index.web,index.native}.ts`;
  `building_blocks` → `src/building_blocks/{contract,index.web,index.native}.ts`;
  `building_blocks/firebase` → `src/building_blocks/firebase.{contract,web,native}.ts`.
  What both packages export but cannot enter yet goes to
  `docs/{components,building-blocks,building-blocks-firebase}-pending.md`
  with tsc's reason. Never hand-edit the generated files. Building blocks
  take components, hooks/functions/contexts/values (the RN value must fit
  the web declaration) and types (the web type must be assignable to RN's);
  props a block inherits from a `@sudobility/*` package count as its own, and
  an RN stand-in typed `Record<string, any>` takes the web props.
- `bun run audit` — regenerate `docs/components-audit.md` and
  `docs/building-blocks-audit.md` (props diff, handler renames, one-side-only lists).
- `bun run typecheck:local` — parity against the sibling working trees
  (`tsconfig.local.json`; build `mail_box_components_rn`, `building_blocks`
  and `building_blocks_rn` first). `typecheck`
  uses the published packages, as CI does.
- `scripts/dev-sync.sh <pkg-dir>[,...] <project-dir>...` — install unpublished
  sibling packages into a project as the registry would (`bun pm pack`), e.g.
  `scripts/dev-sync.sh ../mail_box_components,../mail_box_components_rn .`
  before `typecheck`. A `bun install` in the target undoes it.

## Rules

- **Never implementation source here** (plan decision 6). Entries only
  re-export; a missing or mismatched component is fixed in its own package.
  The exception is the thin adapters of `/canvas` and `/threed`, which have no
  existing package to live in on every platform.
- **Each subpath is three files**: `contract.ts`, `index.web.ts`,
  `index.native.ts`. Windows and macOS differences go in platform files
  imported *relatively* from the native entry (`./backend` →
  `backend.windows.tsx`), since Metro applies platform extensions to relative
  imports, not to `exports` targets.
- **A name enters the contract only when both packages agree on it.** Add it
  to `contract.ts` and to both entries in the same change; the checks in
  `tests/parity/parity.ts` (run by `tsc`) fail on a missing, extra or
  mismatched export.
- **`types` is always the first condition** and points at the contract, so
  shared code compiles only against what every platform has.
- **Every underlying package is an optional peer.** A web app importing
  `/components` must not install React Native, Skia or three.js. Apps list
  packages with native code as direct dependencies themselves (autolinking).
- Only web entries and contracts are compiled (`tsconfig.build.json`); React
  Native reads `src/`, which is published.

## Gotchas

- **Release order:** `ui` is released after the packages it re-exports. Its
  contract is generated from their working trees, so `bun run typecheck`
  (published) fails until they are published with the same changes.
- Published to GitHub Packages (`.npmrc`).
- RN apps add `./node_modules/@sudobility/ui/src/**/*.{ts,tsx}` to Tailwind
  `content`.
