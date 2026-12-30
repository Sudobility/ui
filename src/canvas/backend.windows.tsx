/**
 * The canvas back end on Windows, where Skia has no target: the recorded
 * picture is drawn in one Direct2D pass by `@sudobility/windows_canvas_rn`,
 * and text is measured by DirectWrite. See `backend.tsx` for the others.
 */
import {
  useCallback,
  useLayoutEffect,
  useMemo,
  useSyncExternalStore,
} from 'react';
import {
  CanvasPicture,
  defaultTextMeasurer,
} from '@sudobility/windows_canvas_rn';
import type { Picture, TextMeasurer } from '@sudobility/windows_canvas_rn/core';

import type { LayerScene, PlacedPicture } from './scene';

export type PictureViewProps = {
  picture: Picture;
  width: number;
  height: number;
};

export const measureText: TextMeasurer = (font, text, style) =>
  defaultTextMeasurer()(font, text, style);

/** Direct2D draws with installed fonts only. */
export async function loadFont(_family: string, _uri: string) {
  return false;
}

/** A recorded picture has no pixels to read back on Windows. */
export async function snapshotPicture(
  _picture: Picture,
  _width: number,
  _height: number
): Promise<string | null> {
  return null;
}

export function PictureView({ picture, width, height }: PictureViewProps) {
  return <CanvasPicture picture={picture} style={{ width, height }} />;
}

// --- Layers ------------------------------------------------------------------

/**
 * Every layer is a `CanvasPicture` view of its own, stacked: Direct2D draws
 * a view when its picture changes, so a layer that is not painted is not
 * drawn again, and the compositor moves a view without drawing it.
 */
export const SEPARATE_LAYER_VIEWS = true;

/**
 * A floating layer's motion is written from JavaScript, a frame at a time:
 * the compositor refuses the expression animation React Native Windows makes
 * of an interpolation (`StartAnimation`, E_INVALIDARG).
 */
export const NATIVE_MOTION = false;

export type LayerGroupProps = {
  scene: LayerScene;
  /** One layer: see `SEPARATE_LAYER_VIEWS`. */
  layers: readonly string[];
  width: number;
  height: number;
  placed: boolean;
};

/**
 * One layer's picture. A picture is a prop of the native view, so a paint
 * renders this component, and only this one: it reads the scene itself, and
 * neither the canvas nor what owns it renders.
 */
export function LayerGroupView({
  scene,
  layers,
  width,
  height,
}: LayerGroupProps) {
  const name = layers[0] ?? '';
  const subscribe = useCallback(
    (notify: () => void) => scene.subscribe([name], notify),
    [scene, name]
  );
  const picture = useSyncExternalStore(
    subscribe,
    () => scene.get(name)?.picture ?? null
  );
  // Committed: the native view draws it in its next pass.
  useLayoutEffect(() => {
    scene.handed(name);
  }, [scene, name, picture]);
  // The same object between renders, so `CanvasPicture`'s memo holds.
  const style = useMemo(() => ({ width, height }), [width, height]);
  return <CanvasPicture picture={picture} style={style} />;
}

/** Recorded pictures have no pixels to read back on Windows. */
export async function snapshotLayers(
  _layers: readonly PlacedPicture[],
  _width: number,
  _height: number
): Promise<string | null> {
  return null;
}
