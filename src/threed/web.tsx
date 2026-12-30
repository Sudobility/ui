// The web implementation of ./contract.ts, entered from index.web.ts:
// three.js's `WebGLRenderer` on a `<canvas>`. Plain three, not
// `@react-three/fiber`: the caller hands over a built scene, so there is
// nothing for a reconciler to do, and the surface is this one file.
import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { WebGLRenderer } from 'three';

import type {
  Scene3DHandle,
  Scene3DPointerEvent,
  Scene3DProps,
  Scene3DSize,
} from './contract';
import { createFrameLoop, fitCamera } from './loop';
import type { FrameLoop } from './loop';

export type * from './contract';

/** As `@react-three/fiber` caps it: past 2 the cost outruns what is seen. */
const MAX_PIXEL_RATIO = 2;

const density = () =>
  typeof window === 'undefined'
    ? 1
    : Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO);

export const Scene3D = forwardRef<Scene3DHandle, Scene3DProps>(function Scene3D(
  {
    scene,
    camera,
    frameloop = 'demand',
    onFrame,
    onResize,
    onReady,
    width,
    height,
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
  const container = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const renderer = useRef<WebGLRenderer | null>(null);
  const loop = useRef<FrameLoop | null>(null);
  const [size, setSize] = useState<Scene3DSize>({ width: 0, height: 0 });
  const [dpr, setDpr] = useState(density);

  // Read by the frame, which outlives any one render.
  const latest = useRef({ scene, camera, onFrame, onResize, onReady, size });
  latest.current = { scene, camera, onFrame, onResize, onReady, size };

  // The renderer and the loop, for the life of the canvas.
  useLayoutEffect(() => {
    const element = canvas.current;
    if (!element) return;
    let made: WebGLRenderer;
    try {
      made = new WebGLRenderer({
        canvas: element,
        antialias: true,
        alpha: true,
      });
    } catch {
      // No WebGL (a test's DOM, a blocked GPU): the surface stays empty.
      return;
    }
    renderer.current = made;
    latest.current.onReady?.(made);
    const frames = createFrameLoop({
      request: callback => window.requestAnimationFrame(callback),
      cancel: handle => window.cancelAnimationFrame(handle),
      draw: (time, delta) => {
        const now = latest.current;
        if (now.size.width <= 0 || now.size.height <= 0) return;
        now.onFrame?.({ time, delta, size: now.size });
        made.render(now.scene, now.camera);
      },
    });
    loop.current = frames;
    return () => {
      frames.stop();
      loop.current = null;
      renderer.current = null;
      made.dispose();
    };
  }, []);

  // The size: the element's own, however the page sized it.
  useLayoutEffect(() => {
    const element = container.current;
    if (!element) return;
    const measure = () => {
      const box = element.getBoundingClientRect();
      setSize(previous =>
        previous.width === box.width && previous.height === box.height
          ? previous
          : { width: box.width, height: box.height }
      );
      setDpr(density());
    };
    measure();
    // A window moved to a screen of another density resizes too.
    window.addEventListener('resize', measure);
    const observer =
      typeof window.ResizeObserver === 'undefined'
        ? null
        : new window.ResizeObserver(measure);
    observer?.observe(element);
    return () => {
      window.removeEventListener('resize', measure);
      observer?.disconnect();
    };
  }, [width, height]);

  // Reported whether or not there is a renderer (no WebGL): a caller
  // measures against it.
  useLayoutEffect(() => {
    if (size.width > 0 && size.height > 0) latest.current.onResize?.(size);
  }, [size]);

  useLayoutEffect(() => {
    if (size.width <= 0 || size.height <= 0) return;
    renderer.current?.setPixelRatio(dpr);
    // `false`: the canvas's CSS size is the container's, set below.
    renderer.current?.setSize(size.width, size.height, false);
    loop.current?.invalidate();
  }, [size, dpr]);

  useLayoutEffect(() => {
    fitCamera(camera, size);
    loop.current?.invalidate();
  }, [scene, camera, size]);

  useEffect(() => {
    loop.current?.setContinuous(frameloop === 'always');
  }, [frameloop]);

  useImperativeHandle(
    ref,
    () => ({ invalidate: () => loop.current?.invalidate() }),
    []
  );

  const at = (event: {
    clientX: number;
    clientY: number;
  }): Scene3DPointerEvent => {
    const box = container.current?.getBoundingClientRect();
    return {
      x: event.clientX - (box?.left ?? 0),
      y: event.clientY - (box?.top ?? 0),
    };
  };
  // A press keeps its moves and its release when the pointer leaves the
  // surface, as a drag that turns a camera needs.
  const tracking = Boolean(onPointerMove || onPointerUp);
  const down = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (tracking) event.currentTarget.setPointerCapture?.(event.pointerId);
    onPointerDown?.(at(event));
  };

  return (
    <div
      ref={container}
      className={className}
      style={{
        position: 'relative',
        overflow: 'hidden',
        width: width ?? '100%',
        height: height ?? '100%',
        touchAction: onPointerMove ? 'none' : undefined,
      }}
      role={ariaLabel ? 'img' : undefined}
      aria-label={ariaLabel}
      data-testid={testID}
      onClick={onClick ? event => onClick(at(event)) : undefined}
      onPointerDown={onPointerDown || tracking ? down : undefined}
      onPointerMove={onPointerMove ? e => onPointerMove(at(e)) : undefined}
      onPointerUp={onPointerUp ? e => onPointerUp(at(e)) : undefined}
    >
      <canvas
        ref={canvas}
        style={{ display: 'block', width: '100%', height: '100%' }}
      />
    </div>
  );
});
