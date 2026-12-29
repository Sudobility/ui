# @sudobility/__dir__

__Product__'s UI components for web and React Native, built on
[`@sudobility/ui`](https://github.com/Sudobility/ui).

## Exports

<!-- One line per area: components, then helpers and types. -->

## Wiring

Mount the provider once near the root, then render components with props.

### Web

```tsx
import { __Pascal__UiProvider } from '@sudobility/__dir__';

<__Pascal__UiProvider
  texts={texts}          // built from the app's i18n
  icons={icons}          // optional: the app's heroicons
  href={path => `/${lang}${path}`}
  navigate={navigate}    // React Router
  notify={(...a) => getInfoService().show(...a)}
>
  <App />
</__Pascal__UiProvider>
```

Tailwind `content`: `./node_modules/@sudobility/__dir__/dist/**/*.js`.

### React Native

The same provider, with `navigate` wired to React Navigation. Metro reads
`src` through the `react-native` export condition; Tailwind `content`:
`./node_modules/@sudobility/__dir__/src/**/*.{ts,tsx}`.

## Development

    bun install
    bun run verify
    ~/projects/ui/scripts/dev-sync.sh . ../<app>   # try it in an app before a release
