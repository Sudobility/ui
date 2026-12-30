/**
 * Where the WebGPU canvas comes from on iOS, Android and macOS:
 * `react-native-webgpu` (Dawn on Metal and Vulkan). `backend.windows.tsx` is
 * the Windows one; Metro picks between them by platform extension.
 *
 * A back end is the canvas, the hooks that give its ref and the GPU device,
 * and the display's frame clock.
 */
import * as webgpu from 'react-native-webgpu';

export {
  Canvas as GPUCanvas,
  useCanvasRef,
  useDevice,
} from 'react-native-webgpu';

type Frames = {
  requestAnimationFrame?: (callback: (time: number) => void) => number;
  cancelAnimationFrame?: (handle: number) => void;
};

// react-native-webgpu's own frame clock follows the display, where React
// Native's global one is a timer. Versions before it was added fall back to
// the global.
const frames: Frames = webgpu;

export const requestFrame = (callback: (time: number) => void): number =>
  (frames.requestAnimationFrame ?? globalThis.requestAnimationFrame)(callback);

export const cancelFrame = (handle: number): void =>
  (frames.requestAnimationFrame && frames.cancelAnimationFrame
    ? frames.cancelAnimationFrame
    : globalThis.cancelAnimationFrame)(handle);
