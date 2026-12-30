import { PictureRecorder } from '@sudobility/windows_canvas_rn/core';
import { describe, expect, it } from 'vitest';

import type { CanvasContext2D } from '../src/canvas/contract';
import {
  createPresentClock,
  groupLayers,
  interpolate,
  layersKey,
  motionOffset,
  placedAt,
  resolveLayers,
} from '../src/canvas/layers';
import { createScene, placed, unplaced } from '../src/canvas/scene';

// What `music_drawing` draws with (its `DrawingContext2D`, copied: this
// package does not depend on it). The contract's context must be one, so the
// notation renderer takes the context `LayeredCanvas` hands a draw function
// on every platform without an adapter. A member dropped from the contract
// fails this line, naming it.
type NotationContext = {
  readonly canvas: { readonly width: number; readonly height: number };
  fillStyle: string | object;
  strokeStyle: string | object;
  lineWidth: number;
  lineCap: string;
  lineJoin: string;
  font: string;
  globalAlpha: number;
  shadowBlur?: number;
  shadowColor?: string;
  save(): void;
  restore(): void;
  beginPath(): void;
  closePath(): void;
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  bezierCurveTo(
    cp1x: number,
    cp1y: number,
    cp2x: number,
    cp2y: number,
    x: number,
    y: number
  ): void;
  quadraticCurveTo(cpx: number, cpy: number, x: number, y: number): void;
  arc(
    x: number,
    y: number,
    radius: number,
    startAngle: number,
    endAngle: number,
    counterclockwise?: boolean
  ): void;
  rect(x: number, y: number, width: number, height: number): void;
  // Feature-detected by the renderer (mute and solo badges).
  roundRect(
    x: number,
    y: number,
    width: number,
    height: number,
    radii?: number | number[]
  ): void;
  fill(): void;
  stroke(): void;
  fillRect(x: number, y: number, width: number, height: number): void;
  clearRect(x: number, y: number, width: number, height: number): void;
  fillText(text: string, x: number, y: number, maxWidth?: number): void;
  measureText(text: string): {
    readonly width: number;
    readonly actualBoundingBoxAscent?: number;
    readonly actualBoundingBoxDescent?: number;
    readonly fontBoundingBoxAscent?: number;
    readonly fontBoundingBoxDescent?: number;
  };
  translate(x: number, y: number): void;
  scale(x: number, y: number): void;
  setTransform(
    a: number,
    b: number,
    c: number,
    d: number,
    e: number,
    f: number
  ): void;
  getTransform(): {
    readonly a: number;
    readonly b: number;
    readonly c: number;
    readonly d: number;
    readonly e: number;
    readonly f: number;
  };
  setLineDash(segments: number[]): void;
};
export const asNotationContext = (ctx: CanvasContext2D): NotationContext => ctx;

describe('the context, as the notation renderer uses it', () => {
  it('reports its surface and its transform, and reads styles back', () => {
    const recorder = new PictureRecorder(120, 80);
    const ctx = asNotationContext(recorder as unknown as CanvasContext2D);
    expect([ctx.canvas.width, ctx.canvas.height]).toEqual([120, 80]);
    ctx.setTransform(2, 0, 0, 2, 5, 7);
    ctx.translate(1, 1);
    const { a, d, e, f } = ctx.getTransform();
    expect([a, d, e, f]).toEqual([2, 2, 7, 9]);
    // The renderer copies one style to the other and restores a font.
    ctx.fillStyle = '#336699';
    ctx.strokeStyle = ctx.fillStyle;
    expect(ctx.strokeStyle).toBe('#336699');
    ctx.font = 'bold 11px sans-serif';
    expect(ctx.font).toBe('bold 11px sans-serif');
    const metrics = ctx.measureText('Violin');
    expect(metrics.width).toBeGreaterThan(0);
    expect(metrics.actualBoundingBoxAscent).toBeGreaterThan(0);
    expect(metrics.fontBoundingBoxAscent).toBeGreaterThan(0);
  });
});

