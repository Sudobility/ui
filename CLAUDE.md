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
| `/components/subscription`, `/entity`, `/ratelimit`, `/web3` | `@sudobility/components/<domain>` | `@sudobility/components-rn/<domain>` |
| `/building_blocks`, `/building_blocks/firebase` | `@sudobility/building_blocks` | `@sudobility/building_blocks_rn` |
| `/canvas` | HTML canvas | Skia; `@sudobility/windows_canvas_rn` on Windows |
| `/threed` | `three` (`WebGLRenderer`) | `three` (`WebGPURenderer`) on `react-native-webgpu`; on `@sudobility/threejs_windows` on Windows |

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
  `components/<domain>` (the list in the script: `subscription`, `entity`,
  `ratelimit`, `web3`) → `src/components/<domain>/…`, every value and type
  both packages export. A new domain is added to that list, to
  `tsconfig.local.json` (`paths`), `package.json` (`exports`, the pending
  doc in the `contract` script), `tests/parity/parity.ts` and
  `tests/exports.test.ts`.
  Hooks and functions of `components` (`useKeyboardShortcut`, `saveFile`,
  `pickFile`, `bytesToUri`, …) and its types are a fixed list in the
  script's `TARGETS.components` (`values`, `types`): a new one in both
  packages is added there by hand, then regenerated.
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

## `/canvas`

`Canvas` (`width`, `height`, `onDraw(ctx, size)`, `onClick` and pointer
events in canvas coordinates, `ref.redraw()`, `ref.snapshot()`),
`LayeredCanvas`, `CanvasScroller`, `Path2D`, `useCanvasImage`,
`useCanvasFont`, `measureCanvasText`. The context type is written out in
`contract.ts` (an RN app has no DOM types); it leaves out pixel read-back and
`ImageData`, and its `canvas` is only a size.

- Web (`web.tsx`): the browser's canvas, sized for the screen's density.
- Native (`native.tsx`): `onDraw` draws into the recorder of
  `@sudobility/windows_canvas_rn/core` (the canvas 2D API in JavaScript), and
  `./backend` shows the picture: `backend.tsx` replays it on Skia
  (`replay.ts`, `fonts.ts`), `backend.windows.tsx` hands it to Direct2D. So an
  RN app using `/canvas` installs `@sudobility/windows_canvas_rn` on every
  platform (JavaScript only off Windows) and Skia off Windows.
- `replay.ts`, `fonts.ts` and `skia-layers.ts` take Skia as an argument and
  import only its types. `tests/canvas.test.ts` replays against a stand-in;
  `tests/canvas.render.test.ts` replays on Skia's WebAssembly build and reads
  pixels. That build has no system fonts, so text placement is only covered
  by the stand-in.
- Redraw is by `onDraw` identity: wrap it in `useCallback`.
- **Text on Skia** (`fonts.ts`): plain text goes through `drawText` with one
  typeface. Text that needs more (a character the font lacks, emoji, variation
  selectors, keycaps, combining marks) is laid out as a Skia paragraph, which
  shapes it and falls back to other system fonts per character.
- **`useCanvasFont(family, source)`** loads a font file: `FontFace` on web, a
  registered Skia typeface on iOS/Android/macOS (it wins over a system family
  of the same name, and has no per-character fallback). Always `false` on
  Windows, which draws with installed fonts only.
- **`ref.snapshot()`** gives a PNG data URL at screen density: `toDataURL` on
  web, an offscreen Skia surface on native. `null` on Windows (no pixel
  read-back) and for a web canvas tainted by a cross-origin image.

### Layers and scrolling

`LayeredCanvas` (`web-layers.tsx`, `native-layers.tsx`; shared logic in
`layers.ts`, `scene.ts`) is a stack of named layers, `layers` bottom first.
A layer is a name, or `{ name, draw?, floating?, width?, height? }`: `draw`
paints it declaratively (at mount and when the function or size changes, as
`onDraw`); `floating` gives it a surface of its own, optionally smaller than
the canvas. The handle: `paint(layer, draw)`, `clear(layer)`,
`setLayerTransform(layer, {x, y})`, `setLayerClip(layer, rect | null)`,
`setLayerOpacity(layer, n)`, `animateLayer(layer, motion | null)`,
`presented()`, `snapshot()`. `onInvalidate(info)` says when every layer
without a `draw` must be painted (mount, resize, density change).
`CanvasScroller` (`web-scroller.tsx`, `native-scroller.tsx`) scrolls an empty
spacer of the content's size under children pinned to the viewport.

What a drawing with these needs, and how each platform gives it:

| Need | Web | Skia (iOS, Android, macOS) | Windows |
| --- | --- | --- | --- |
| A layer kept while another is painted | One `<canvas>` per layer; painting touches that element only | Each layer's recorded picture is replayed once into an `SkPicture` and kept (`skia-layers.ts`); shared layers are one view showing a picture of `drawPicture` calls, a floating layer is its own `SkiaPictureView` | One `CanvasPicture` view per layer; a view whose picture object is unchanged is not drawn again |
| `paint` outside React | Draws into the layer's context before returning; no state | Records, replays that layer and hands Skia the picture (`SkiaViewApi.setJsiProperty` + `requestRedraw`) before returning; no state | Records before returning; the picture is a prop of the native view, so that layer's leaf component (and nothing above it) renders in the same tick |
| `presented()` | The animation frame after the paint | The animation frame after Skia was handed the picture | The animation frame after the layer's view committed |
| The base not replayed per overlay paint | Not touched | Drawn natively from its `SkPicture`; no JavaScript per command | Its view is not redrawn |
| Moving a layer (`setLayerTransform`, clip, opacity) | CSS on the element | Shared layer: the view's picture is composed again (a few calls, no replay). Floating: `setNativeProps` on the views around it | `setNativeProps` on the views around it |
| `animateLayer` (floating only) | One `requestAnimationFrame` loop writing the transform | `Animated` on the native driver: no JavaScript per frame; starting one renders that layer's own component | `Animated` driven from JavaScript (the compositor refuses the native interpolation) |
| Scrolling | Scroll box, sticky zero-size anchor for the pinned children | `ScrollView`s (a nested horizontal one when `horizontal`) over the pinned children | The same, presses from `Pressable` |

