/**
 * What the web and the React Native `LayeredCanvas` share: the layer list,
 * where a layer is (its transform, clip, opacity and motion), and the clock
 * that tells when a paint was shown. No React and no platform.
 */
import type {
  CanvasLayerClip,
  CanvasLayerDraw,
  CanvasLayerMotion,
  CanvasLayerSpec,
  CanvasLayerTransform,
  CanvasPresentation,
} from './contract';

/** A layer of the list, with its defaults filled in. */
export type Layer = {
  name: string;
  floating: boolean;
  width: number;
  height: number;
  draw: CanvasLayerDraw | undefined;
};

/** The layer list as given, resolved against the canvas's size. */
export function resolveLayers(
  layers: readonly (string | CanvasLayerSpec)[],
  width: number,
  height: number
): Layer[] {
  const seen = new Set<string>();
  const resolved: Layer[] = [];
  for (const entry of layers) {
    const spec = typeof entry === 'string' ? { name: entry } : entry;
    // A name twice would be two surfaces answering to one name.
    if (seen.has(spec.name)) continue;
    seen.add(spec.name);
    const floating = spec.floating === true;
    resolved.push({
      name: spec.name,
      floating,
      width: floating ? (spec.width ?? width) : width,
      height: floating ? (spec.height ?? height) : height,
      draw: spec.draw,
    });
  }
  return resolved;
}

/** What identifies the surfaces a layer list needs. */
export function layersKey(layers: readonly Layer[]): string {
  return layers
    .map(
      layer =>
        `${layer.name}:${layer.floating ? 'f' : 's'}:${layer.width}x${layer.height}`
    )
    .join('|');
}

/**
 * Consecutive layers that can share a surface, in order: a floating layer is
 * alone in its group, and so is every layer when `separate` is set (a
 * platform that composites views, not pictures).
 */
export function groupLayers(
  layers: readonly Layer[],
  separate: boolean
): Layer[][] {
  const groups: Layer[][] = [];
  let shared: Layer[] | null = null;
  for (const layer of layers) {
    if (layer.floating || separate) {
      groups.push([layer]);
      shared = null;
    } else if (shared) {
      shared.push(layer);
    } else {
      shared = [layer];
      groups.push(shared);
    }
  }
  return groups;
}

/** The value of a piecewise-linear function through `(at[i], values[i])`. */
export function interpolate(
  at: readonly number[],
  values: readonly number[],
  position: number
): number {
  const count = Math.min(at.length, values.length);
  if (count === 0) return 0;
  if (position <= at[0]!) return values[0]!;
  for (let index = 1; index < count; index += 1) {
    const end = at[index]!;
    if (position <= end) {
      const start = at[index - 1]!;
      const span = end - start;
      if (span <= 0) return values[index]!;
      const t = (position - start) / span;
      return values[index - 1]! + (values[index]! - values[index - 1]!) * t;
    }
  }
  return values[count - 1]!;
}

/** A motion and when it began, in `performance.now()` milliseconds. */
export type RunningMotion = { motion: CanvasLayerMotion; startedAt: number };

/** The offset a motion adds at a time. */
export function motionOffset(
  running: RunningMotion | null,
  now: number
): CanvasLayerTransform {
  if (!running) return { x: 0, y: 0 };
  const { motion, startedAt } = running;
  const position =
    motion.from + (motion.rate * Math.max(0, now - startedAt)) / 1000;
  return {
    x: interpolate(motion.at, motion.x, position),
    y: motion.y ? interpolate(motion.at, motion.y, position) : 0,
  };
}

/** Where a layer is. */
export type Placement = {
  x: number;
  y: number;
  clip: CanvasLayerClip | null;
  opacity: number;
  motion: RunningMotion | null;
};

export const initialPlacement = (): Placement => ({
  x: 0,
  y: 0,
  clip: null,
  opacity: 1,
  motion: null,
});

/** A layer's offset at a time: its transform plus its motion. */
export function placedAt(
  placement: Placement,
  now: number
): CanvasLayerTransform {
  const moved = motionOffset(placement.motion, now);
  return { x: placement.x + moved.x, y: placement.y + moved.y };
}

export type PresentClock = {
  /** A paint of this layer has been recorded and is on its way. */
  painted(layer: string): void;
  /** The platform has taken that paint to draw in its next frame. */
  handed(layer: string): void;
  presented(): Promise<CanvasPresentation>;
  dispose(): void;
};

/**
 * Tells when paints reached the screen. No platform here acknowledges a
 * frame, so "shown" is the first animation frame after the platform has
 * taken every paint: the frame it draws them in.
 */
export function createPresentClock(host: {
  now(): number;
  /** Calls back in the next animation frame; answers how to cancel. */
  frame(callback: () => void): () => void;
}): PresentClock {
  const pending = new Set<string>();
  let paintedAt = host.now();
  let last: CanvasPresentation = { paintedAt, presentedAt: paintedAt };
  /** Whether something was handed over that no frame has shown yet. */
  let unshown = false;
  let waiting: {
    paintedAt: number;
    resolve: (presentation: CanvasPresentation) => void;
  }[] = [];
  let cancel: (() => void) | null = null;

  // A frame is asked for after every paint, waited for or not, so that the
  // answer to a later `presented()` is that paint's own frame.
  const schedule = () => {
    if (cancel || pending.size > 0) return;
    if (!unshown && waiting.length === 0) return;
    cancel = host.frame(() => {
      cancel = null;
      unshown = false;
      const presentedAt = host.now();
      last = { paintedAt, presentedAt };
      const ready = waiting;
      waiting = [];
      for (const waiter of ready) {
        waiter.resolve({ paintedAt: waiter.paintedAt, presentedAt });
      }
    });
  };

  return {
    painted(layer) {
      pending.add(layer);
      paintedAt = host.now();
      unshown = true;
    },
    handed(layer) {
      pending.delete(layer);
      schedule();
    },
    presented() {
      if (!unshown && waiting.length === 0) return Promise.resolve(last);
      return new Promise(resolve => {
        waiting.push({ paintedAt, resolve });
        schedule();
      });
    },
    dispose() {
      cancel?.();
      cancel = null;
      const presentedAt = host.now();
      for (const waiter of waiting) {
        waiter.resolve({ paintedAt: waiter.paintedAt, presentedAt });
      }
      waiting = [];
    },
  };
}

/** What a tap may travel and still be one, in points. */
export const CLICK_SLOP = 10;
/** How long a touch is held in place before it is a long press, in ms. */
export const LONG_PRESS_MS = 500;
