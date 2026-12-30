/**
 * The canvas back end on iOS, Android and macOS: Skia. `backend.windows.tsx`
 * is the Windows one; Metro picks between them by platform extension.
 *
 * A back end is two things: how text is measured while recording, and a view
 * that shows a recorded picture.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { PixelRatio, Platform } from 'react-native';
import {
  Canvas as SkiaCanvas,
  Picture as SkiaPicture,
  Skia,
  SkiaPictureView,
} from '@shopify/react-native-skia';
import type { SkImage } from '@shopify/react-native-skia';
import { cachedMeasurer } from '@sudobility/windows_canvas_rn/core';
import type { Picture, TextMeasurer } from '@sudobility/windows_canvas_rn/core';

import { createSkiaFonts } from './fonts';
import { imageSources, replayPicture } from './replay';
import { placed, unplaced } from './scene';
import type { LayerScene, PlacedPicture } from './scene';
import { createSkiaLayers } from './skia-layers';

export type PictureViewProps = {
  picture: Picture;
  width: number;
  height: number;
};

const fonts = createSkiaFonts(Skia, Platform.OS);

// Measurements are remembered per font and string; a newly registered font
// changes what a family means, so the memory is dropped with it.
let measurer = cachedMeasurer(fonts.measure);
let measuredWith = fonts.version();
export const measureText: TextMeasurer = (font, text, style) => {
  if (measuredWith !== fonts.version()) {
    measurer = cachedMeasurer(fonts.measure);
    measuredWith = fonts.version();
  }
  return measurer(font, text, style);
};

const fontLoads = new Map<string, Promise<boolean>>();

/** Loads a font file and registers it under `family`. */
export function loadFont(family: string, uri: string): Promise<boolean> {
  const key = `${family}|${uri}`;
  const pending = fontLoads.get(key);
  if (pending) return pending;
  const started = Skia.Data.fromURI(uri).then(
    data => {
      const typeface = Skia.Typeface.MakeFreeTypeFaceFromData(data);
      if (!typeface) return false;
      fonts.register(family, typeface);
      return true;
    },
    () => false
  );
  fontLoads.set(key, started);
  return started;
}

const resources = {
  image: (source: string) => images.get(source) ?? null,
  drawText: fonts.drawText,
};

/** The picture as a PNG, base64, at the screen's density; null if Skia cannot. */
export async function snapshotPicture(
  picture: Picture,
  width: number,
  height: number
): Promise<string | null> {
  const scale = PixelRatio.get();
  const surface = Skia.Surface.MakeOffscreen(
    Math.max(1, Math.round(width * scale)),
    Math.max(1, Math.round(height * scale))
  );
  if (!surface) return null;
  try {
    const canvas = surface.getCanvas();
    canvas.scale(scale, scale);
    replayPicture(Skia, canvas, picture, resources);
    surface.flush();
    const image = surface.makeImageSnapshot();
    try {
      return image.encodeToBase64();
    } finally {
      image.dispose();
    }
  } finally {
    surface.dispose();
  }
}

// Decoded images, shared by every canvas. `null` is one that failed.
const images = new Map<string, SkImage | null>();
const loading = new Map<string, Promise<void>>();

function load(source: string): Promise<void> {
  const pending = loading.get(source);
  if (pending) return pending;
  const started = Skia.Data.fromURI(source)
    .then(data => {
      images.set(source, Skia.Image.MakeImageFromEncoded(data));
    })
    .catch(() => {
      images.set(source, null);
    })
    .finally(() => {
      loading.delete(source);
    });
  loading.set(source, started);
  return started;
}

