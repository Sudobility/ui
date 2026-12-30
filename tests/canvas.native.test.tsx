import { createRequire } from 'node:module';

import { createRef, useCallback, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type {
  CanvasContext2D,
  CanvasHandle,
  CanvasScrollOffset,
  CanvasScrollerHandle,
  CanvasScrollerPointerEvent,
  LayeredCanvasHandle,
} from '../src/canvas/contract';
import { createHost, manualFrames } from './canvas.host';
import type { HostNode } from './canvas.host';
import { animations, rnFactory } from './canvas.rn';

// The React Native canvases on the Skia back end, mounted in node: React
// Native is a stand-in, Skia is its WebAssembly build, and the pictures the
// back end hands to its views are drawn on a surface and read back.

vi.mock('react-native', () => import('./canvas.rn'));
vi.mock('@shopify/react-native-skia', async () => {
  const { Component, createElement } = await import('react');
  const load = createRequire(import.meta.url);
  const init = load(
    'canvaskit-wasm/bin/full/canvaskit'
  ) as () => Promise<unknown>;
  const { JsiSkApi } = load(
    '@shopify/react-native-skia/lib/commonjs/skia/web'
  ) as { JsiSkApi: (canvasKit: unknown) => unknown };
  let nextId = 1;
  class SkiaPictureView extends Component<Record<string, unknown>> {
    nativeId = nextId++;
    render() {
      return createElement('SkiaPictureView', {
        ...this.props,
        nativeID: this.nativeId,
      });
    }
  }
  return {
    Skia: JsiSkApi(await init()),
    SkiaPictureView,
    Canvas: 'SkiaCanvas',
    Picture: 'SkiaPicture',
  };
});

const { Skia } = (await import('@shopify/react-native-skia')) as unknown as {
  Skia: any;
};
const { Canvas, CanvasScroller, LayeredCanvas } =
  await import('../src/canvas/native');

let frames: ReturnType<typeof manualFrames>;
/** What Skia's views were given: nativeId → picture, and the redraws asked. */
let shown: Map<number, unknown>;
let redraws: number[];

beforeEach(() => {
  frames = manualFrames();
  shown = new Map();
  redraws = [];
  animations.length = 0;
  vi.stubGlobal('requestAnimationFrame', frames.request);
  vi.stubGlobal('cancelAnimationFrame', frames.cancel);
  vi.stubGlobal('SkiaViewApi', {
    setJsiProperty: (id: number, name: string, value: unknown) => {
      if (name === 'picture') shown.set(id, value);
    },
    requestRedraw: (id: number) => {
      redraws.push(id);
    },
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const RED = [255, 0, 0, 255];
const BLUE = [0, 0, 255, 255];

/** Draws what a Skia view holds and answers `[r, g, b, a]` at a point. */
function pixelsOf(view: HostNode, width = 100, height = 100) {
  const picture = shown.get(view.props.nativeID as number);
  const surface = Skia.Surface.Make(width, height);
  if (picture) surface.getCanvas().drawPicture(picture);
  surface.flush();
  const pixels = surface.makeImageSnapshot().readPixels(0, 0, {
    width,
    height,
    colorType: 4, // RGBA_8888
    alphaType: 3, // Unpremul
  }) as Uint8Array;
  return (x: number, y: number) =>
    Array.from(pixels.slice((y * width + x) * 4, (y * width + x) * 4 + 4));
}

const LAYERS = [
  'base',
  'lit',
  { name: 'caret', floating: true, width: 2, height: 50 },
] as const;

function mountLayers() {
  const host = createHost(rnFactory);
  const ref = createRef<LayeredCanvasHandle>();
  let renders = 0;
  function App() {
    renders += 1;
    return <LayeredCanvas ref={ref} width={100} height={100} layers={LAYERS} />;
  }
  host.render(<App />);
  const [shared, caret] = host.all('SkiaPictureView');
  return {
    host,
    canvas: ref.current!,
    shared: shared!,
    caret: caret!,
    renders: () => renders,
  };
}

const fill =
  (color: string, x: number, y: number, w: number, h: number) =>
  (ctx: CanvasContext2D) => {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, w, h);
  };

describe('LayeredCanvas on Skia', () => {
  it('has its handle attached when it first asks for the layers', () => {
    const ref = createRef<LayeredCanvasHandle>();
    const seen: boolean[] = [];
    const host = createHost(rnFactory);
    host.render(
      <LayeredCanvas
        ref={ref}
        width={100}
        height={100}
        layers={LAYERS}
        onInvalidate={() => seen.push(ref.current !== null)}
      />
    );
    expect(seen).toEqual([true]);
  });

  it('shows shared layers in one view and a floating layer in its own', () => {
    const { host, caret } = mountLayers();
    expect(host.all('SkiaPictureView')).toHaveLength(2);
    expect(caret.props.style).toEqual({ width: 2, height: 50 });
    // The floating layer sits in a clip, a mover and an animated view.
    expect(caret.parent!.type).toBe('AnimatedView');
    expect(caret.parent!.parent!.parent!.props.style).toMatchObject({
      overflow: 'hidden',
      width: 100,
      height: 100,
    });
  });

  it('paints from outside React, in order, keeping the layer under it', () => {
    const { host, canvas, shared, renders } = mountLayers();
    const commits = host.commits();
    let info: unknown;
    canvas.paint('base', (ctx, given) => {
      info = given;
      fill('red', 0, 0, 100, 100)(ctx);
    });
    expect(info).toEqual({ width: 100, height: 100, pixelRatio: 1 });
    expect(pixelsOf(shared)(50, 50)).toEqual(RED);

    canvas.paint('lit', fill('blue', 40, 40, 20, 20));
    let at = pixelsOf(shared);
    expect(at(50, 50)).toEqual(BLUE);
    expect(at(10, 10)).toEqual(RED);

    // The overlay again, elsewhere: its old drawing is gone, the base is not.
    canvas.paint('lit', fill('blue', 0, 0, 10, 10));
    at = pixelsOf(shared);
    expect(at(50, 50)).toEqual(RED);
    expect(at(5, 5)).toEqual(BLUE);

    canvas.clear('lit');
    expect(pixelsOf(shared)(5, 5)).toEqual(RED);

    expect(renders()).toBe(1);
    expect(host.commits()).toBe(commits);
    // Each paint asked the view for a frame.
    expect(redraws.length).toBeGreaterThanOrEqual(4);
  });

  it('moves, clips and fades a shared layer by compositing, not by drawing', () => {
    const { canvas, shared } = mountLayers();
    canvas.paint('base', fill('red', 0, 0, 100, 100));
    let lit = 0;
    canvas.paint('lit', ctx => {
      lit += 1;
      fill('blue', 0, 0, 20, 20)(ctx);
    });
    canvas.setLayerTransform('lit', { x: 60, y: 60 });
    let at = pixelsOf(shared);
    expect(at(10, 10)).toEqual(RED);
    expect(at(70, 70)).toEqual(BLUE);

    canvas.setLayerClip('lit', { x: 70, y: 0, width: 30, height: 100 });
    at = pixelsOf(shared);
    expect(at(65, 65)).toEqual(RED);
    expect(at(75, 75)).toEqual(BLUE);

    canvas.setLayerClip('lit', null);
    canvas.setLayerOpacity('lit', 0);
    expect(pixelsOf(shared)(70, 70)).toEqual(RED);
    canvas.setLayerOpacity('lit', 0.5);
    const [r, , b] = pixelsOf(shared)(70, 70);
    expect(r).toBeGreaterThan(100);
    expect(b).toBeGreaterThan(100);
    expect(lit).toBe(1);
  });

  it("keeps a layer's clearRect to that layer", () => {
    const { canvas, shared } = mountLayers();
    canvas.paint('base', fill('red', 0, 0, 100, 100));
    canvas.paint('lit', ctx => {
      fill('blue', 0, 0, 100, 100)(ctx);
      ctx.clearRect(0, 0, 50, 100);
    });
    const at = pixelsOf(shared);
    expect(at(25, 50)).toEqual(RED);
    expect(at(75, 50)).toEqual(BLUE);
  });

  it('places a floating layer with native props, and draws it in its own view', () => {
    const { canvas, shared, caret, renders } = mountLayers();
    canvas.paint('base', fill('red', 0, 0, 100, 100));
    canvas.paint('caret', fill('blue', 0, 0, 2, 50));
    expect(pixelsOf(caret, 2, 50)(1, 25)).toEqual(BLUE);
    // Not in the shared view.
    expect(pixelsOf(shared)(1, 25)).toEqual(RED);

    const before = shown.get(caret.props.nativeID);
    const mover = caret.parent!.parent!;
    const clip = mover.parent!;
    canvas.setLayerTransform('caret', { x: 30, y: 10 });
    canvas.setLayerOpacity('caret', 0);
    expect(mover.native).toEqual({
      opacity: 0,
      transform: [{ translateX: 30 }, { translateY: 10 }],
    });
    canvas.setLayerClip('caret', { x: 20, y: 0, width: 80, height: 100 });
    expect(clip.native).toEqual({ left: 20, top: 0, width: 80, height: 100 });
    expect(mover.native.transform).toEqual([
      { translateX: 10 },
      { translateY: 10 },
    ]);
    // Moving it handed Skia nothing new.
    expect(shown.get(caret.props.nativeID)).toBe(before);
    expect(renders()).toBe(1);
  });

  it('runs a motion on the native driver; only the layer itself renders', () => {
    const now = vi.spyOn(performance, 'now').mockReturnValue(1000);
    const { host, canvas, caret, renders } = mountLayers();
    host.act(() =>
      canvas.animateLayer('caret', {
        at: [0, 100, 200],
        x: [10, 110, 160],
        from: 50,
        rate: 100,
      })
    );
    expect(renders()).toBe(1);
    expect(animations).toHaveLength(1);
    expect(animations[0]!.value.value).toBe(50);
    expect(animations[0]!.config).toMatchObject({
      toValue: 50 + 100 * 30,
      duration: 30000,
      useNativeDriver: true,
    });
    expect(caret.parent!.props.style.transform).toEqual([
      {
        translateX: {
          interpolated: {
            inputRange: [0, 100, 200],
            outputRange: [10, 110, 160],
            extrapolate: 'clamp',
          },
        },
      },
      { translateY: 0 },
    ]);
    host.act(() => canvas.animateLayer('caret', null));
    expect(caret.parent!.props.style.transform).toEqual([
      { translateX: 0 },
      { translateY: 0 },
    ]);
    now.mockRestore();
  });

  it('tells when a paint was shown: the frame after Skia took it', async () => {
    const now = vi.spyOn(performance, 'now').mockReturnValue(100);
    const { canvas } = mountLayers();
    frames.frame();
    frames.frame();
    frames.frame();
    canvas.paint('lit', () => undefined);
    let presented: unknown = null;
    void canvas.presented().then(value => {
      presented = value;
    });
    await Promise.resolve();
    expect(presented).toBeNull();
    now.mockReturnValue(117);
    frames.frame();
    await Promise.resolve();
    expect(presented).toEqual({ paintedAt: 100, presentedAt: 117 });
    now.mockRestore();
  });

  it('sends a new view its picture again for two frames', () => {
    const { canvas, shared } = mountLayers();
    canvas.paint('base', fill('red', 0, 0, 100, 100));
    const sent = redraws.filter(id => id === shared.props.nativeID).length;
    frames.frame();
    frames.frame();
    frames.frame();
    expect(redraws.filter(id => id === shared.props.nativeID).length).toBe(
      sent + 2
    );
    expect(frames.waiting()).toBe(0);
  });

  it('snapshots every layer, the floating one where it is', async () => {
    const { canvas } = mountLayers();
    canvas.paint('base', fill('red', 0, 0, 100, 100));
    canvas.paint('caret', fill('blue', 0, 0, 2, 50));
    canvas.setLayerTransform('caret', { x: 30, y: 10 });
    const snapshot = await canvas.snapshot();
    expect(snapshot).toMatchObject({ width: 200, height: 200 });
    const encoded = snapshot!.dataUrl.replace('data:image/png;base64,', '');
    const image = Skia.Image.MakeImageFromEncoded(
      Skia.Data.fromBase64(encoded)
    );
    const pixels = image.readPixels(0, 0, {
      width: 200,
      height: 200,
      colorType: 4,
      alphaType: 3,
    }) as Uint8Array;
    const at = (x: number, y: number) =>
      Array.from(pixels.slice((y * 200 + x) * 4, (y * 200 + x) * 4 + 4));
    // At twice the size: the caret covers x 60–64, y 20–120.
    expect(at(62, 60)).toEqual(BLUE);
    expect(at(70, 60)).toEqual(RED);
    expect(at(62, 130)).toEqual(RED);
  });

  it('draws a declarative layer at mount and when its function changes', () => {
    const host = createHost(rnFactory);
    const draws: string[] = [];
    let setColor: (color: string) => void = () => undefined;
    function Board() {
      const [color, set] = useState('red');
      setColor = set;
      const grid = useCallback((ctx: CanvasContext2D) => {
        draws.push('grid');
        fill('red', 0, 0, 100, 100)(ctx);
      }, []);
      const selection = useCallback(
        (ctx: CanvasContext2D) => {
          draws.push(`selection ${color}`);
          fill(color, 0, 0, 10, 10)(ctx);
        },
        [color]
      );
      return (
        <LayeredCanvas
          width={100}
          height={100}
          layers={[
            { name: 'grid', draw: grid },
            { name: 'selection', draw: selection },
          ]}
        />
      );
    }
    host.render(<Board />);
    const view = host.all('SkiaPictureView')[0]!;
    expect(draws).toEqual(['grid', 'selection red']);
    expect(pixelsOf(view)(5, 5)).toEqual(RED);
    host.act(() => setColor('blue'));
    expect(draws).toEqual(['grid', 'selection red', 'selection blue']);
    expect(pixelsOf(view)(5, 5)).toEqual(BLUE);
    expect(pixelsOf(view)(50, 50)).toEqual(RED);
  });

  it('reports presses through the responder, in canvas coordinates', () => {
    const host = createHost(rnFactory);
    const events: unknown[] = [];
    host.render(
      <LayeredCanvas
        width={100}
        height={100}
        layers={['base']}
        testID='board'
        onClick={event => events.push(['click', event])}
        onPointerDown={event => events.push(['down', event])}
      />
    );
    const root = host.byTestId('board')!;
    const touch = (x: number, y: number) => ({
      nativeEvent: { locationX: x, locationY: y },
    });
    expect(root.props.onStartShouldSetResponder()).toBe(true);
    root.props.onResponderGrant(touch(10, 20));
    root.props.onResponderRelease(touch(12, 21));
    root.props.onResponderGrant(touch(10, 20));
    root.props.onResponderRelease(touch(60, 21));
    expect(events).toEqual([
      ['down', { x: 10, y: 20 }],
      ['click', { x: 12, y: 21 }],
      ['down', { x: 10, y: 20 }],
    ]);
  });
});

describe('Canvas on Skia', () => {
  it('still records onDraw in render and again on redraw', () => {
    const host = createHost(rnFactory);
    const ref = createRef<CanvasHandle>();
    let draws = 0;
    const onDraw = (ctx: CanvasContext2D) => {
      draws += 1;
      ctx.fillRect(0, 0, 1, 1);
    };
    host.render(<Canvas ref={ref} width={50} height={40} onDraw={onDraw} />);
    expect(draws).toBe(1);
    expect(host.all('SkiaCanvas')).toHaveLength(1);
    host.act(() => ref.current!.redraw());
    expect(draws).toBe(2);
  });
});

describe('CanvasScroller on React Native', () => {
  function mountScroller(extra: Record<string, unknown> = {}) {
    const host = createHost(rnFactory);
    const ref = createRef<CanvasScrollerHandle>();
    const scrolls: CanvasScrollOffset[] = [];
    host.render(
      <CanvasScroller
        ref={ref}
        contentWidth={2000}
        contentHeight={5000}
        horizontal
        testID='scroller'
        onScroll={offset => scrolls.push(offset)}
        {...extra}
      >
        {viewport => <View testID='pinned' style={viewport} />}
      </CanvasScroller>
    );
    const root = host.byTestId('scroller')!;
    const layout = () =>
      host.act(() =>
        root.props.onLayout({
          nativeEvent: { layout: { width: 400, height: 300 } },
        })
      );
    const [vertical, sideways] = host.all('ScrollView');
    return {
      host,
      root,
      layout,
      vertical: vertical!,
      sideways: sideways!,
      scroller: ref.current!,
      scrolls,
    };
  }
  const View = 'View' as unknown as (props: {
    testID: string;
    style: object;
  }) => null;

  it('pins its children under the scroll views once it is measured', () => {
    const { host, layout, scroller } = mountScroller();
    expect(host.byTestId('pinned')).toBeNull();
    expect(scroller.viewport()).toBeNull();
    layout();
    expect(host.byTestId('pinned')!.props.style).toEqual({
      width: 400,
      height: 300,
    });
    expect(host.byTestId('pinned')!.parent!.props.pointerEvents).toBe('none');
    expect(scroller.viewport()).toEqual({ width: 400, height: 300 });
  });

  it('scrolls from code and reports before returning, clamped, once', () => {
    const { layout, vertical, sideways, scroller, scrolls } = mountScroller();
    layout();
    vertical.props.onContentSizeChange(2000, 5000);
    sideways.props.onContentSizeChange(2000, 5000);
    scroller.scrollTo({ top: 120 });
    expect(vertical.scrolled).toEqual([{ y: 120, animated: false }]);
    expect(sideways.scrolled).toEqual([]);
    expect(scrolls).toEqual([{ left: 0, top: 120 }]);
    // The scroll view's own event for the same move.
    vertical.props.onScroll({ nativeEvent: { contentOffset: { y: 120 } } });
    expect(scrolls).toHaveLength(1);
    // The user scrolls sideways.
    sideways.props.onScroll({ nativeEvent: { contentOffset: { x: 40 } } });
    expect(scroller.offset()).toEqual({ left: 40, top: 120 });
    // Past the end: reported where the scroll view will stop.
    scroller.scrollTo({ top: 99999 });
    expect(scrolls.at(-1)).toEqual({ left: 40, top: 4700 });
  });

  it('tells a tap from a scroll and from a held press, without taking the touch', () => {
    const events: [string, CanvasScrollerPointerEvent][] = [];
    const { host, layout, sideways } = mountScroller({
      onClick: (event: CanvasScrollerPointerEvent) =>
        events.push(['click', event]),
      onLongPress: (event: CanvasScrollerPointerEvent) =>
        events.push(['long', event]),
    });
    layout();
    sideways.props.onScroll({ nativeEvent: { contentOffset: { x: 100 } } });
    const spacer = host.all('ScrollView')[1]!.children[0]!;
    expect(spacer.props.onStartShouldSetResponder).toBeUndefined();
    const touch = (pageX: number, pageY: number) => ({
      nativeEvent: { locationX: 150, locationY: 60, pageX, pageY },
    });
    const clock = vi.spyOn(Date, 'now').mockReturnValue(0);
    spacer.props.onTouchStart(touch(50, 60));
    clock.mockReturnValue(100);
    spacer.props.onTouchEnd(touch(52, 61));
    expect(events).toEqual([
      [
        'click',
        {
          x: 50,
          y: 60,
          contentX: 150,
          contentY: 60,
          pageX: 52,
          pageY: 61,
          button: 0,
          shiftKey: false,
          altKey: false,
          metaKey: false,
          ctrlKey: false,
        },
      ],
    ]);
    // A drag is a scroll.
    spacer.props.onTouchStart(touch(50, 60));
    spacer.props.onTouchEnd(touch(50, 160));
    expect(events).toHaveLength(1);
    // Held in place.
    clock.mockReturnValue(1000);
    spacer.props.onTouchStart(touch(50, 60));
    clock.mockReturnValue(1700);
    spacer.props.onTouchEnd(touch(50, 60));
    expect(events.map(entry => entry[0])).toEqual(['click', 'long']);
    clock.mockRestore();
  });
});
