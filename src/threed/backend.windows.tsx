/**
 * Where the WebGPU canvas comes from on Windows: `@sudobility/threejs_windows`,
 * which runs react-native-webgpu's JavaScript on Dawn with Direct3D 12 and
 * re-exports it, so this is `backend.tsx` from another package.
 *
 * UNPROVEN: that package's native code has never been compiled or run. This
 * file type-checks against its JavaScript surface and nothing more.
 */
import * as webgpu from '@sudobility/threejs_windows';

export {
  Canvas as GPUCanvas,
  useCanvasRef,
  useDevice,
} from '@sudobility/threejs_windows';

type Frames = {
  requestAnimationFrame?: (callback: (time: number) => void) => number;
  cancelAnimationFrame?: (handle: number) => void;
};

// Paced by the compositor on Windows (see that package's README).
const frames: Frames = webgpu;

export const requestFrame = (callback: (time: number) => void): number =>
  (frames.requestAnimationFrame ?? globalThis.requestAnimationFrame)(callback);

export const cancelFrame = (handle: number): void =>
  (frames.requestAnimationFrame && frames.cancelAnimationFrame
    ? frames.cancelAnimationFrame
    : globalThis.cancelAnimationFrame)(handle);