describe('layer lists', () => {
  it('fills in a layer: a name is a shared layer the size of the canvas', () => {
    const draw = () => undefined;
    expect(
      resolveLayers(
        [
          'base',
          { name: 'lit', draw },
          { name: 'caret', floating: true, width: 2 },
          // Only a floating layer has a size of its own; a name twice is one.
          { name: 'wide', width: 999 },
          'base',
        ],
        300,
        200
      )
    ).toEqual([
      {
        name: 'base',
        floating: false,
        width: 300,
        height: 200,
        draw: undefined,
      },
      { name: 'lit', floating: false, width: 300, height: 200, draw },
      { name: 'caret', floating: true, width: 2, height: 200, draw: undefined },
      {
        name: 'wide',
        floating: false,
        width: 300,
        height: 200,
        draw: undefined,
      },
    ]);
  });

  it('keys the surfaces by name, kind and size, not by the draw function', () => {
    const key = (draw: () => void) =>
      layersKey(resolveLayers([{ name: 'a', draw }, 'b'], 10, 10));
    expect(key(() => undefined)).toBe(key(() => undefined));
    expect(layersKey(resolveLayers(['a', 'b'], 10, 10))).not.toBe(
      layersKey(resolveLayers(['a', 'b'], 11, 10))
    );
  });

  it('groups shared layers between floating ones, keeping the order', () => {
    const layers = resolveLayers(
      ['a', 'b', { name: 'f', floating: true }, 'c'],
      10,
      10
    );
    const names = (groups: { name: string }[][]) =>
      groups.map(group => group.map(layer => layer.name));
    expect(names(groupLayers(layers, false))).toEqual([
      ['a', 'b'],
      ['f'],
      ['c'],
    ]);
    expect(names(groupLayers(layers, true))).toEqual([
      ['a'],
      ['b'],
      ['f'],
      ['c'],
    ]);
  });
});

describe('layer motion', () => {
  it('interpolates between knots and holds outside them', () => {
    const at = [0, 100, 200];
    const xs = [10, 110, 160];
    expect(interpolate(at, xs, -5)).toBe(10);
    expect(interpolate(at, xs, 50)).toBe(60);
    expect(interpolate(at, xs, 150)).toBe(135);
    expect(interpolate(at, xs, 999)).toBe(160);
    expect(interpolate([], [], 3)).toBe(0);
    expect(interpolate([5], [7], 3)).toBe(7);
    // Two knots at one position: a jump, not a division by zero.
    expect(interpolate([0, 0, 10], [1, 5, 15], 0)).toBe(1);
    expect(interpolate([0, 0, 10], [1, 5, 15], 5)).toBe(10);
  });

  it('advances at its rate from where it was started', () => {
    const running = {
      motion: { at: [0, 100], x: [0, 50], y: [0, 10], from: 20, rate: 40 },
      startedAt: 1000,
    };
    expect(motionOffset(running, 1000)).toEqual({ x: 10, y: 2 });
    expect(motionOffset(running, 2000)).toEqual({ x: 30, y: 6 });
    expect(motionOffset(null, 2000)).toEqual({ x: 0, y: 0 });
    // A motion is added to the layer's own offset.
    expect(
      placedAt({ x: 5, y: 100, clip: null, opacity: 1, motion: running }, 2000)
    ).toEqual({ x: 35, y: 106 });
  });
});

