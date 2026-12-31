/**
 * `LayeredCanvas` on the web: one `<canvas>` element per layer, stacked.
 *
 * A layer is kept because its element is not touched: painting one layer
 * draws into that element alone, and the browser composites the stack. A
 * layer is moved by a CSS transform on its element, which draws nothing.
 */
import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';

import type {
  CanvasContext2D,
  CanvasDrawInfo,
  CanvasLayerDraw,
  CanvasPointerEvent,
  LayeredCanvasHandle,
  LayeredCanvasProps,
} from './contract';
import {
  createPresentClock,
  initialPlacement,
  layersKey,
  placedAt,
  resolveLayers,
} from './layers';
import type { Layer, Placement, PresentClock } from './layers';

const density = () =>
  typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1;

const pixels = (size: number, dpr: number) =>
  Math.max(1, Math.round(size * dpr));

type Surface = {
  layer: Layer;
  /** The box the layer is shown in: the canvas's, or the layer's clip. */
  box: HTMLDivElement | null;
  canvas: HTMLCanvasElement | null;
  placement: Placement;
};

export const LayeredCanvas = forwardRef<
  LayeredCanvasHandle,
  LayeredCanvasProps
>(function LayeredCanvas(
  {
    width,
    height,
    layers,
    onInvalidate,
    onClick,
    onPointerDown,
    onPointerMove,
    onPointerUp,
    className,
    'aria-label': ariaLabel,
    testID,
  },
  ref
) {
  const [dpr, setDpr] = useState(density);
  const resolved = resolveLayers(layers, width, height);
  const key = layersKey(resolved);
  // The surfaces follow the names and sizes, not the array's identity.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const list = useMemo(() => resolved, [key]);

  const surfaces = useRef(new Map<string, Surface>());
  const surfaceOf = (layer: Layer): Surface => {
    let surface = surfaces.current.get(layer.name);
    if (!surface) {
      surface = {
        layer,
        box: null,
        canvas: null,
        placement: initialPlacement(),
      };
      surfaces.current.set(layer.name, surface);
    }
    surface.layer = layer;
    return surface;
  };

  const clock = useRef<PresentClock | null>(null);
  clock.current ??= createPresentClock({
    now: () => performance.now(),
    frame: callback => {
      const id = requestAnimationFrame(callback);
      return () => globalThis.cancelAnimationFrame(id);
    },
  });

  const live = useRef({ width, height, dpr, list });
  live.current = { width, height, dpr, list };

  /** Writes where a layer is to its elements. */
  const place = (surface: Surface, now: number) => {
    const { box, canvas, placement } = surface;
    if (!box || !canvas) return;
    const { x, y } = placedAt(placement, now);
    const clip = placement.clip;
    const size = live.current;
    box.style.left = `${clip ? clip.x : 0}px`;
    box.style.top = `${clip ? clip.y : 0}px`;
    box.style.width = `${clip ? clip.width : size.width}px`;
    box.style.height = `${clip ? clip.height : size.height}px`;
    canvas.style.transform = `translate(${x - (clip ? clip.x : 0)}px, ${
      y - (clip ? clip.y : 0)
    }px)`;
    canvas.style.opacity = `${placement.opacity}`;
  };

  // One loop for every moving layer, running only while one moves.
  const loop = useRef<number | null>(null);
  const step = () => {
    loop.current = null;
    const now = performance.now();
    let moving = false;
    for (const surface of surfaces.current.values()) {
      const motion = surface.placement.motion;
      if (!motion) continue;
      place(surface, now);
      if (motion.motion.rate !== 0) moving = true;
    }
    if (moving) loop.current = requestAnimationFrame(step);
  };
  const stepRef = useRef(step);
  stepRef.current = step;

  const paint = (name: string, draw: CanvasLayerDraw | null) => {
    const surface = surfaces.current.get(name);
    const canvas = surface?.canvas;
    const ctx = canvas?.getContext('2d');
    if (!surface || !canvas || !ctx) return;
    const { dpr: scale } = live.current;
    const { width: w, height: h } = surface.layer;
    ctx.save();
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.clearRect(0, 0, w, h);
    try {
      // As in `Canvas`: checked member by member, but for the two calls
      // that take an image.
      const checked: Omit<CanvasContext2D, 'createPattern' | 'drawImage'> = ctx;
      draw?.(checked as CanvasContext2D, {
        width: w,
        height: h,
        pixelRatio: scale,
      });
    } finally {
      ctx.restore();
    }
    // The browser shows a canvas's pixels in its next frame without being
    // asked.
    clock.current?.painted(name);
    clock.current?.handed(name);
  };
  const paintRef = useRef(paint);
  paintRef.current = paint;

  const invalidated = useRef(onInvalidate);
  invalidated.current = onInvalidate;

  // What each declarative layer was last drawn with.
  const drawn = useRef(new Map<string, unknown>());

  // Sizes the backing stores (which clears them); every layer is asked for
  // below, once the handle is attached.
  useLayoutEffect(() => {
    const names = new Set(list.map(layer => layer.name));
    for (const name of [...surfaces.current.keys()]) {
      if (!names.has(name)) surfaces.current.delete(name);
    }
    const now = performance.now();
    for (const layer of list) {
      const surface = surfaces.current.get(layer.name);
      const canvas = surface?.canvas;
      if (!surface || !canvas) continue;
      // Writing a canvas's size clears it, also when the size is the same:
      // write it only when it changes, and have a layer with a `draw`
      // painted again when it was. (Effects run twice under StrictMode; a
      // second, unneeded write here left every declarative layer blank,
      // since its `draw` had not changed.)
      const w = pixels(layer.width, dpr);
      const h = pixels(layer.height, dpr);
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
        drawn.current.delete(layer.name);
      }
      place(surface, now);
    }
    // `place` reads refs only.
  }, [list, width, height, dpr]);

  // The declarative layers: drawn when their function or the surfaces change.
  const generation = `${key}@${width}x${height}@${dpr}`;
  useLayoutEffect(() => {
    for (const layer of resolveLayers(layers, width, height)) {
      if (!layer.draw) continue;
      const signature = drawn.current.get(layer.name) as
        { draw: CanvasLayerDraw; generation: string } | undefined;
      if (
        signature?.draw === layer.draw &&
        signature.generation === generation
      ) {
        continue;
      }
      drawn.current.set(layer.name, { draw: layer.draw, generation });
      paintRef.current(layer.name, layer.draw);
    }
  });

  // A window moved to a screen of another density.
  useEffect(() => {
    const update = () => setDpr(density());
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);

  useEffect(
    () => () => {
      if (loop.current !== null) globalThis.cancelAnimationFrame(loop.current);
      loop.current = null;
      clock.current?.dispose();
    },
    []
  );

  useImperativeHandle(ref, () => {
    const update = (name: string, change: (placement: Placement) => void) => {
      const surface = surfaces.current.get(name);
      if (!surface) return;
      change(surface.placement);
      place(surface, performance.now());
    };
    return {
      paint: (name, draw) => paintRef.current(name, draw),
      clear: name => paintRef.current(name, null),
      setLayerTransform: (name, { x, y }) =>
        update(name, placement => {
          placement.x = x;
          placement.y = y;
        }),
      setLayerClip: (name, clip) =>
        update(name, placement => {
          placement.clip = clip;
        }),
      setLayerOpacity: (name, opacity) =>
        update(name, placement => {
          placement.opacity = opacity;
        }),
      animateLayer: (name, motion) => {
        if (!surfaces.current.get(name)?.layer.floating) return;
        update(name, placement => {
          placement.motion = motion
            ? { motion, startedAt: performance.now() }
            : null;
        });
        if (motion && motion.rate !== 0 && loop.current === null) {
          loop.current = requestAnimationFrame(() => stepRef.current());
        }
      },
      presented: () => clock.current!.presented(),
      snapshot: async () => {
        const { width: w, height: h, dpr: scale } = live.current;
        const target = document.createElement('canvas');
        target.width = pixels(w, scale);
        target.height = pixels(h, scale);
        const ctx = target.getContext('2d');
        if (!ctx) return null;
        const now = performance.now();
        try {
          for (const layer of live.current.list) {
            const surface = surfaces.current.get(layer.name);
            if (!surface) continue;
            const { canvas, placement } = surface;
            if (!canvas || placement.opacity <= 0) continue;
            const { x, y } = placedAt(placement, now);
            ctx.save();
            if (placement.clip) {
              const { clip } = placement;
              ctx.beginPath();
              ctx.rect(
                clip.x * scale,
                clip.y * scale,
                clip.width * scale,
                clip.height * scale
              );
              ctx.clip();
            }
            ctx.globalAlpha = placement.opacity;
            ctx.drawImage(canvas, x * scale, y * scale);
            ctx.restore();
          }
          return {
            dataUrl: target.toDataURL('image/png'),
            width: target.width,
            height: target.height,
          };
        } catch {
          // A layer that drew an image from another origin cannot be read.
          return null;
        }
      },
    };
    // `place` and `update` read refs only.
  }, []);

  // After the handle above is attached (effects run in order), so the caller
  // can paint through its ref from inside `onInvalidate`, also at mount.
  useLayoutEffect(() => {
    const info: CanvasDrawInfo = { width, height, pixelRatio: dpr };
    invalidated.current?.(info);
  }, [list, width, height, dpr]);

  const at = (event: ReactPointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    // The element may be scaled by CSS: answer in drawing coordinates.
    return {
      x: ((event.clientX - box.left) * width) / (box.width || width),
      y: ((event.clientY - box.top) * height) / (box.height || height),
    } satisfies CanvasPointerEvent;
  };

  return (
    <div
      className={className}
      style={{
        position: 'relative',
        overflow: 'hidden',
        width,
        height,
        touchAction: onPointerMove ? 'none' : undefined,
      }}
      role={ariaLabel ? 'img' : undefined}
      aria-label={ariaLabel}
      data-testid={testID}
      onClick={
        onClick
          ? event =>
              onClick(at(event as unknown as ReactPointerEvent<HTMLDivElement>))
          : undefined
      }
      onPointerDown={onPointerDown ? e => onPointerDown(at(e)) : undefined}
      onPointerMove={onPointerMove ? e => onPointerMove(at(e)) : undefined}
      onPointerUp={onPointerUp ? e => onPointerUp(at(e)) : undefined}
    >
      {list.map(layer => {
        const surface = surfaceOf(layer);
        return (
          <div
            key={layer.name}
            ref={element => {
              surface.box = element;
            }}
            data-layer={layer.name}
            style={{
              position: 'absolute',
              left: 0,
              top: 0,
              width,
              height,
              overflow: 'hidden',
              pointerEvents: 'none',
            }}
          >
            <canvas
              ref={element => {
                surface.canvas = element;
              }}
              style={{
                position: 'absolute',
                left: 0,
                top: 0,
                width: layer.width,
                height: layer.height,
                // Its own compositor layer, so a move repaints nothing.
                willChange: layer.floating ? 'transform' : undefined,
              }}
            />
          </div>
        );
      })}
    </div>
  );
});
