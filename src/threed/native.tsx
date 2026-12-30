/// <reference types="nativewind/types" />
/// <reference types="@webgpu/types" />
/**
 * The React Native implementation of ./contract.ts, shared by every native
 * platform: three.js's `WebGPURenderer` drawing into a WebGPU canvas. The
 * canvas comes from `./backend`, chosen by Metro's platform extensions:
 * `react-native-webgpu` on iOS, Android and macOS, and
 * `@sudobility/threejs_windows` on Windows.
 *
 * `WebGPURenderer.render()` runs on the JavaScript thread; there is no
 * worklet path.
 */
import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import { PixelRatio, StyleSheet, View } from 'react-native';
import type { GestureResponderEvent, LayoutChangeEvent } from 'react-native';
import { WebGPURenderer } from 'three/webgpu';

import {
  cancelFrame,
  GPUCanvas,
  requestFrame,
  useCanvasRef,
  useDevice,
} from './backend';
import type { Scene3DHandle, Scene3DProps, Scene3DSize } from './contract';
import { createFrameLoop, fitCamera } from './loop';
import type { FrameLoop } from './loop';

export type * from './contract';

type RendererOptions = NonNullable<
  ConstructorParameters<typeof WebGPURenderer>[0]
>;

/** How far a press may travel and still be a click, in points. */
const CLICK_SLOP = 10;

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
  const canvas = useCanvasRef();
  const { device } = useDevice();
  const [size, setSize] = useState<Scene3DSize>({ width: 0, height: 0 });
  const renderer = useRef<WebGPURenderer | null>(null);
  const loop = useRef<FrameLoop | null>(null);
  const [ready, setReady] = useState(false);

  // Read by the frame, which outlives any one render.
  const latest = useRef({ scene, camera, onFrame, onResize, onReady, size });
  latest.current = { scene, camera, onFrame, onResize, onReady, size };

  // The renderer and the loop, once the device exists and the canvas has
  // been laid out (its context is made at the size it then has).
  const laidOut = size.width > 0 && size.height > 0;
  useEffect(() => {
    if (!device || !laidOut) return;
    const context = canvas.current?.getContext('webgpu');
    if (!context) return;
    const made = new WebGPURenderer({
      antialias: true,
      // The native canvas and context stand in for the DOM's.
      canvas: context.canvas as unknown as RendererOptions['canvas'],
      context: context as unknown as RendererOptions['context'],
      device,
    });
    const frames = createFrameLoop({
      request: requestFrame,
      cancel: cancelFrame,
      draw: (time, delta) => {
        const now = latest.current;
        if (now.size.width <= 0 || now.size.height <= 0) return;
        now.onFrame?.({ time, delta, size: now.size });
        made.render(now.scene, now.camera);
        context.present();
      },
    });
    let disposed = false;
    void made.init().then(() => {
      if (disposed) return;
      renderer.current = made;
      loop.current = frames;
      latest.current.onReady?.(made);
      setReady(true);
    });
    return () => {
      disposed = true;
      frames.stop();
      loop.current = null;
      renderer.current = null;
      setReady(false);
      made.dispose();
    };
  }, [device, canvas, laidOut]);

  // Reported whether or not there is a renderer yet: a caller measures
  // against it (a drag, a layout) before the first frame.
  useEffect(() => {
    if (size.width > 0 && size.height > 0) latest.current.onResize?.(size);
  }, [size]);

  useEffect(() => {
    if (!ready || size.width <= 0 || size.height <= 0) return;
    renderer.current?.setPixelRatio(PixelRatio.get());
    // `false`: the canvas view is laid out by React Native.
    renderer.current?.setSize(size.width, size.height, false);
    loop.current?.invalidate();
  }, [ready, size]);

  useEffect(() => {
    fitCamera(camera, size);
    loop.current?.invalidate();
  }, [ready, scene, camera, size]);

  useEffect(() => {
    loop.current?.setContinuous(frameloop === 'always');
  }, [ready, frameloop]);

  useImperativeHandle(
    ref,
    () => ({ invalidate: () => loop.current?.invalidate() }),
    []
  );

  const onLayout = (event: LayoutChangeEvent) => {
    const { width: w, height: h } = event.nativeEvent.layout;
    setSize(previous =>
      previous.width === w && previous.height === h
        ? previous
        : { width: w, height: h }
    );
  };

  const start = useRef<{ x: number; y: number } | null>(null);
  const interactive = Boolean(
    onClick || onPointerDown || onPointerMove || onPointerUp
  );
  // `locationX/Y` is relative to the view that took the touch. The canvas
  // takes none (`pointerEvents='none'`), so that is this view.
  const at = (event: GestureResponderEvent) => ({
    x: event.nativeEvent.locationX,
    y: event.nativeEvent.locationY,
  });

  return (
    <View
      className={className}
      style={
        width === undefined && height === undefined
          ? styles.fill
          : { width, height }
      }
      testID={testID}
      accessible={ariaLabel ? true : undefined}
      accessibilityRole={ariaLabel ? 'image' : undefined}
      accessibilityLabel={ariaLabel}
      onLayout={onLayout}
      onStartShouldSetResponder={interactive ? () => true : undefined}
      onResponderGrant={
        interactive
          ? event => {
              const point = at(event);
              start.current = point;
              onPointerDown?.(point);
            }
          : undefined
      }
      onResponderMove={
        onPointerMove ? event => onPointerMove(at(event)) : undefined
      }
      onResponderRelease={
        interactive
          ? event => {
              const point = at(event);
              const began = start.current;
              start.current = null;
              onPointerUp?.(point);
              if (
                began &&
                Math.hypot(point.x - began.x, point.y - began.y) <= CLICK_SLOP
              ) {
                onClick?.(point);
              }
            }
          : undefined
      }
      onResponderTerminate={
        interactive
          ? () => {
              start.current = null;
            }
          : undefined
      }
    >
      <View style={StyleSheet.absoluteFill} pointerEvents='none'>
        <GPUCanvas ref={canvas} style={StyleSheet.absoluteFill} />
      </View>
    </View>
  );
});

const styles = StyleSheet.create({ fill: { flex: 1 } });