describe('the present clock', () => {
  function setup() {
    let now = 0;
    const waiting: (() => void)[] = [];
    let cancelled = 0;
    const clock = createPresentClock({
      now: () => now,
      frame: callback => {
        waiting.push(callback);
        return () => {
          cancelled += 1;
          waiting.splice(waiting.indexOf(callback), 1);
        };
      },
    });
    return {
      clock,
      at: (time: number) => {
        now = time;
      },
      frame: () => waiting.splice(0).forEach(callback => callback()),
      waiting: () => waiting.length,
      cancelled: () => cancelled,
    };
  }

  it('answers with the frame after the platform took every paint', async () => {
    const { clock, at, frame, waiting } = setup();
    at(10);
    clock.painted('base');
    clock.painted('lit');
    const presented = clock.presented();
    clock.handed('base');
    // One layer is still on its way: no frame is asked for yet.
    expect(waiting()).toBe(0);
    at(14);
    clock.handed('lit');
    expect(waiting()).toBe(1);
    at(26);
    frame();
    await expect(presented).resolves.toEqual({
      paintedAt: 10,
      presentedAt: 26,
    });
  });

  it('times a paint nobody waited for, so a later question gets its frame', async () => {
    const { clock, at, frame } = setup();
    at(10);
    clock.painted('lit');
    clock.handed('lit');
    at(26);
    frame();
    at(500);
    await expect(clock.presented()).resolves.toEqual({
      paintedAt: 10,
      presentedAt: 26,
    });
  });

  it('asks for one frame for many paints', () => {
    const { clock, waiting } = setup();
    for (let index = 0; index < 5; index += 1) {
      clock.painted('lit');
      clock.handed('lit');
    }
    void clock.presented();
    void clock.presented();
    expect(waiting()).toBe(1);
  });

  it('lets go of its frame and its waiters when disposed', async () => {
    const { clock, at, cancelled } = setup();
    at(10);
    clock.painted('lit');
    clock.handed('lit');
    const presented = clock.presented();
    at(12);
    clock.dispose();
    expect(cancelled()).toBe(1);
    await expect(presented).resolves.toEqual({
      paintedAt: 10,
      presentedAt: 12,
    });
  });
});

describe('the scene', () => {
  const picture = () => new PictureRecorder(10, 10).finish();

  it('tells the views of a layer, inside the change, and no others', () => {
    const scene = createScene(() => undefined);
    scene.setLayers(resolveLayers(['base', 'lit'], 10, 10));
    const told: string[] = [];
    const stop = scene.subscribe(['lit'], change => told.push(change));
    scene.setPicture('base', picture());
    expect(told).toEqual([]);
    const lit = picture();
    scene.setPicture('lit', lit);
    expect(told).toEqual(['picture']);
    expect(scene.get('lit')!.picture).toBe(lit);
    expect(scene.place('lit', placement => (placement.x = 4))).toBe(true);
    expect(told).toEqual(['picture', 'placement']);
    expect(scene.place('none', () => undefined)).toBe(false);
    stop();
    scene.setPicture('lit', null);
    expect(told).toHaveLength(2);
  });

  it('keeps a layer across a new list and forgets one that left', () => {
    const scene = createScene(() => undefined);
    scene.setLayers(resolveLayers(['base', 'lit'], 10, 10));
    const base = picture();
    scene.setPicture('base', base);
    scene.setLayers(resolveLayers(['over', 'base'], 20, 10));
    expect(scene.all().map(entry => entry.layer.name)).toEqual([
      'over',
      'base',
    ]);
    expect(scene.get('base')!.picture).toBe(base);
    expect(scene.get('base')!.layer.width).toBe(20);
    expect(scene.get('lit')).toBeUndefined();
  });

  it('answers a layer as drawn now, or as a view that is placed by others', () => {
    const scene = createScene(() => undefined);
    scene.setLayers(resolveLayers([{ name: 'caret', floating: true }], 10, 10));
    scene.place('caret', placement => {
      placement.x = 3;
      placement.opacity = 0.5;
      placement.motion = {
        motion: { at: [0, 10], x: [0, 100], from: 0, rate: 10 },
        startedAt: 0,
      };
    });
    const entry = scene.get('caret')!;
    expect(placed(entry, 500)).toMatchObject({ x: 53, y: 0, opacity: 0.5 });
    expect(unplaced(entry)).toMatchObject({ x: 0, y: 0, opacity: 1 });
  });
});
