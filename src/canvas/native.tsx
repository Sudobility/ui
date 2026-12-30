/// <reference types="nativewind/types" />
/**
 * The React Native implementation of ./contract.ts, shared by every native
 * platform: `onDraw` draws into a recorder (the canvas 2D API in JavaScript,
 * from `@sudobility/windows_canvas_rn/core`), and the platform's back end
 * shows the recorded picture: Skia on iOS, Android and macOS, Direct2D on
 * Windows (`./backend`, chosen by Metro's platform extensions).
 */
import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Image, PixelRatio, View } from 'react-native';
import {
  Path2D as RecorderPath2D,
  PictureRecorder,
} from '@sudobility/windows_canvas_rn/core';

import { loadFont, measureText, PictureView, snapshotPicture } from './backend';
import type {
  CanvasContext2D,
  CanvasHandle,
  CanvasImage,
  CanvasPath,
  CanvasProps,
  CanvasTextMetrics,
} from './contract';

import { pointerResponder } from './native-pointer';

export type * from './contract';

export { LayeredCanvas } from './native-layers';
export { CanvasScroller } from './native-scroller';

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
  const [generation, setGeneration] = useState(0);
  const picture = useMemo(() => {
    const recorder = new PictureRecorder(width, height, { measureText });
    // The recorder has every member of the contract's context; its own types
    // name its gradient, pattern and image classes, which the contract keeps
    // opaque.
    onDraw(recorder as unknown as CanvasContext2D, { width, height });
    return recorder.finish();
    // `generation` is read so that `redraw()` records again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onDraw, width, height, generation]);

  const shown = useRef(picture);
  shown.current = picture;
  useImperativeHandle(
    ref,
    () => ({
      redraw: () => setGeneration(count => count + 1),
      snapshot: async () => {
        const base64 = await snapshotPicture(shown.current, width, height);
        if (!base64) return null;
        const scale = PixelRatio.get();
        return {
          dataUrl: `data:image/png;base64,${base64}`,
          width: Math.max(1, Math.round(width * scale)),
          height: Math.max(1, Math.round(height * scale)),
        };
      },
    }),
    [width, height]
  );

  const start = useRef<{ x: number; y: number } | null>(null);

  return (
    <View
      className={className}
      style={{ width, height }}
      testID={testID}
      accessible={ariaLabel ? true : undefined}
      accessibilityRole={ariaLabel ? 'image' : undefined}
      accessibilityLabel={ariaLabel}
      {...pointerResponder(
        { onClick, onPointerDown, onPointerMove, onPointerUp },
        start
      )}
    >
      <View pointerEvents='none'>
        <PictureView picture={picture} width={width} height={height} />
      </View>
    </View>
  );
});

export const Path2D = RecorderPath2D as unknown as new (
  path?: CanvasPath | string
) => CanvasPath;

export function useCanvasImage(
  source: string | number | { uri: string } | null | undefined
): CanvasImage | null {
  const asset =
    typeof source === 'number' ? Image.resolveAssetSource(source) : null;
  const uri =
    typeof source === 'string'
      ? source
      : source && typeof source === 'object'
        ? source.uri
        : null;
  const [sized, setSized] = useState<{
    uri: string;
    width: number;
    height: number;
  } | null>(null);

  useEffect(() => {
    if (!uri) return;
    let current = true;
    Image.getSize(
      uri,
      (width, height) => {
        if (current) setSized({ uri, width, height });
      },
      () => undefined
    );
    return () => {
      current = false;
    };
  }, [uri]);

  // A bundled asset knows its size at once; a URL after it has been fetched.
  const assetUri = asset?.uri;
  const assetWidth = asset?.width;
  const assetHeight = asset?.height;
  return useMemo(() => {
    if (assetUri && assetWidth && assetHeight) {
      return { uri: assetUri, width: assetWidth, height: assetHeight };
    }
    return sized && sized.uri === uri ? sized : null;
  }, [assetUri, assetWidth, assetHeight, sized, uri]);
}

export function useCanvasFont(
  family: string,
  source: string | number | { uri: string } | null | undefined
): boolean {
  const uri =
    typeof source === 'number'
      ? (Image.resolveAssetSource(source)?.uri ?? null)
      : typeof source === 'string'
        ? source
        : (source?.uri ?? null);
  const key = uri ? `${family}|${uri}` : null;
  const [loaded, setLoaded] = useState<string | null>(null);
  useEffect(() => {
    if (!key || !uri) return;
    let current = true;
    void loadFont(family, uri).then(ok => {
      if (current && ok) setLoaded(key);
    });
    return () => {
      current = false;
    };
  }, [family, key, uri]);
  return key !== null && loaded === key;
}

export function measureCanvasText(
  text: string,
  font: string
): CanvasTextMetrics {
  const recorder = new PictureRecorder(0, 0, { measureText });
  recorder.font = font;
  return recorder.measureText(text);
}
