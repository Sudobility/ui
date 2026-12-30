// The React Native implementation of ./contract.ts: `onDraw` records canvas
// calls, and the picture is drawn by Skia on iOS, Android and macOS and by
// `@sudobility/windows_canvas_rn` on Windows (./native imports ./backend,
// which Metro resolves by platform extension, as an exports target is not).
export * from './native';
