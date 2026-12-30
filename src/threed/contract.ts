/**
 * `@sudobility/ui/threed`: a `Scene3D` surface that draws a three.js scene on
 * every platform (plan decision 8): three's `WebGLRenderer` on web, its
 * `WebGPURenderer` on `react-native-webgpu` on iOS, Android and macOS, and on
 * `@sudobility/threejs_windows` on Windows.
 *
 * The caller builds the scene and the camera with three.js (`three` is the
 * same package on every platform) and hands them over; the surface owns the
 * renderer, the frame loop, the size and the pixel ratio. Nothing here is a
 * renderer of its own, so whatever three.js draws, this draws.
 */
import type { ForwardRefExoticComponent, RefAttributes } from 'react';
import type { Camera, Scene, ToneMapping } from 'three';

/** A position on the surface, in its own coordinates: (0, 0) is its top left. */
export type Scene3DPointerEvent = { x: number; y: number };

/** The surface's size in layout units (CSS pixels, points). */
export type Scene3DSize = { width: number; height: number };

export type Scene3DFrame = {
  /** The frame's time in milliseconds, on the clock of `performance.now()`. */
  time: number;
  /** Seconds since the frame drawn before this one; 0 for the first. */
  delta: number;
  size: Scene3DSize;
};

/**
 * What the WebGL and the WebGPU renderer have in common and a caller may
 * set. The renderer itself stays the surface's.
 */
export interface Scene3DRenderer {
  toneMapping: ToneMapping;
  toneMappingExposure: number;
  outputColorSpace: string;
}

export type Scene3DProps = {
  scene: Scene;
  /**
   * The camera to draw through. A `PerspectiveCamera` has its `aspect` kept
   * to the surface's; any other camera is the caller's to fit, in `onResize`.
   */
  camera: Camera;
  /**
   * `'demand'` (the default) draws a frame only when one was asked for: by
   * `ref.invalidate()`, by a new `scene` or `camera`, or by a change of size.
   * An idle scene costs nothing. `'always'` draws every frame of the display.
   */
  frameloop?: 'demand' | 'always';
  /**
   * Called before each frame is drawn, to move things. Under `'demand'` it
   * runs only for the frames asked for.
   */
  onFrame?: (frame: Scene3DFrame) => void;
  /** Called when the surface has a size, and when it changes. */
  onResize?: (size: Scene3DSize) => void;
  /** Called once, when the renderer exists, to set what `Scene3DRenderer` lists. */
  onReady?: (renderer: Scene3DRenderer) => void;
  /** A fixed size. Left out, the surface fills its parent. */
  width?: number;
  height?: number;
  onClick?: (event: Scene3DPointerEvent) => void;
  onPointerDown?: (event: Scene3DPointerEvent) => void;
  onPointerMove?: (event: Scene3DPointerEvent) => void;
  onPointerUp?: (event: Scene3DPointerEvent) => void;
  className?: string;
  'aria-label'?: string;
  testID?: string;
};

export type Scene3DHandle = {
  /**
   * Asks for a frame: after changing something inside the scene (a colour, a
   * position), which the surface cannot see. Any number of calls before the
   * next frame of the display draw once.
   */
  invalidate(): void;
};

export declare const Scene3D: ForwardRefExoticComponent<
  Scene3DProps & RefAttributes<Scene3DHandle>
>;
