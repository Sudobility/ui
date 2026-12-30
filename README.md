# @sudobility/ui

One UI import for web and React Native.

```ts
import { Button, Card } from '@sudobility/ui/components';
import { AppTopBar } from '@sudobility/ui/building_blocks';
import { Canvas } from '@sudobility/ui/canvas';
import { Scene3D } from '@sudobility/ui/threed';
```

Each subpath resolves per platform through `package.json` `exports`: web
bundlers (Vite, Vitest, Node) take the compiled `default` entry, Metro takes
the `react-native` source entry, and TypeScript always reads the subpath's
**contract**, the set of exports and props every platform provides. Code
written against `@sudobility/ui/*` therefore compiles only against what runs
everywhere.

| Import | Web | React Native |
| --- | --- | --- |
| `@sudobility/ui/components` | `@sudobility/components` | `@sudobility/components-rn` |
| `@sudobility/ui/components/subscription`, `/entity`, `/ratelimit`, `/web3` (wallet screens, wallet detection) | `@sudobility/components/<domain>` | `@sudobility/components-rn/<domain>` |
| `@sudobility/ui/building_blocks` | `@sudobility/building_blocks` | `@sudobility/building_blocks_rn` |
| `@sudobility/ui/canvas` | HTML canvas | Skia (iOS, Android, macOS), `@sudobility/windows_canvas_rn` (Windows) |
| `@sudobility/ui/threed` | `three` (`WebGLRenderer`) | `three` (`WebGPURenderer`) on `react-native-webgpu` (iOS, Android, macOS), `@sudobility/threejs_windows` (Windows, unproven) |

`@sudobility/ui` holds no components of its own: it re-exports the packages
above, and its tests fail when one of them drifts from the contract.

## Install

Install `@sudobility/ui` and the implementations your platform uses; all of
them are optional peers.

```sh
# web
bun add @sudobility/ui @sudobility/components @sudobility/building_blocks
# React Native
bun add @sudobility/ui @sudobility/components-rn @sudobility/building_blocks_rn
```

React Native apps add the source to Tailwind's `content`:

```js
content: ['./src/**/*.{ts,tsx}', './node_modules/@sudobility/ui/src/**/*.{ts,tsx}'],
```

## Rules for code written against `ui`

- Only exports of `@sudobility/ui/*`: no `div`, `span`, `View`, `Pressable`
  or `StyleSheet`.
- Style with `className` and the semantic theme classes.
- All text inside `Text`; flex direction always stated; no CSS grid or
  hover-only behaviour.
- Handlers use the web names (`onClick`, `onChange`) and receive web-style
  events on both platforms.
- Real platform differences go in platform files (`X.tsx` / `X.native.tsx`).
