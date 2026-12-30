/**
 * What a React Native `LayeredCanvas` holds between paints: each layer's
 * recorded picture and where it is. The views of `./backend` read it and are
 * told of a change as it is made, so a paint reaches the screen without a
 * render of the canvas or of what owns it. No React and no platform.
 */
import type { Picture } from '@sudobility/windows_canvas_rn/core';

import { initialPlacement, placedAt } from './layers';
import type { Layer, Placement } from './layers';

export type SceneLayer = {
  layer: Layer;
  /** The last paint; `null` before the first and after `clear`. */
  picture: Picture | null;
  placement: Placement;
};

/** A layer as it is to be drawn at one moment. */
export type PlacedPicture = {
  picture: Picture | null;
  x: number;
  y: number;
  clip: { x: number; y: number; width: number; height: number } | null;
  opacity: number;
};

export type SceneChange = 'picture' | 'placement';

export type LayerScene = {
  get(name: string): SceneLayer | undefined;
  /** In layer order. */
  all(): SceneLayer[];
  /** Calls back, inside the change, when one of these layers changes. */
  subscribe(
    names: readonly string[],
    listener: (change: SceneChange) => void
  ): () => void;
  /** A view has taken a layer's picture to draw: see `PresentClock`. */
  handed(name: string): void;
};

export type MutableScene = LayerScene & {
  /** The layer list changed: new layers are empty, missing ones forgotten. */
  setLayers(layers: readonly Layer[]): void;
  setPicture(name: string, picture: Picture | null): void;
  /** Changes where a layer is; answers whether there is such a layer. */
  place(name: string, change: (placement: Placement) => void): boolean;
};

export function createScene(onHanded: (name: string) => void): MutableScene {
  let order: string[] = [];
  const layers = new Map<string, SceneLayer>();
  const listeners = new Set<{
    names: readonly string[];
    listener: (change: SceneChange) => void;
  }>();
  const tell = (name: string, change: SceneChange) => {
    for (const entry of [...listeners]) {
      if (entry.names.includes(name)) entry.listener(change);
    }
  };
  return {
    get: name => layers.get(name),
    all: () =>
      order.map(name => layers.get(name)).filter(entry => entry !== undefined),
    subscribe(names, listener) {
      const entry = { names, listener };
      listeners.add(entry);
      return () => {
        listeners.delete(entry);
      };
    },
    handed: onHanded,
    setLayers(next) {
      order = next.map(layer => layer.name);
      for (const name of [...layers.keys()]) {
        if (!order.includes(name)) layers.delete(name);
      }
      for (const layer of next) {
        const kept = layers.get(layer.name);
        if (kept) kept.layer = layer;
        else {
          layers.set(layer.name, {
            layer,
            picture: null,
            placement: initialPlacement(),
          });
        }
      }
    },
    setPicture(name, picture) {
      const entry = layers.get(name);
      if (!entry) return;
      entry.picture = picture;
      tell(name, 'picture');
    },
    place(name, change) {
      const entry = layers.get(name);
      if (!entry) return false;
      change(entry.placement);
      tell(name, 'placement');
      return true;
    },
  };
}

/** A layer as drawn now, its motion included. */
export function placed(entry: SceneLayer, now: number): PlacedPicture {
  const { x, y } = placedAt(entry.placement, now);
  return {
    picture: entry.picture,
    x,
    y,
    clip: entry.placement.clip,
    opacity: entry.placement.opacity,
  };
}

/** A layer as drawn by a view that something else places. */
export function unplaced(entry: SceneLayer): PlacedPicture {
  return { picture: entry.picture, x: 0, y: 0, clip: null, opacity: 1 };
}
