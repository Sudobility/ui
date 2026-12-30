/**
 * Layers on Skia: each layer's recorded picture is replayed once into an
 * `SkPicture` and kept, and what a view shows is a picture of `drawPicture`
 * calls, one per layer, under that layer's offset, clip and opacity.
 *
 * So painting one layer replays that layer's commands only; every other
 * layer is drawn by Skia from the picture it already holds, with no
 * JavaScript per command. Moving a layer replays nothing at all.
 *
 * Platform-free, as `./replay` is: Skia is handed in.
 */
import type { SkCanvas, SkPicture } from '@shopify/react-native-skia';
import type { Picture } from '@sudobility/windows_canvas_rn/core';

import { replayPicture } from './replay';
import type { ReplayResources, SkiaApi } from './replay';
import type { PlacedPicture } from './scene';

const CLIP_INTERSECT = 1;

export type SkiaLayers = {
  /** The Skia picture of a recorded one: replayed the first time, then kept. */
  prepare(picture: Picture): SkPicture;
  /** Draws the layers in order onto a canvas whose unit is one point. */
  draw(canvas: SkCanvas, layers: readonly PlacedPicture[]): void;
  /** One picture of all the layers, for a view to show. */
  compose(
    layers: readonly PlacedPicture[],
    width: number,
    height: number
  ): SkPicture;
  /** The images a prepared picture asked for and did not get. */
  missing(picture: Picture): readonly string[];
  /** Replays the picture again the next time: an image it draws arrived. */
  forget(picture: Picture): void;
  /** How many pictures have been replayed. */
  replays(): number;
};

export function createSkiaLayers(
  skia: SkiaApi,
  resources: ReplayResources
): SkiaLayers {
  const kept = new WeakMap<
    Picture,
    { drawn: SkPicture; missing: readonly string[]; replaces: boolean }
  >();
  let replays = 0;

  const prepared = (picture: Picture) => {
    const hit = kept.get(picture);
    if (hit) return hit;
    const recorder = skia.PictureRecorder();
    const canvas = recorder.beginRecording(
      skia.XYWHRect(0, 0, picture.width, picture.height)
    );
    const missing = new Set<string>();
    const replaces = replayPicture(skia, canvas, picture, {
      drawText: resources.drawText,
      image: source => {
        const image = resources.image(source);
        if (!image) missing.add(source);
        return image;
      },
    });
    const drawn = recorder.finishRecordingAsPicture();
    replays += 1;
    const entry = { drawn, missing: [...missing], replaces };
    kept.set(picture, entry);
    return entry;
  };
  const prepare = (picture: Picture) => prepared(picture).drawn;

  const draw = (canvas: SkCanvas, layers: readonly PlacedPicture[]) => {
    let beneath = false;
    for (const layer of layers) {
      if (!layer.picture || layer.opacity <= 0) continue;
      const { drawn, replaces } = prepared(layer.picture);
      canvas.save();
      if (layer.clip) {
        const { x, y, width, height } = layer.clip;
        canvas.clipRect(
          skia.XYWHRect(x, y, width, height),
          CLIP_INTERSECT,
          true
        );
      }
      // A layer is its own surface on every platform: its `clearRect` must
      // not reach the layers under it, as a clear replayed straight onto
      // this canvas would. Only a picture that clears pays for the isolation.
      const isolated = layer.opacity < 1 || (replaces && beneath);
      if (isolated) {
        const paint = skia.Paint();
        paint.setAlphaf(layer.opacity);
        canvas.saveLayer(paint);
      }
      if (layer.x !== 0 || layer.y !== 0) canvas.translate(layer.x, layer.y);
      canvas.drawPicture(drawn);
      if (isolated) canvas.restore();
      canvas.restore();
      beneath = true;
    }
  };

  return {
    prepare,
    draw,
    compose(layers, width, height) {
      // One layer where it was recorded is its own picture: nothing to wrap.
      const only = layers.length === 1 ? layers[0] : undefined;
      if (
        only?.picture &&
        only.x === 0 &&
        only.y === 0 &&
        !only.clip &&
        only.opacity === 1 &&
        only.picture.width === width &&
        only.picture.height === height
      ) {
        return prepare(only.picture);
      }
      const recorder = skia.PictureRecorder();
      const canvas = recorder.beginRecording(
        skia.XYWHRect(0, 0, width, height)
      );
      draw(canvas, layers);
      return recorder.finishRecordingAsPicture();
    },
    missing: picture => kept.get(picture)?.missing ?? [],
    forget: picture => {
      kept.delete(picture);
    },
    replays: () => replays,
  };
}
