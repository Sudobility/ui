/// <reference types="nativewind/types" />
/**
 * `LayeredCanvas` on React Native. `paint` draws into a recorder (the canvas
 * 2D API in JavaScript) and puts the recorded picture in the scene; the
 * views of `./backend` are told there and then and show it. Nothing here is
 * React state, so a paint, a move or a clip renders neither this component
 * nor what owns it.
 *
 * Layers that share a surface are one back-end view. A floating layer (and,
 * on Windows, every layer) is a view of its own inside three plain views:
 * one that clips, one that carries the offset and opacity (`setNativeProps`)
 * and an animated one that carries the motion.
 */
import {
  forwardRef,
  memo,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Animated, Easing, PixelRatio, View } from 'react-native';
import { PictureRecorder } from '@sudobility/windows_canvas_rn/core';

import {
  LayerGroupView,
  measureText,
  NATIVE_MOTION,
  SEPARATE_LAYER_VIEWS,
  snapshotLayers,
} from './backend';
import type {
  CanvasContext2D,
  CanvasLayerDraw,
  LayeredCanvasHandle,
  LayeredCanvasProps,
} from './contract';
import {
  createPresentClock,
  groupLayers,
  layersKey,
  resolveLayers,
} from './layers';
import type { Layer, Placement, RunningMotion } from './layers';
import { pointerResponder } from './native-pointer';
import { createScene, placed } from './scene';
import type { LayerScene, MutableScene } from './scene';

/**
 * How far ahead one animation runs, in seconds. A motion is described again
 * whenever what it follows changes, so this only runs out on a motion left
 * alone for that long, which then holds where it is.
 */
const HORIZON_SECONDS = 30;

/** What the canvas asks of a layer that is a view of its own. */
type Slot = {
  place(placement: Placement): void;
  animate(motion: RunningMotion | null): void;
};

type OwnLayerProps = {
  scene: LayerScene;
  layer: Layer;
  /** The canvas's size: what an unclipped layer is shown within. */
  width: number;
  height: number;
  slots: Map<string, Slot>;
};

/** Knots an `Animated` interpolation accepts: ascending, at least two. */
function knots(motion: RunningMotion['motion'], values: readonly number[]) {
  const input: number[] = [];
  const output: number[] = [];
  const count = Math.min(motion.at.length, values.length);
  for (let index = 0; index < count; index += 1) {
    const at = motion.at[index]!;
    if (input.length > 0 && at <= input[input.length - 1]!) continue;
    input.push(at);
    output.push(values[index]!);
  }
  return input.length >= 2 ? { input, output } : null;
}

