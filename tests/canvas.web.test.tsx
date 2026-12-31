import { StrictMode, createRef, useCallback, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type {
  CanvasContext2D,
  CanvasHandle,
  CanvasScrollOffset,
  CanvasScrollerHandle,
  CanvasScrollerPointerEvent,
  LayeredCanvasHandle,
} from '../src/canvas/contract';
import { Canvas, CanvasScroller, LayeredCanvas } from '../src/canvas/web';
import { createHost, manualFrames } from './canvas.host';
import type { HostNode } from './canvas.host';

// The web canvases mounted in node: `<canvas>` and `<div>` are stand-ins that
// write down what is drawn on them and hold the styles written to them.

type Call = [string, ...unknown[]];

function fakeCanvas() {
  const calls: Call[] = [];
  const element = {
    style: {} as Record<string, string>,
    calls,
    _width: 300,
    _height: 150,
    get width() {
      return element._width;
    },
    set width(value: number) {
      element._width = value;
      calls.push(['resize']);
    },
    get height() {
      return element._height;
    },
    set height(value: number) {
      element._height = value;
      calls.push(['resize']);
    },
    toDataURL: () => 'data:image/png;base64,AAAA',
    getContext: () => context,
  };
  const context = new Proxy({ canvas: element } as Record<string, unknown>, {
    get(target, name: string) {
      if (name in target) return target[name];
      return (...args: unknown[]) => {
        calls.push([name, ...args]);
      };
    },
    set(target, name: string, value) {
      target[name] = value;
      calls.push([`set ${name}`, value]);
      return true;
    },
  });
  return element;
}

function fakeBox(props: Record<string, any>) {
  return {
    style: { ...(props.style ?? {}) } as Record<string, unknown>,
    scrollLeft: 0,
    scrollTop: 0,
    clientWidth: 400,
    clientHeight: 300,
    captured: [] as number[],
    getBoundingClientRect: () => ({ left: 10, top: 20, width: 0, height: 0 }),
    setPointerCapture(id: number) {
      this.captured.push(id);
    },
    releasePointerCapture(id: number) {
      this.captured = this.captured.filter(other => other !== id);
    },
  };
}

const factory = (type: string, props: Record<string, any>) =>
  type === 'canvas' ? fakeCanvas() : fakeBox(props);

let frames: ReturnType<typeof manualFrames>;
let made: ReturnType<typeof fakeCanvas>[];

beforeEach(() => {
  frames = manualFrames();
  made = [];
  vi.stubGlobal('requestAnimationFrame', frames.request);
  vi.stubGlobal('cancelAnimationFrame', frames.cancel);
  vi.stubGlobal('window', {
    devicePixelRatio: 2,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  });
  vi.stubGlobal('document', {
    createElement: () => {
      const canvas = fakeCanvas();
      made.push(canvas);
      return canvas;
    },
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const names = (calls: Call[]) => calls.map(call => call[0]);
const canvasOf = (host: ReturnType<typeof createHost>, layer: string) =>
  host.all('div').find(node => node.props['data-layer'] === layer)!
    .children[0] as HostNode & ReturnType<typeof fakeCanvas>;
const boxOf = (host: ReturnType<typeof createHost>, layer: string) =>
  host.all('div').find(node => node.props['data-layer'] === layer)!;

const LAYERS = [
  'base',
  'lit',
  { name: 'caret', floating: true, width: 2, height: 50 },
] as const;

function mountLayers(onInvalidate?: () => void) {
  const host = createHost(factory);
  const ref = createRef<LayeredCanvasHandle>();
  let renders = 0;
  function App() {
    renders += 1;
    return (
      <LayeredCanvas
        ref={ref}
        width={200}
        height={100}
        layers={LAYERS}
        onInvalidate={onInvalidate}
        testID='score'
      />
    );
  }
  host.render(<App />);
  return { host, canvas: ref.current!, renders: () => renders };
}

describe('LayeredCanvas on the web', () => {
  it('has its handle attached when it first asks for the layers', () => {
    const ref = createRef<LayeredCanvasHandle>();
    const seen: boolean[] = [];
    const host = createHost(factory);
    host.render(
      <LayeredCanvas
        ref={ref}
        width={200}
        height={100}
        layers={LAYERS}
        onInvalidate={() => seen.push(ref.current !== null)}
      />
    );
    expect(seen).toEqual([true]);
  });

  it('makes one canvas per layer at the screen density, and asks for them', () => {
    const asked: unknown[] = [];
    const host = createHost(factory);
    host.render(
      <LayeredCanvas
        width={200}
        height={100}
        layers={LAYERS}
        onInvalidate={info => asked.push(info)}
      />
    );
    expect(host.all('canvas')).toHaveLength(3);
    expect(canvasOf(host, 'base').width).toBe(400);
    expect(canvasOf(host, 'base').height).toBe(200);
    // A floating layer of its own size.
    expect(canvasOf(host, 'caret').width).toBe(4);
    expect(canvasOf(host, 'caret').height).toBe(100);
    expect(asked).toEqual([{ width: 200, height: 100, pixelRatio: 2 }]);
  });

  it('paints one layer from outside React: the others are not touched and nothing renders', () => {
    const { host, canvas, renders } = mountLayers();
    canvas.paint('base', ctx => ctx.fillRect(0, 0, 200, 100));
    const base = canvasOf(host, 'base');
    const lit = canvasOf(host, 'lit');
    const baseCalls = base.calls.length;
    const commits = host.commits();

    let info: unknown;
    canvas.paint('lit', (ctx, given) => {
      info = given;
      ctx.fillRect(10, 10, 5, 5);
    });
    canvas.paint('lit', ctx => ctx.fillRect(20, 10, 5, 5));

    expect(base.calls.length).toBe(baseCalls);
    // Each paint starts from a cleared layer, scaled for the density.
    expect(lit.calls.slice(-5)).toEqual([
      ['save'],
      ['setTransform', 2, 0, 0, 2, 0, 0],
      ['clearRect', 0, 0, 200, 100],
      ['fillRect', 20, 10, 5, 5],
      ['restore'],
    ]);
    expect(info).toEqual({ width: 200, height: 100, pixelRatio: 2 });
    expect(renders()).toBe(1);
    expect(host.commits()).toBe(commits);
  });

  it('hands the draw function the surface size the context reports', () => {
    const { canvas } = mountLayers();
    let size: unknown;
    canvas.paint('base', ctx => {
      size = [ctx.canvas.width, ctx.canvas.height];
    });
    expect(size).toEqual([400, 200]);
  });

  it('returns from paint only after the drawing ran, so it can hand back a result', () => {
    const { canvas } = mountLayers();
    let result = 0;
    canvas.paint('base', () => {
      result = 42;
    });
    expect(result).toBe(42);
  });

  it('ignores a layer it does not have', () => {
    const { canvas } = mountLayers();
    let ran = false;
    canvas.paint('nope', () => {
      ran = true;
    });
    canvas.setLayerTransform('nope', { x: 1, y: 1 });
    expect(ran).toBe(false);
  });

  it('moves, clips and fades a layer by style, without drawing', () => {
    const { host, canvas, renders } = mountLayers();
    const caret = canvasOf(host, 'caret');
    const drawn = caret.calls.length;
    canvas.setLayerTransform('caret', { x: 30, y: 12 });
    expect(caret.style.transform).toBe('translate(30px, 12px)');
    canvas.setLayerOpacity('caret', 0);
    expect(caret.style.opacity).toBe('0');

    // A clip is the layer's box; the canvas inside is moved back by it.
    canvas.setLayerClip('caret', { x: 20, y: 0, width: 180, height: 100 });
    const box = boxOf(host, 'caret');
    expect(box.style).toMatchObject({
      left: '20px',
      top: '0px',
      width: '180px',
      height: '100px',
    });
    expect(caret.style.transform).toBe('translate(10px, 12px)');
    canvas.setLayerClip('caret', null);
    expect(box.style).toMatchObject({ left: '0px', width: '200px' });
    expect(caret.style.transform).toBe('translate(30px, 12px)');

    expect(caret.calls.length).toBe(drawn);
    expect(renders()).toBe(1);
  });

  it('moves a floating layer along a motion, a frame at a time, until stopped', () => {
    const now = vi.spyOn(performance, 'now').mockReturnValue(1000);
    const { host, canvas, renders } = mountLayers();
    const caret = canvasOf(host, 'caret');
    canvas.setLayerTransform('caret', { x: 0, y: 40 });
    canvas.animateLayer('caret', {
      at: [0, 100, 200],
      x: [10, 110, 160],
      from: 50,
      rate: 100,
    });
    expect(caret.style.transform).toBe('translate(60px, 40px)');
    now.mockReturnValue(1500); // half a second: position 100
    frames.frame();
    expect(caret.style.transform).toBe('translate(110px, 40px)');
    now.mockReturnValue(2000); // position 150, half way along the second span
    frames.frame();
    expect(caret.style.transform).toBe('translate(135px, 40px)');
    expect(frames.waiting()).toBe(1);

    canvas.animateLayer('caret', null);
    frames.frame();
    expect(caret.style.transform).toBe('translate(0px, 40px)');
    expect(frames.waiting()).toBe(0);
    expect(renders()).toBe(1);

    // Only a floating layer moves by itself.
    canvas.animateLayer('base', { at: [0, 1], x: [0, 9], from: 0, rate: 1 });
    expect(frames.waiting()).toBe(0);
    now.mockRestore();
  });

  it('tells when a paint was shown: the next frame', async () => {
    const now = vi.spyOn(performance, 'now').mockReturnValue(100);
    const { canvas } = mountLayers();
    canvas.paint('lit', () => undefined);
    let shown: unknown = null;
    void canvas.presented().then(value => {
      shown = value;
    });
    await Promise.resolve();
    expect(shown).toBeNull();
    now.mockReturnValue(116);
    frames.frame();
    await Promise.resolve();
    expect(shown).toEqual({ paintedAt: 100, presentedAt: 116 });
    // Nothing painted since: the same answer, at once.
    await expect(canvas.presented()).resolves.toEqual({
      paintedAt: 100,
      presentedAt: 116,
    });
    now.mockRestore();
  });

  it('snapshots every layer in order, with its offset, clip and opacity', async () => {
    const { host, canvas } = mountLayers();
    canvas.setLayerTransform('lit', { x: 5, y: 6 });
    canvas.setLayerClip('lit', { x: 50, y: 0, width: 150, height: 100 });
    canvas.setLayerOpacity('caret', 0.5);
    const snapshot = await canvas.snapshot();
    expect(snapshot).toEqual({
      dataUrl: 'data:image/png;base64,AAAA',
      width: 400,
      height: 200,
    });
    const target = made[0]!;
    expect(
      target.calls.filter(call =>
        ['drawImage', 'rect', 'set globalAlpha'].includes(call[0])
      )
    ).toEqual([
      ['set globalAlpha', 1],
      ['drawImage', canvasOf(host, 'base'), 0, 0],
      ['rect', 100, 0, 300, 200],
      ['set globalAlpha', 1],
      ['drawImage', canvasOf(host, 'lit'), 10, 12],
      ['set globalAlpha', 0.5],
      ['drawImage', canvasOf(host, 'caret'), 0, 0],
    ]);
  });

  it('draws a declarative layer at mount and when its function changes, not otherwise', () => {
    const host = createHost(factory);
    const draws: string[] = [];
    let setColor: (color: string) => void = () => undefined;
    let rerender: () => void = () => undefined;
    function Board() {
      const [color, set] = useState('red');
      const [, tick] = useState(0);
      setColor = set;
      rerender = () => tick(count => count + 1);
      const grid = useCallback((ctx: CanvasContext2D) => {
        draws.push('grid');
        ctx.fillRect(0, 0, 9, 9);
      }, []);
      const selection = useCallback(
        (ctx: CanvasContext2D) => {
          draws.push(`selection ${color}`);
          ctx.fillStyle = color;
        },
        [color]
      );
      return (
        <LayeredCanvas
          width={90}
          height={90}
          layers={[
            { name: 'grid', draw: grid },
            { name: 'selection', draw: selection },
          ]}
        />
      );
    }
    host.render(<Board />);
    expect(draws).toEqual(['grid', 'selection red']);
    host.act(() => rerender());
    expect(draws).toEqual(['grid', 'selection red']);
    host.act(() => setColor('blue'));
    expect(draws).toEqual(['grid', 'selection red', 'selection blue']);
  });

  it('leaves a declarative layer drawn when effects run twice (StrictMode)', () => {
    const host = createHost(factory);
    const draw = (ctx: CanvasContext2D) => ctx.fillRect(0, 0, 9, 9);
    host.render(
      <StrictMode>
        <LayeredCanvas
          width={90}
          height={90}
          layers={[{ name: 'grid', draw }]}
        />
      </StrictMode>
    );
    // Writing a canvas's size clears it: nothing may do so after the drawing.
    const names = canvasOf(host, 'grid').calls.map(call => call[0]);
    expect(names.lastIndexOf('fillRect')).toBeGreaterThan(
      names.lastIndexOf('resize')
    );
  });

  it('paints again after a resize, which clears the layers', () => {
    const host = createHost(factory);
    const asked: number[] = [];
    const draws: number[] = [];
    const draw = () => void draws.push(1);
    const render = (width: number) =>
      host.render(
        <LayeredCanvas
          width={width}
          height={100}
          layers={[{ name: 'grid', draw }, 'free']}
          onInvalidate={info => asked.push(info.width)}
        />
      );
    render(200);
    render(200);
    expect([asked, draws.length]).toEqual([[200], 1]);
    render(240);
    expect([asked, draws.length]).toEqual([[200, 240], 2]);
    expect(canvasOf(host, 'free').width).toBe(480);
  });

  it('reports pointer events in canvas coordinates', () => {
    const host = createHost(factory);
    const events: unknown[] = [];
    host.render(
      <LayeredCanvas
        width={200}
        height={100}
        layers={['base']}
        testID='board'
        onClick={event => events.push(['click', event])}
        onPointerMove={event => events.push(['move', event])}
      />
    );
    const root = host.byTestId('board')!;
    const event = {
      clientX: 60,
      clientY: 50,
      currentTarget: {
        // Shown at half size by CSS.
        getBoundingClientRect: () => ({
          left: 10,
          top: 20,
          width: 100,
          height: 50,
        }),
      },
    };
    root.props.onClick(event);
    root.props.onPointerMove(event);
    expect(events).toEqual([
      ['click', { x: 100, y: 60 }],
      ['move', { x: 100, y: 60 }],
    ]);
    expect(root.props.onPointerDown).toBeUndefined();
  });
});

describe('Canvas on the web', () => {
  it('still draws from onDraw, again on redraw, and snapshots', async () => {
    const host = createHost(factory);
    const ref = createRef<CanvasHandle>();
    let draws = 0;
    const onDraw = (ctx: CanvasContext2D) => {
      draws += 1;
      ctx.fillRect(0, 0, 1, 1);
    };
    host.render(<Canvas ref={ref} width={50} height={40} onDraw={onDraw} />);
    const canvas = host.all('canvas')[0] as HostNode &
      ReturnType<typeof fakeCanvas>;
    expect(draws).toBe(1);
    expect([canvas.width, canvas.height]).toEqual([100, 80]);
    ref.current!.redraw();
    expect(draws).toBe(2);
    expect(names(canvas.calls).slice(-5)).toEqual([
      'save',
      'setTransform',
      'clearRect',
      'fillRect',
      'restore',
    ]);
    await expect(ref.current!.snapshot()).resolves.toEqual({
      dataUrl: 'data:image/png;base64,AAAA',
      width: 100,
      height: 80,
    });
  });
});

describe('CanvasScroller on the web', () => {
  function mountScroller(extra: Record<string, unknown> = {}) {
    const host = createHost(factory);
    const ref = createRef<CanvasScrollerHandle>();
    const scrolls: CanvasScrollOffset[] = [];
    const sizes: unknown[] = [];
    let renders = 0;
    function App() {
      renders += 1;
      return (
        <CanvasScroller
          ref={ref}
          contentWidth={2000}
          contentHeight={5000}
          horizontal
          testID='scroller'
          onScroll={offset => scrolls.push(offset)}
          onResize={size => sizes.push(size)}
          {...extra}
        >
          {viewport => (
            <canvas data-width={viewport.width} data-height={viewport.height} />
          )}
        </CanvasScroller>
      );
    }
    host.render(<App />);
    const box = host.byTestId('scroller')! as HostNode &
      ReturnType<typeof fakeBox>;
    return {
      host,
      box,
      scroller: ref.current!,
      scrolls,
      sizes,
      renders: () => renders,
    };
  }

  it('measures the viewport and hands it to what it pins', () => {
    const { host, box, scroller, sizes } = mountScroller();
    expect(sizes).toEqual([{ width: 400, height: 300 }]);
    expect(scroller.viewport()).toEqual({ width: 400, height: 300 });
    expect(host.all('canvas')[0]!.props).toMatchObject({
      'data-width': 400,
      'data-height': 300,
    });
    // The spacer is the content's size; what is pinned is in a sticky
    // anchor of no size that takes no pointer.
    const spacer = box.children[0]!;
    expect(spacer.props.style).toMatchObject({ width: 2000, height: 5000 });
    expect(spacer.children[0]!.props.style).toMatchObject({
      position: 'sticky',
      width: 0,
      height: 0,
      pointerEvents: 'none',
    });
  });

  it('scrolls from code and reports before returning, once', () => {
    const { box, scroller, scrolls, renders } = mountScroller();
    scroller.scrollTo({ top: 120 });
    expect(box.scrollTop).toBe(120);
    expect(scrolls).toEqual([{ left: 0, top: 120 }]);
    // The browser's own event for the same move.
    box.props.onScroll();
    expect(scrolls).toHaveLength(1);
    // The user scrolls.
    box.scrollLeft = 40;
    box.props.onScroll();
    expect(scrolls).toEqual([
      { left: 0, top: 120 },
      { left: 40, top: 120 },
    ]);
    expect(scroller.offset()).toEqual({ left: 40, top: 120 });
    // An axis left out is not moved.
    scroller.scrollTo({ left: 7 });
    expect([box.scrollLeft, box.scrollTop]).toEqual([7, 120]);
    expect(renders()).toBe(1);
  });

  it('reports the pointer in viewport and content coordinates, with its keys', () => {
    const events: [string, CanvasScrollerPointerEvent][] = [];
    const { box } = mountScroller({
      onClick: (event: CanvasScrollerPointerEvent) =>
        events.push(['click', event]),
      onLongPress: (event: CanvasScrollerPointerEvent) =>
        events.push(['long', event]),
      onPointerDown: (event: CanvasScrollerPointerEvent) =>
        events.push(['down', event]),
      onPointerMove: (event: CanvasScrollerPointerEvent) =>
        events.push(['move', event]),
      onPointerUp: (event: CanvasScrollerPointerEvent) =>
        events.push(['up', event]),
    });
    box.scrollLeft = 100;
    box.scrollTop = 1000;
    const spacer = box.children[0]!;
    let prevented = false;
    const event = {
      clientX: 60,
      clientY: 80,
      button: 2,
      pointerId: 7,
      shiftKey: true,
      altKey: false,
      metaKey: false,
      ctrlKey: false,
      currentTarget: box,
      preventDefault: () => {
        prevented = true;
      },
    };
    spacer.props.onClick(event);
    expect(events[0]).toEqual([
      'click',
      {
        x: 50,
        y: 60,
        contentX: 150,
        contentY: 1060,
        pageX: 60,
        pageY: 80,
        button: 2,
        shiftKey: true,
        altKey: false,
        metaKey: false,
        ctrlKey: false,
      },
    ]);
    spacer.props.onContextMenu(event);
    expect(events[1]![0]).toBe('long');
    expect(prevented).toBe(true);

    // The pointer is kept while it is down, so a drag goes on outside.
    spacer.props.onPointerDown(event);
    expect(box.captured).toEqual([7]);
    spacer.props.onPointerMove(event);
    spacer.props.onPointerUp(event);
    expect(box.captured).toEqual([]);
    expect(events.map(entry => entry[0])).toEqual([
      'click',
      'long',
      'down',
      'move',
      'up',
    ]);
  });
});