Rules and limits:

- **A layer is its own surface everywhere.** A `clearRect` (or a composite
  other than source-over) in one layer never reaches the layer under it. On
  Skia a shared layer that clears is drawn through `saveLayer` to keep that
  true; a layer that does not clear costs nothing extra. To hide part of a
  lower layer, clip it (`setLayerClip`).
- **Units.** The context starts scaled so one unit is a CSS pixel / point.
  `setTransform` and `resetTransform` are absolute: on web they drop the
  density scale, on React Native there is none (a picture is recorded in
  points). `info.pixelRatio` (the density on web, 1 on RN) is what to
  multiply an absolute transform by; `ctx.canvas` is the size times it.
- **`paint` returns after `draw` ran**, so the draw function can hand a
  result back through a closure (a renderer's hit-test geometry).
- **Timing is the next frame, not an acknowledgement**: no platform here
  reports that a frame reached the glass. On Windows it includes the React
  commit of the layer's view.
- **Resize**: web canvases are cleared (their backing store is resized);
  native layers keep their old picture until painted again.
- **`snapshot()`** composites every layer with its offset, clip, opacity and
  motion. `null` on Windows and for a tainted web layer.
- **`animateLayer`'s motion** is piecewise linear over knots (`at`, `x`,
  `y`), from `from` at `rate` per second; it adds to the layer's transform.
  On RN one animation runs 30 s; describe the motion again before then.
- **Scroller**: `onScroll` is called in the scroll event, and synchronously
  from a non-animated `scrollTo` (a platform may send no event for it), never
  twice for one offset. The pinned children take no pointer: `onClick`,
  `onLongPress` (web: the context menu; touch: held 500 ms, reported on
  release) and `onPointerDown/Move/Up` come from the scroller, in viewport
  and content coordinates. On touch platforms nothing claims the responder,
  so a drag scrolls.
- **A new Skia view is sent its picture again for two frames**: a picture
  that arrives before the view's surface is ready is dropped silently.
- **Tests**: `tests/canvas.layers.test.ts` (shared logic, and the contract's
  context against what `music_drawing` draws with), `canvas.web.test.tsx`,
  `canvas.native.test.tsx` (the Skia back end on CanvasKit, pixels read from
  what the views were handed), `canvas.windows.test.tsx`. They mount the
  components with `tests/canvas.host.ts`, a small renderer on
  `react-reconciler` (present through Skia and three's dependencies, typed in
  `tests/canvas.reconciler.d.ts`), with stand-ins for the DOM and React
  Native (`tests/canvas.rn.ts`).
- **Unproven**: none of the layered code has run on a device, a GPU or
  Windows. In particular the direct `SkiaViewApi` calls, `setNativeProps` on
  Fabric views on each platform, and the cost of record-then-replay on Skia
  against drawing straight into a Skia canvas.

## `/threed`

`Scene3D` draws a three.js scene the caller built: `scene`, `camera`,
`frameloop` (`'demand'` by default: a frame only for `ref.invalidate()`, a
new `scene`/`camera` or a new size; `'always'` for every frame), `onFrame`
(before each frame drawn), `onResize`, `onReady(renderer)` (tone mapping,
exposure, output colour space), `width`/`height` (left out, it fills its
parent), `onClick` and pointer events in surface coordinates, `className`,
`aria-label`, `testID`. The surface owns the renderer, the loop, the size
and the pixel ratio, and keeps a `PerspectiveCamera`'s aspect.

- Web (`web.tsx`): three's `WebGLRenderer` on a `<canvas>`, pixel ratio
  capped at 2. Plain three, not `@react-three/fiber`: a built scene leaves a
  reconciler nothing to do. (`@react-three/fiber` is still listed as an
  optional peer; nothing here imports it.) Without WebGL (jsdom) the surface
  renders empty.
- Native (`native.tsx`): three's `WebGPURenderer` (`three/webgpu`) on the
  WebGPU canvas from `./backend`: `backend.tsx` is `react-native-webgpu`,
  `backend.windows.tsx` is `@sudobility/threejs_windows`. Rendering is on the
  JavaScript thread. **The Windows back end is unproven**: that package's
  native code has never been compiled; the file only type-checks.
- `loop.ts` is the frame loop both share (`tests/threed.test.ts`). Drawing
  needs a GPU and has no test here.
- Changing something *inside* the scene (a material's colour, a position)
  is invisible to the surface: call `ref.invalidate()`.
- An RN app must resolve `three` and `three/webgpu` to one build
  (`three/build/three.webgpu.js`, a Metro `resolveRequest` as in
  `music_app_rn/metro.config.js`), or geometry built with `three` and the
  renderer from `three/webgpu` can be two copies of the classes.
- The peer is `react-native-webgpu` 0.30.0 (what `threejs_windows` pins).
  `backend.tsx` also runs on 0.19, which has no frame clock of its own: it
  falls back to the global `requestAnimationFrame`.

## Gotchas

- **Release order:** `ui` is released after the packages it re-exports. Its
  contract is generated from their working trees, so `bun run typecheck`
  (published) fails until they are published with the same changes.
- Published to GitHub Packages (`.npmrc`).
- RN apps add `./node_modules/@sudobility/ui/src/**/*.{ts,tsx}` to Tailwind
  `content`.
