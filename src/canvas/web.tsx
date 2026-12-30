// The HTML canvas implementation of ./contract.ts, entered from index.web.ts.
import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';

import type {
  CanvasContext2D,
  CanvasHandle,
  CanvasImage,
  CanvasPath,
  CanvasPointerEvent,
  CanvasProps,
  CanvasTextMetrics,
} from './contract';

export type * from './contract';

const density = () =>
  typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1;

export const Canvas = forwardRef<CanvasHandle, CanvasProps>(function Canvas(
  {
    width,
    height,
    onDraw,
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
  const element = useRef<HTMLCanvasElement>(null);
  const latest = useRef(onDraw);
  latest.current = onDraw;
  const [dpr, setDpr] = useState(density);

  const draw = () => {
    const canvas = element.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const pixelWidth = Math.max(1, Math.round(width * dpr));
    const pixelHeight = Math.max(1, Math.round(height * dpr));
    // Assigning a size clears the canvas and resets its state, so only when
    // it changed.
    if (canvas.width !== pixelWidth) canvas.width = pixelWidth;
    if (canvas.height !== pixelHeight) canvas.height = pixelHeight;
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    try {
      // Checked member by member, except the two calls that take an image:
      // the contract's image type is opaque, and here it is always an
      // `HTMLImageElement` from `useCanvasImage`.
      const checked: Omit<CanvasContext2D, 'createPattern' | 'drawImage'> = ctx;
      latest.current(checked as CanvasContext2D, { width, height });
    } finally {
      ctx.restore();
    }
  };
  const redraw = useRef(draw);
  redraw.current = draw;

  useLayoutEffect(() => {
    redraw.current();
  }, [onDraw, width, height, dpr]);

  // A window moved to a screen of another density.
  useEffect(() => {
    const update = () => setDpr(density());
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);

  useImperativeHandle(
    ref,
    () => ({
      redraw: () => redraw.current(),
      snapshot: async () => {
        const canvas = element.current;
        if (!canvas) return null;
        try {
          return {
            dataUrl: canvas.toDataURL('image/png'),
            width: canvas.width,
            height: canvas.height,
          };
        } catch {
          // A canvas that drew an image from another origin cannot be read.
          return null;
        }
      },
    }),
    []
  );

  const at = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    // The element may be scaled by CSS: answer in drawing coordinates.
    return {
      x: ((event.clientX - box.left) * width) / (box.width || width),
      y: ((event.clientY - box.top) * height) / (box.height || height),
    } satisfies CanvasPointerEvent;
  };

  return (
    <canvas
      ref={element}
      className={className}
      style={{ width, height, touchAction: onPointerMove ? 'none' : undefined }}
      role={ariaLabel ? 'img' : undefined}
      aria-label={ariaLabel}
      data-testid={testID}
      onClick={
        onClick
          ? event =>
              onClick(
                at(event as unknown as ReactPointerEvent<HTMLCanvasElement>)
              )
          : undefined
      }
      onPointerDown={onPointerDown ? e => onPointerDown(at(e)) : undefined}
      onPointerMove={onPointerMove ? e => onPointerMove(at(e)) : undefined}
      onPointerUp={onPointerUp ? e => onPointerUp(at(e)) : undefined}
    />
  );
});

type Path2DConstructor = new (path?: CanvasPath | string) => CanvasPath;

/**
 * The browser's own, looked up when called so that importing this module
 * where there is no DOM (a server render, a test) does not throw.
 */
export const Path2D: Path2DConstructor = function (path?: CanvasPath | string) {
  const Native = globalThis.Path2D as unknown as Path2DConstructor;
  return new Native(path);
} as unknown as Path2DConstructor;

export function useCanvasImage(
  source: string | number | { uri: string } | null | undefined
): CanvasImage | null {
  const url =
    typeof source === 'string'
      ? source
      : source && typeof source === 'object'
        ? source.uri
        : null;
  const [loaded, setLoaded] = useState<{
    url: string;
    image: HTMLImageElement;
  } | null>(null);
  useEffect(() => {
    if (!url) return;
    let current = true;
    const image = new Image();
    image.onload = () => {
      if (current) setLoaded({ url, image });
    };
    image.src = url;
    return () => {
      current = false;
    };
  }, [url]);
  return loaded && loaded.url === url ? loaded.image : null;
}

const fontLoads = new Map<string, Promise<boolean>>();

export function useCanvasFont(
  family: string,
  source: string | number | { uri: string } | null | undefined
): boolean {
  const url =
    typeof source === 'string'
      ? source
      : source && typeof source === 'object'
        ? source.uri
        : null;
  const key = url ? `${family}|${url}` : null;
  const [loaded, setLoaded] = useState<string | null>(null);
  useEffect(() => {
    if (!key || !url) return;
    let current = true;
    let load = fontLoads.get(key);
    if (!load) {
      const face = new window.FontFace(family, `url(${JSON.stringify(url)})`);
      load = face.load().then(
        () => {
          document.fonts.add(face);
          return true;
        },
        () => false
      );
      fontLoads.set(key, load);
    }
    void load.then(ok => {
      if (current && ok) setLoaded(key);
    });
    return () => {
      current = false;
    };
  }, [family, key, url]);
  return key !== null && loaded === key;
}

let measuring: {
  measureText(text: string): CanvasTextMetrics;
  font: string;
} | null = null;

export function measureCanvasText(
  text: string,
  font: string
): CanvasTextMetrics {
  measuring ??= document.createElement('canvas').getContext('2d');
  if (!measuring) throw new Error('This browser has no 2D canvas.');
  measuring.font = font;
  return measuring.measureText(text);
}

export { LayeredCanvas } from './web-layers';
export { CanvasScroller } from './web-scroller';