export function PictureView({ picture, width, height }: PictureViewProps) {
  // Bumped when an image this picture draws has loaded, to draw it again.
  const [arrived, setArrived] = useState(0);

  useEffect(() => {
    const missing = imageSources(picture).filter(source => !images.has(source));
    if (missing.length === 0) return;
    let current = true;
    void Promise.all(missing.map(load)).then(() => {
      if (current) setArrived(count => count + 1);
    });
    return () => {
      current = false;
    };
  }, [picture]);

  const drawn = useMemo(() => {
    const recorder = Skia.PictureRecorder();
    const canvas = recorder.beginRecording(Skia.XYWHRect(0, 0, width, height));
    replayPicture(Skia, canvas, picture, resources);
    return recorder.finishRecordingAsPicture();
    // `arrived` is read so that a loaded image draws the picture again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [picture, width, height, arrived]);

  return (
    <SkiaCanvas style={{ width, height }} pointerEvents='none'>
      <SkiaPicture picture={drawn} />
    </SkiaCanvas>
  );
}

// --- Layers ------------------------------------------------------------------

/**
 * Layers that do not float share one Skia view, which draws each from the
 * picture it holds (`./skia-layers`); a floating layer is a view of its own.
 */
export const SEPARATE_LAYER_VIEWS = false;

/** A floating layer's motion runs on the native animation driver. */
export const NATIVE_MOTION = true;

export type LayerGroupProps = {
  scene: LayerScene;
  /** The layers this view shows, bottom first. */
  layers: readonly string[];
  width: number;
  height: number;
  /**
   * Whether this view applies each layer's offset, clip and opacity itself.
   * False for a floating layer, which the views around it place.
   */
  placed: boolean;
};

const skiaLayers = createSkiaLayers(Skia, resources);

/**
 * Skia's own way to give a view its picture, which `SkiaPictureView` and
 * `Canvas` use themselves from a render or an effect. It is a global the
 * Skia module installs, not an export.
 */
const skiaViews = () =>
  (
    globalThis as {
      SkiaViewApi?: {
        setJsiProperty(nativeId: number, name: string, value: unknown): void;
        requestRedraw(nativeId: number): void;
      };
    }
  ).SkiaViewApi;

/**
 * How many frames after mounting a view is sent its picture again. A picture
 * that reaches a Skia view before its drawing surface is ready is dropped
 * without a word (seen on macOS for a view painted once), and the view sends
 * no acknowledgement to wait for.
 */
const RESEND_FRAMES = 2;

/**
 * Shows layers of a scene. The scene tells it of a paint as the paint is
 * made, and it hands Skia the new picture there and then
 * (`SkiaViewApi.setJsiProperty`): no state changes and nothing renders.
 */
export function LayerGroupView({
  scene,
  layers,
  width,
  height,
  placed: places,
}: LayerGroupProps) {
  const view = useRef<SkiaPictureView>(null);
  const live = useRef({ layers, width, height, places });
  live.current = { layers, width, height, places };

  useLayoutEffect(() => {
    let current = true;
    const present = () => {
      const nativeId = view.current?.nativeId;
      if (nativeId === undefined) return;
      const now = performance.now();
      const shown: PlacedPicture[] = [];
      for (const name of live.current.layers) {
        const entry = scene.get(name);
        if (entry) {
          shown.push(
            live.current.places ? placed(entry, now) : unplaced(entry)
          );
        }
      }
      const picture = skiaLayers.compose(
        shown,
        live.current.width,
        live.current.height
      );
      const api = skiaViews();
      if (!api) return;
      api.setJsiProperty(nativeId, 'picture', picture);
      api.requestRedraw(nativeId);
      for (const name of live.current.layers) scene.handed(name);

      // An image a layer draws that has not been decoded yet: when it has,
      // that layer is replayed with it.
      for (const layer of shown) {
        const drawn = layer.picture;
        if (!drawn) continue;
        const absent = skiaLayers
          .missing(drawn)
          .filter(source => !images.has(source));
        if (absent.length === 0) continue;
        void Promise.all(absent.map(load)).then(() => {
          skiaLayers.forget(drawn);
          if (current) present();
        });
      }
    };
    present();
    const unsubscribe = scene.subscribe(live.current.layers, change => {
      // A floating layer is moved by the views around this one.
      if (change === 'placement' && !live.current.places) return;
      present();
    });
    let frames = 0;
    let frame = requestAnimationFrame(function again() {
      frames += 1;
      present();
      if (frames < RESEND_FRAMES) frame = requestAnimationFrame(again);
    });
    return () => {
      current = false;
      unsubscribe();
      globalThis.cancelAnimationFrame(frame);
    };
    // The layer names, not the array: a parent render makes a new array.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scene, layers.join('|'), width, height, places]);

  return (
    <SkiaPictureView
      ref={view}
      style={{ width, height }}
      pointerEvents='none'
    />
  );
}

/** The layers as one PNG, base64, at the screen's density; null if Skia cannot. */
export async function snapshotLayers(
  layers: readonly PlacedPicture[],
  width: number,
  height: number
): Promise<string | null> {
  const scale = PixelRatio.get();
  const surface = Skia.Surface.MakeOffscreen(
    Math.max(1, Math.round(width * scale)),
    Math.max(1, Math.round(height * scale))
  );
  if (!surface) return null;
  try {
    const canvas = surface.getCanvas();
    canvas.scale(scale, scale);
    skiaLayers.draw(canvas, layers);
    surface.flush();
    const image = surface.makeImageSnapshot();
    try {
      return image.encodeToBase64();
    } finally {
      image.dispose();
    }
  } finally {
    surface.dispose();
  }
}
