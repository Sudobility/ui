import { createRef } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { decodePicture } from '@sudobility/windows_canvas_rn/core';
import type { Picture } from '@sudobility/windows_canvas_rn/core';

import type {
  CanvasContext2D,
  CanvasScrollerPointerEvent,
  LayeredCanvasHandle,
} from '../src/canvas/contract';
import { createHost, manualFrames } from './canvas.host';
import { animations, rnFactory } from './canvas.rn';

// The React Native canvases on the Windows back end, mounted in node. The
// native view is a stand-in that keeps the picture it is given; Direct2D
// itself cannot run here.

vi.mock('react-native', async () => ({
  ...(await import('./canvas.rn')),
  Platform: { OS: 'windows' },
}));
vi.mock('@sudobility/windows_canvas_rn', async () => {
  const { createElement, memo } = await import('react');
  const { approximateMeasurer } =
    await import('@sudobility/windows_canvas_rn/core');
  return {
    // Memoised on its props, as the real one is.
    CanvasPicture: memo(function CanvasPicture(props: object) {
      pictureRenders.count += 1;
      return createElement('CanvasPicture', props);
    }),
    defaultTextMeasurer: () => approximateMeasurer,
  };
});
vi.mock('../src/canvas/backend', () => import('../src/canvas/backend.windows'));

const pictureRenders = { count: 0 };

const { CanvasScroller, LayeredCanvas } = await import('../src/canvas/native');

let frames: ReturnType<typeof manualFrames>;

beforeEach(() => {
  frames = manualFrames();
  animations.length = 0;
  pictureRenders.count = 0;
  vi.stubGlobal('requestAnimationFrame', frames.request);
  vi.stubGlobal('cancelAnimationFrame', frames.cancel);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const fill =
  (color: string, x: number, y: number, w: number, h: number) =>
  (ctx: CanvasContext2D) => {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, w, h);
  };

const opsOf = (picture: Picture | null) =>
  picture ? decodePicture(picture).map(op => op.op) : [];

function mountLayers() {
  const host = createHost(rnFactory);
  const ref = createRef<LayeredCanvasHandle>();
  let renders = 0;
  function App() {
    renders += 1;
    return (
      <LayeredCanvas
        ref={ref}
        width={100}
        height={100}
        layers={['base', 'lit', { name: 'caret', floating: true, width: 2 }]}
      />
    );
  }
  host.render(<App />);
  const [base, lit, caret] = host.all('CanvasPicture');
  return {
    host,
    canvas: ref.current!,
    base: base!,
    lit: lit!,
    caret: caret!,
    renders: () => renders,
  };
}

describe('LayeredCanvas on Windows', () => {
  it('stacks one picture view per layer, in order', () => {
    const { host, base, caret } = mountLayers();
    expect(host.all('CanvasPicture')).toHaveLength(3);
    expect(base.props.style).toEqual({ width: 100, height: 100 });
    expect(caret.props.style).toEqual({ width: 2, height: 100 });
    expect(base.props.picture).toBeNull();
  });

  it('paints one layer: only its view is given a picture, and the canvas does not render', () => {
    const { host, canvas, base, lit, renders } = mountLayers();
    host.act(() => canvas.paint('base', fill('red', 0, 0, 100, 100)));
    const kept = base.props.picture as Picture;
    expect(opsOf(kept)).toEqual(['Fill']);
    const drawn = pictureRenders.count;

    host.act(() => canvas.paint('lit', fill('blue', 40, 40, 20, 20)));
    host.act(() => canvas.paint('lit', fill('blue', 0, 0, 10, 10)));
    // The same object: the memoised native view is not drawn again.
    expect(base.props.picture).toBe(kept);
    expect(pictureRenders.count).toBe(drawn + 2);
    expect(opsOf(lit.props.picture)).toEqual(['Fill']);
    expect(renders()).toBe(1);

    host.act(() => canvas.clear('lit'));
    expect(lit.props.picture).toBeNull();
  });

  it('moves, clips and fades any layer with native props, without a picture', () => {
    const { canvas, lit, renders } = mountLayers();
    const mover = lit.parent!.parent!;
    const clip = mover.parent!;
    const drawn = pictureRenders.count;
    canvas.setLayerTransform('lit', { x: 60, y: 5 });
    canvas.setLayerOpacity('lit', 0.5);
    canvas.setLayerClip('lit', { x: 50, y: 0, width: 50, height: 100 });
    expect(clip.native).toEqual({ left: 50, top: 0, width: 50, height: 100 });
    expect(mover.native).toEqual({
      opacity: 0.5,
      transform: [{ translateX: 10 }, { translateY: 5 }],
    });
    expect(pictureRenders.count).toBe(drawn);
    expect(renders()).toBe(1);
  });

  it('runs a motion from JavaScript, as the compositor refuses the native one', () => {
    const { host, canvas } = mountLayers();
    host.act(() =>
      canvas.animateLayer('caret', {
        at: [0, 10],
        x: [0, 90],
        from: 0,
        rate: 5,
      })
    );
    expect(animations[0]!.config).toMatchObject({ useNativeDriver: false });
  });

  it('tells when a paint was shown: the frame after its view committed', async () => {
    const now = vi.spyOn(performance, 'now').mockReturnValue(100);
    const { host, canvas } = mountLayers();
    frames.frame();
    canvas.paint('lit', fill('blue', 0, 0, 1, 1));
    let presented: unknown = null;
    void canvas.presented().then(value => {
      presented = value;
    });
    // Not committed yet: no frame is waited for.
    expect(frames.waiting()).toBe(0);
    now.mockReturnValue(108);
    host.act(() => undefined);
    expect(frames.waiting()).toBe(1);
    now.mockReturnValue(125);
    frames.frame();
    await Promise.resolve();
    expect(presented).toEqual({ paintedAt: 100, presentedAt: 125 });
    now.mockRestore();
  });

  it('has no pixels to snapshot', async () => {
    const { canvas } = mountLayers();
    canvas.paint('base', fill('red', 0, 0, 100, 100));
    await expect(canvas.snapshot()).resolves.toBeNull();
  });
});

describe('CanvasScroller on Windows', () => {
  it('takes presses from a mouse surface', () => {
    const host = createHost(rnFactory);
    const events: [string, CanvasScrollerPointerEvent][] = [];
    host.render(
      <CanvasScroller
        contentWidth={0}
        contentHeight={5000}
        onClick={event => events.push(['click', event])}
        onLongPress={event => events.push(['long', event])}
      />
    );
    const surface = host.all('Pressable')[0]!;
    const press = {
      nativeEvent: { locationX: 30, locationY: 400, pageX: 31, pageY: 90 },
    };
    surface.props.onPress(press);
    surface.props.onLongPress(press);
    expect(events.map(entry => entry[0])).toEqual(['click', 'long']);
    expect(events[0]![1]).toMatchObject({ x: 30, y: 400, contentY: 400 });
    // Vertical only: no sideways scroll view.
    expect(host.all('ScrollView')).toHaveLength(1);
  });
});