const OwnLayer = memo(function OwnLayer({
  scene,
  layer,
  width,
  height,
  slots,
}: OwnLayerProps) {
  const clipView = useRef<View>(null);
  const mover = useRef<View>(null);
  // A motion's knots are props of the animated view, so a new motion renders
  // this component (and no other); the frames between are the driver's.
  const [running, setRunning] = useState<RunningMotion | null>(null);
  const clock = useRef(new Animated.Value(0)).current;

  const place = (placement: Placement) => {
    const { clip } = placement;
    clipView.current?.setNativeProps({
      style: {
        left: clip ? clip.x : 0,
        top: clip ? clip.y : 0,
        width: clip ? clip.width : width,
        height: clip ? clip.height : height,
      },
    });
    mover.current?.setNativeProps({
      style: {
        opacity: placement.opacity,
        transform: [
          { translateX: placement.x - (clip ? clip.x : 0) },
          { translateY: placement.y - (clip ? clip.y : 0) },
        ],
      },
    });
  };
  const placeRef = useRef(place);
  placeRef.current = place;

  useLayoutEffect(() => {
    slots.set(layer.name, {
      place: placement => placeRef.current(placement),
      animate: setRunning,
    });
    return () => {
      slots.delete(layer.name);
    };
  }, [slots, layer.name]);

  // A render resets what `setNativeProps` wrote: write it again.
  useLayoutEffect(() => {
    const entry = scene.get(layer.name);
    if (entry) placeRef.current(entry.placement);
  });

  useEffect(() => {
    clock.stopAnimation();
    if (!running) return;
    const { motion, startedAt } = running;
    // Where the motion is by now, not where it was when described.
    const from =
      motion.from +
      (motion.rate * Math.max(0, performance.now() - startedAt)) / 1000;
    clock.setValue(from);
    if (motion.rate === 0) return;
    Animated.timing(clock, {
      toValue: from + motion.rate * HORIZON_SECONDS,
      duration: HORIZON_SECONDS * 1000,
      easing: Easing.linear,
      useNativeDriver: NATIVE_MOTION,
      isInteraction: false,
    }).start();
    return () => clock.stopAnimation();
  }, [clock, running]);

  const transform = useMemo(() => {
    if (!running) return [{ translateX: 0 }, { translateY: 0 }];
    const { motion } = running;
    const along = (values: readonly number[] | undefined) => {
      if (!values) return 0;
      const range = knots(motion, values);
      if (!range) return values[0] ?? 0;
      return clock.interpolate({
        inputRange: range.input,
        outputRange: range.output,
        extrapolate: 'clamp',
      });
    };
    return [{ translateX: along(motion.x) }, { translateY: along(motion.y) }];
  }, [clock, running]);

  return (
    <View
      ref={clipView}
      pointerEvents='none'
      style={{
        position: 'absolute',
        left: 0,
        top: 0,
        width,
        height,
        overflow: 'hidden',
      }}
    >
      <View
        ref={mover}
        style={{
          position: 'absolute',
          left: 0,
          top: 0,
          width: layer.width,
          height: layer.height,
        }}
      >
        <Animated.View
          style={{ width: layer.width, height: layer.height, transform }}
        >
          <LayerGroupView
            scene={scene}
            layers={[layer.name]}
            width={layer.width}
            height={layer.height}
            placed={false}
          />
        </Animated.View>
      </View>
    </View>
  );
});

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
  const resolved = resolveLayers(layers, width, height);
  const key = layersKey(resolved);
  // The surfaces follow the names and sizes, not the array's identity.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const list = useMemo(() => resolved, [key]);

  const model = useRef<{
    scene: MutableScene;
    clock: ReturnType<typeof createPresentClock>;
    slots: Map<string, Slot>;
  } | null>(null);
  if (!model.current) {
    const clock = createPresentClock({
      now: () => performance.now(),
      frame: callback => {
        const id = requestAnimationFrame(callback);
        return () => globalThis.cancelAnimationFrame(id);
      },
    });
    model.current = {
      scene: createScene(name => clock.handed(name)),
      clock,
      slots: new Map(),
    };
  }
  const { scene, clock, slots } = model.current;
  // Before the views of this render read it.
  scene.setLayers(list);

  const live = useRef({ width, height });
  live.current = { width, height };

  const paint = (name: string, draw: CanvasLayerDraw | null) => {
    const entry = scene.get(name);
    if (!entry) return;
    let picture = null;
    if (draw) {
      const { width: w, height: h } = entry.layer;
      const recorder = new PictureRecorder(w, h, { measureText });
      // The recorder has every member of the contract's context; its own
      // types name its gradient, pattern and image classes, which the
      // contract keeps opaque.
      draw(recorder as unknown as CanvasContext2D, {
        width: w,
        height: h,
        pixelRatio: 1,
      });
      picture = recorder.finish();
    }
    clock.painted(name);
    scene.setPicture(name, picture);
  };
  const paintRef = useRef(paint);
  paintRef.current = paint;

  const invalidated = useRef(onInvalidate);
  invalidated.current = onInvalidate;
  // The declarative layers: drawn when their function or their size changes.
  const drawn = useRef(
    new Map<string, { draw: CanvasLayerDraw; generation: string }>()
  );
  const generation = `${key}@${width}x${height}`;
  useLayoutEffect(() => {
    for (const layer of resolveLayers(layers, width, height)) {
      if (!layer.draw) continue;
      const last = drawn.current.get(layer.name);
      if (last?.draw === layer.draw && last.generation === generation) continue;
      drawn.current.set(layer.name, { draw: layer.draw, generation });
      paintRef.current(layer.name, layer.draw);
    }
  });

  useEffect(() => () => clock.dispose(), [clock]);

  useImperativeHandle(ref, () => {
    const move = (name: string, change: (placement: Placement) => void) => {
      if (!scene.place(name, change)) return;
      const entry = scene.get(name);
      if (entry) slots.get(name)?.place(entry.placement);
    };
    return {
      paint: (name, draw) => paintRef.current(name, draw),
      clear: name => paintRef.current(name, null),
      setLayerTransform: (name, { x, y }) =>
        move(name, placement => {
          placement.x = x;
          placement.y = y;
        }),
      setLayerClip: (name, clip) =>
        move(name, placement => {
          placement.clip = clip;
        }),
      setLayerOpacity: (name, opacity) =>
        move(name, placement => {
          placement.opacity = opacity;
        }),
      animateLayer: (name, motion) => {
        const entry = scene.get(name);
        if (!entry?.layer.floating) return;
        const running = motion
          ? { motion, startedAt: performance.now() }
          : null;
        entry.placement.motion = running;
        slots.get(name)?.animate(running);
      },
      presented: () => clock.presented(),
      snapshot: async () => {
        const now = performance.now();
        const base64 = await snapshotLayers(
          scene.all().map(entry => placed(entry, now)),
          live.current.width,
          live.current.height
        );
        if (!base64) return null;
        const scale = PixelRatio.get();
        return {
          dataUrl: `data:image/png;base64,${base64}`,
          width: Math.max(1, Math.round(live.current.width * scale)),
          height: Math.max(1, Math.round(live.current.height * scale)),
        };
      },
    };
  }, [scene, clock, slots]);

  // After the handle above is attached (effects run in order), so the caller
  // can paint through its ref from inside `onInvalidate`, also at mount.
  useLayoutEffect(() => {
    invalidated.current?.({ width, height, pixelRatio: 1 });
  }, [list, width, height]);

  const start = useRef<{ x: number; y: number } | null>(null);

  return (
    <View
      className={className}
      style={{ width, height, overflow: 'hidden' }}
      testID={testID}
      accessible={ariaLabel ? true : undefined}
      accessibilityRole={ariaLabel ? 'image' : undefined}
      accessibilityLabel={ariaLabel}
      {...pointerResponder(
        { onClick, onPointerDown, onPointerMove, onPointerUp },
        start
      )}
    >
      {groupLayers(list, SEPARATE_LAYER_VIEWS).map(group => {
        const first = group[0]!;
        return first.floating || SEPARATE_LAYER_VIEWS ? (
          <OwnLayer
            key={first.name}
            scene={scene}
            layer={first}
            width={width}
            height={height}
            slots={slots}
          />
        ) : (
          <View
            key={first.name}
            pointerEvents='none'
            style={{ position: 'absolute', left: 0, top: 0, width, height }}
          >
            <LayerGroupView
              scene={scene}
              layers={group.map(layer => layer.name)}
              width={width}
              height={height}
              placed
            />
          </View>
        );
      })}
    </View>
  );
});
