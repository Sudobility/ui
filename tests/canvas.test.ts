import { PictureRecorder } from '@sudobility/windows_canvas_rn/core';
import { describe, expect, it } from 'vitest';

import type { CanvasContext2D } from '../src/canvas/contract';
import { createSkiaFonts, familyNames } from '../src/canvas/fonts';
import {
  imageSources,
  invert,
  multiply,
  replayPicture,
  unpackColor,
} from '../src/canvas/replay';
import type { SkiaApi } from '../src/canvas/replay';
import type { PlacedPicture } from '../src/canvas/scene';
import { createSkiaLayers } from '../src/canvas/skia-layers';

// The recorder must have every member of the contract's context: this line
// fails to compile, naming the member, if one goes missing.
type Absent = Exclude<keyof CanvasContext2D, keyof PictureRecorder>;
export type NoneAbsent = [Absent] extends [never] ? true : never;
const noneAbsent: NoneAbsent = true;
void noneAbsent;

type Call = [string, ...unknown[]];

/** A stand-in for Skia that writes down what it is asked to do. */
function fakeSkia() {
  const calls: Call[] = [];
  const tagged = (kind: string, fields: object = {}) => ({ kind, ...fields });
  const path = () => {
    const segments: Call[] = [];
    const self = {
      kind: 'path',
      segments,
      fillType: 0,
      moveTo: (...a: number[]) => void segments.push(['M', ...a]),
      lineTo: (...a: number[]) => void segments.push(['L', ...a]),
      quadTo: (...a: number[]) => void segments.push(['Q', ...a]),
      cubicTo: (...a: number[]) => void segments.push(['C', ...a]),
      close: () => void segments.push(['Z']),
      setFillType: (rule: number) => {
        self.fillType = rule;
      },
    };
    return self;
  };
  const paint = () => {
    const self: Record<string, unknown> = { kind: 'paint' };
    for (const setter of [
      'AntiAlias',
      'BlendMode',
      'Color',
      'Shader',
      'Alphaf',
      'Style',
      'StrokeWidth',
      'StrokeCap',
      'StrokeJoin',
      'StrokeMiter',
      'PathEffect',
      'ImageFilter',
    ]) {
      self[`set${setter}`] = (value: unknown) => {
        self[setter] = value;
      };
    }
    return self;
  };
  const font = (family: string, size: number) => ({
    kind: 'font',
    family,
    size,
    setSubpixel: () => undefined,
    setLinearMetrics: () => undefined,
    // A Latin font: no glyph (0) for anything outside it.
    getGlyphIDs: (text: string) =>
      Array.from(text).map(character =>
        character.codePointAt(0)! < 0x2000 ? 1 : 0
      ),
    // Every character is half the size wide.
    getTextWidth: (text: string) => (Array.from(text).length * size) / 2,
    measureText: (text: string) => ({
      x: 1,
      y: -size * 0.7,
      width: (Array.from(text).length * size) / 2 - 2,
      height: size * 0.9,
    }),
    getMetrics: () => ({
      ascent: -size * 0.9,
      descent: size * 0.3,
      leading: 0,
    }),
  });
  const families = ['Menlo', 'Helvetica'];
  const skia = {
    Paint: paint,
    Path: { Make: path },
    Point: (x: number, y: number) => ({ x, y }),
    XYWHRect: (x: number, y: number, width: number, height: number) => ({
      x,
      y,
      width,
      height,
    }),
    Matrix: (values?: readonly number[]) => tagged('matrix', { values }),
    Shader: {
      MakeLinearGradient: (...args: unknown[]) => tagged('linear', { args }),
      MakeTwoPointConicalGradient: (...args: unknown[]) =>
        tagged('radial', { args }),
      MakeSweepGradient: (...args: unknown[]) => tagged('sweep', { args }),
    },
    PathEffect: {
      MakeDash: (intervals: number[], phase: number) =>
        tagged('dash', { intervals, phase }),
    },
    ImageFilter: {
      MakeBlur: (...args: unknown[]) => tagged('blur', { args }),
      MakeDropShadow: (...args: unknown[]) => tagged('dropShadow', { args }),
      MakeColorFilter: (...args: unknown[]) => tagged('colorFilter', { args }),
    },
    ColorFilter: {
      MakeMatrix: (matrix: number[]) => tagged('colorMatrix', { matrix }),
    },
    FontMgr: {
      System: () => ({
        countFamilies: () => families.length,
        getFamilyName: (index: number) => families[index],
        matchFamilyStyle: (name: string, style: object) =>
          tagged('typeface', { name, style }),
      }),
    },
    Font: (typeface: { name: string }, size: number) =>
      font(typeface.name, size),
    TypefaceFontProvider: {
      Make: () => ({
        kind: 'provider',
        registerFont: (typeface: unknown, family: string) => {
          calls.push(['registerFont', family, typeface]);
        },
      }),
    },
    ParagraphBuilder: {
      Make: (_style: object, provider?: unknown) => {
        const built = {
          style: {} as object,
          text: '',
          paint: undefined as unknown,
        };
        const builder = {
          pushStyle: (style: object, paint?: unknown) => {
            built.style = style;
            built.paint = paint;
            return builder;
          },
          addText: (text: string) => {
            built.text = text;
            return builder;
          },
          build: () => ({
            layout: () => undefined,
            // One line: 30 wide, baseline 12 below its top.
            getLineMetrics: () => [
              { width: 30, ascent: 12, descent: 4, baseline: 12 },
            ],
            paint: (_canvas: unknown, x: number, y: number) => {
              calls.push([
                'paragraph',
                built.text,
                x,
                y,
                built.style,
                built.paint,
                provider,
              ]);
            },
          }),
        };
        return builder;
      },
    },
  };
  const canvasInto = (into: Call[]) => {
    const write =
      (name: string) =>
      (...args: unknown[]) => {
        into.push([name, ...args]);
      };
    return {
      save: write('save'),
      restore: write('restore'),
      concat: write('concat'),
      drawPath: write('drawPath'),
      drawText: write('drawText'),
      clipPath: write('clipPath'),
      drawImageRectOptions: write('drawImageRectOptions'),
      clipRect: write('clipRect'),
      saveLayer: write('saveLayer'),
      translate: write('translate'),
      drawPicture: write('drawPicture'),
    };
  };
  const canvas = canvasInto(calls);
  // A picture is the list of what was drawn into its recorder.
  Object.assign(skia, {
    PictureRecorder: () => {
      const recorded: Call[] = [];
      let bounds: unknown;
      return {
        beginRecording: (rect: unknown) => {
          bounds = rect;
          return canvasInto(recorded);
        },
        finishRecordingAsPicture: () => tagged('picture', { recorded, bounds }),
      };
    },
  });
  return { skia: skia as unknown as SkiaApi, canvas, calls };
}

function replay(
  draw: (ctx: PictureRecorder) => void,
  images: Record<string, unknown> = {}
) {
  const { skia, canvas, calls } = fakeSkia();
  const fonts = createSkiaFonts(skia, 'ios');
  const recorder = new PictureRecorder(200, 100, {
    measureText: fonts.measure,
  });
  draw(recorder);
  const picture = recorder.finish();
  replayPicture(skia, canvas as never, picture, {
    image: source => (images[source] as never) ?? null,
    drawText: fonts.drawText,
  });
  return { calls, picture };
}

const paintOf = (call: Call | undefined) =>
  call?.find(
    arg => (arg as { kind?: string } | null)?.kind === 'paint'
  ) as Record<string, unknown>;
const pathOf = (call: Call | undefined) =>
  call?.[1] as { segments: Call[]; fillType: number };

describe('canvas replay', () => {
  it('fills a rectangle with a colour, global alpha folded in', () => {
    const { calls } = replay(ctx => {
      ctx.globalAlpha = 0.5;
      ctx.fillStyle = '#ff0000';
      ctx.fillRect(10, 20, 30, 40);
    });
    expect(calls.map(call => call[0])).toEqual(['drawPath']);
    expect(pathOf(calls[0]).segments).toEqual([
      ['M', 10, 20],
      ['L', 40, 20],
      ['L', 40, 60],
      ['L', 10, 60],
      ['Z'],
    ]);
    const color = Array.from(paintOf(calls[0]).Color as Float32Array);
    expect(color[0]).toBe(1);
    expect(color[1]).toBe(0);
    expect(color[3]).toBeCloseTo(0.5, 1);
    expect(paintOf(calls[0]).Style).toBe(0);
  });

  it('transforms path points before they reach Skia', () => {
    const { calls } = replay(ctx => {
      ctx.translate(100, 0);
      ctx.scale(2, 2);
      ctx.beginPath();
      ctx.moveTo(1, 1);
      ctx.lineTo(5, 1);
      ctx.fill('evenodd');
    });
    expect(pathOf(calls[0]).segments).toEqual([
      ['M', 102, 2],
      ['L', 110, 2],
    ]);
    expect(pathOf(calls[0]).fillType).toBe(1);
  });

  it('strokes with the pen in its own space, dashes included', () => {
    const { calls } = replay(ctx => {
      ctx.scale(2, 2);
      ctx.lineWidth = 3;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'bevel';
      ctx.setLineDash([4, 2]);
      ctx.lineDashOffset = 1;
      ctx.strokeStyle = 'blue';
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(10, 0);
      ctx.stroke();
    });
    expect(calls.map(call => call[0])).toEqual([
      'save',
      'concat',
      'drawPath',
      'restore',
    ]);
    // Row-major: a c e / b d f / 0 0 1.
    expect(calls[1]![1]).toEqual([2, 0, 0, 0, 2, 0, 0, 0, 1]);
    expect(pathOf(calls[2]).segments).toEqual([
      ['M', 0, 0],
      ['L', 10, 0],
    ]);
    const paint = paintOf(calls[2]);
    expect(paint.Style).toBe(1);
    expect(paint.StrokeWidth).toBe(3);
    expect(paint.StrokeCap).toBe(1);
    expect(paint.StrokeJoin).toBe(2);
    expect(paint.PathEffect).toMatchObject({ intervals: [4, 2], phase: 1 });
  });

  it('keeps a clip until the matching restore', () => {
    const { calls } = replay(ctx => {
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, 10, 10);
      ctx.clip();
      ctx.fillRect(0, 0, 50, 50);
      ctx.restore();
      ctx.fillRect(0, 0, 50, 50);
    });
    expect(calls.map(call => call[0])).toEqual([
      'save',
      'clipPath',
      'drawPath',
      'restore',
      'drawPath',
    ]);
  });

  it('balances the canvas when a picture ends inside a clip', () => {
    const { calls } = replay(ctx => {
      ctx.beginPath();
      ctx.rect(0, 0, 10, 10);
      ctx.clip();
      ctx.fillRect(0, 0, 5, 5);
    });
    const names = calls.map(call => call[0]);
    expect(names.filter(name => name === 'save').length).toBe(
      names.filter(name => name === 'restore').length
    );
  });

  it('anchors text with the font it is drawn with', () => {
    const { calls } = replay(ctx => {
      ctx.font = 'bold 20px Menlo';
      ctx.textAlign = 'center';
      ctx.fillStyle = 'black';
      ctx.fillText('abcd', 100, 50);
    });
    const text = calls.find(call => call[0] === 'drawText')!;
    // Four characters of 10 each, centred on 100.
    expect(text[1]).toBe('abcd');
    expect(text[2]).toBe(80);
    expect(text[3]).toBe(50);
    expect(text[5]).toMatchObject({ family: 'Menlo', size: 20 });
  });

  it('falls back to the system font for a family the device lacks', () => {
    const { calls } = replay(ctx => {
      ctx.font = '12px "No Such Font", sans-serif';
      ctx.fillText('a', 0, 0);
    });
    const text = calls.find(call => call[0] === 'drawText')!;
    expect(text[5]).toMatchObject({ family: 'System' });
  });

  it('places characters one by one when letter spacing is set', () => {
    const { calls } = replay(ctx => {
      ctx.font = '10px Menlo';
      ctx.letterSpacing = '2px';
      ctx.fillText('ab', 0, 0);
    });
    const texts = calls.filter(call => call[0] === 'drawText');
    expect(texts.map(call => [call[1], call[2]])).toEqual([
      ['a', 0],
      ['b', 7],
    ]);
  });

  it('lays out text the font cannot draw as a paragraph, with fallback', () => {
    const { calls } = replay(ctx => {
      ctx.font = '20px Menlo';
      ctx.textAlign = 'center';
      ctx.fillStyle = 'black';
      ctx.fillText('五', 100, 50);
    });
    expect(calls.some(call => call[0] === 'drawText')).toBe(false);
    const shaped = calls.find(call => call[0] === 'paragraph')!;
    // 30 wide, centred on 100; placed by its top, 12 above the baseline.
    expect(shaped.slice(1, 4)).toEqual(['五', 85, 38]);
    expect(shaped[4]).toMatchObject({ fontFamilies: ['Menlo'], fontSize: 20 });
    // System fonts, so each character can fall back: no provider.
    expect(shaped[6]).toBeUndefined();
  });

  it('shapes an emoji sequence as one paragraph', () => {
    const { calls } = replay(ctx => {
      ctx.font = '20px sans-serif';
      ctx.fillText('1\ufe0f\u20e3', 10, 20);
    });
    const shaped = calls.find(call => call[0] === 'paragraph')!;
    expect(shaped.slice(1, 4)).toEqual(['1\ufe0f\u20e3', 10, 8]);
    expect(shaped[4]).toMatchObject({ fontFamilies: [] });
  });

  it('draws a linear gradient where the canvas put it', () => {
    const { calls } = replay(ctx => {
      const gradient = ctx.createLinearGradient(0, 0, 100, 0);
      gradient.addColorStop(0, 'red');
      gradient.addColorStop(1, 'blue');
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, 100, 10);
    });
    const shader = paintOf(calls[0]).Shader as {
      kind: string;
      args: unknown[];
    };
    expect(shader.kind).toBe('linear');
    expect(shader.args[0]).toEqual({ x: 0, y: 0 });
    expect(shader.args[1]).toEqual({ x: 100, y: 0 });
    expect(shader.args[3]).toEqual([0, 1]);
  });

  it('turns a canvas shadow into a drop shadow of half the blur', () => {
    const { calls } = replay(ctx => {
      ctx.shadowColor = 'rgba(0, 0, 0, 0.5)';
      ctx.shadowBlur = 8;
      ctx.shadowOffsetX = 2;
      ctx.shadowOffsetY = 3;
      ctx.fillRect(0, 0, 10, 10);
    });
    const filter = paintOf(calls[0]).ImageFilter as {
      kind: string;
      args: unknown[];
    };
    expect(filter.kind).toBe('dropShadow');
    expect(filter.args.slice(0, 4)).toEqual([2, 3, 4, 4]);
  });

  it('maps composite operations to blend modes', () => {
    const { calls } = replay(ctx => {
      ctx.globalCompositeOperation = 'multiply';
      ctx.fillRect(0, 0, 1, 1);
      ctx.globalCompositeOperation = 'destination-out';
      ctx.fillRect(0, 0, 1, 1);
    });
    expect(paintOf(calls[0]).BlendMode).toBe(24);
    expect(paintOf(calls[1]).BlendMode).toBe(8);
  });

  it('clears with the clear blend mode', () => {
    const { calls } = replay(ctx => ctx.clearRect(0, 0, 10, 10));
    expect(paintOf(calls[0]).BlendMode).toBe(0);
  });

  it('skips an image until it has loaded, then draws it in pixels', () => {
    const image = { uri: 'file:///art.png', width: 50, height: 25 };
    const draw = (ctx: PictureRecorder) => ctx.drawImage(image, 10, 10);
    const before = replay(draw);
    expect(imageSources(before.picture)).toEqual(['file:///art.png']);
    expect(before.calls).toEqual([]);

    // A @2x asset: 100 × 50 pixels placed as 50 × 25.
    const loaded = { width: () => 100, height: () => 50 };
    const after = replay(draw, { 'file:///art.png': loaded });
    const drawn = after.calls.find(call => call[0] === 'drawImageRectOptions')!;
    expect(drawn[2]).toEqual({ x: 0, y: 0, width: 100, height: 50 });
    expect(drawn[3]).toEqual({ x: 10, y: 10, width: 50, height: 25 });
  });
});

describe('layers on Skia', () => {
  const record = (draw: (ctx: PictureRecorder) => void) => {
    const recorder = new PictureRecorder(200, 100);
    draw(recorder);
    return recorder.finish();
  };
  const layer = (
    picture: PlacedPicture['picture'],
    placement: Partial<PlacedPicture> = {}
  ): PlacedPicture => ({
    picture,
    x: 0,
    y: 0,
    clip: null,
    opacity: 1,
    ...placement,
  });
  const setup = () => {
    const { skia, canvas, calls } = fakeSkia();
    const layers = createSkiaLayers(skia, {
      image: () => null,
      drawText: () => undefined,
    });
    return { layers, canvas: canvas as never, calls };
  };
  type Recorded = { kind: string; recorded: Call[]; bounds: unknown };

  it('replays a layer once and draws it from the kept picture after that', () => {
    const { layers, canvas, calls } = setup();
    const base = record(ctx => ctx.fillRect(0, 0, 200, 100));
    const first = record(ctx => ctx.fillRect(0, 0, 10, 10));
    const second = record(ctx => ctx.fillRect(20, 0, 10, 10));

    layers.draw(canvas, [layer(base), layer(first)]);
    expect(layers.replays()).toBe(2);
    layers.draw(canvas, [layer(base), layer(second)]);
    layers.draw(canvas, [layer(base, { x: 5, y: 5 }), layer(second)]);
    // The base was replayed for the first frame only.
    expect(layers.replays()).toBe(3);

    // Nothing but picture draws reaches the canvas: no path, no JavaScript
    // per command.
    expect(new Set(calls.map(call => call[0]))).toEqual(
      new Set(['save', 'restore', 'drawPicture', 'translate'])
    );
    const drawn = calls
      .filter(call => call[0] === 'drawPicture')
      .map(call => call[1]);
    expect(drawn[0]).toBe(drawn[2]);
    expect(drawn[2]).toBe(drawn[4]);
    expect((drawn[0] as Recorded).recorded.map(call => call[0])).toEqual([
      'drawPath',
    ]);
    expect((drawn[0] as Recorded).bounds).toEqual({
      x: 0,
      y: 0,
      width: 200,
      height: 100,
    });
  });

  it('offsets, clips and fades a layer around its picture, in order', () => {
    const { layers, canvas, calls } = setup();
    const base = record(ctx => ctx.fillRect(0, 0, 200, 100));
    const over = record(ctx => ctx.fillRect(0, 0, 10, 10));
    layers.draw(canvas, [
      layer(base),
      layer(over, {
        x: 30,
        y: 40,
        clip: { x: 20, y: 0, width: 100, height: 100 },
        opacity: 0.5,
      }),
      layer(over, { opacity: 0 }),
      layer(null),
    ]);
    expect(calls.map(call => call[0])).toEqual([
      'save',
      'drawPicture',
      'restore',
      'save',
      'clipRect',
      'saveLayer',
      'translate',
      'drawPicture',
      'restore',
      'restore',
    ]);
    expect(calls[4]!.slice(1)).toEqual([
      { x: 20, y: 0, width: 100, height: 100 },
      1,
      true,
    ]);
    expect(paintOf(calls[5]).Alphaf).toBe(0.5);
    expect(calls[6]!.slice(1)).toEqual([30, 40]);
  });

  it('gives a layer that clears a surface of its own, unless it is the lowest', () => {
    const { layers, canvas, calls } = setup();
    const base = record(ctx => ctx.fillRect(0, 0, 200, 100));
    const clearing = record(ctx => ctx.clearRect(0, 0, 50, 50));
    layers.draw(canvas, [layer(clearing), layer(base), layer(clearing)]);
    expect(calls.map(call => call[0])).toEqual([
      'save',
      'drawPicture',
      'restore',
      'save',
      'drawPicture',
      'restore',
      'save',
      'saveLayer',
      'drawPicture',
      'restore',
      'restore',
    ]);
  });

  it('shows one unplaced layer as its own picture, and wraps anything else', () => {
    const { layers } = setup();
    const base = record(ctx => ctx.fillRect(0, 0, 200, 100));
    expect(layers.compose([layer(base)], 200, 100)).toBe(layers.prepare(base));
    const moved = layers.compose(
      [layer(base, { x: 1 })],
      200,
      100
    ) as unknown as Recorded;
    expect(moved.recorded.map(call => call[0])).toEqual([
      'save',
      'translate',
      'drawPicture',
      'restore',
    ]);
  });

  it('remembers the images a picture lacked, and replays it when told', () => {
    const { layers } = setup();
    const withImage = record(ctx =>
      ctx.drawImage({ uri: 'cat.png', width: 4, height: 4 } as never, 0, 0)
    );
    layers.prepare(withImage);
    expect(layers.missing(withImage)).toEqual(['cat.png']);
    layers.forget(withImage);
    layers.prepare(withImage);
    expect(layers.replays()).toBe(2);
  });
});

describe('registered fonts', () => {
  it('prefers a registered typeface to a system family of that name', () => {
    const { skia, calls } = fakeSkia();
    const fonts = createSkiaFonts(skia, 'ios');
    const before = fonts.font({
      family: 'Board Font, Menlo',
      size: 10,
      weight: 400,
      style: 0,
      stretch: 5,
    });
    expect(before).toMatchObject({ family: 'Menlo' });
    expect(fonts.version()).toBe(0);

    fonts.register('Board Font', { name: 'board-file' } as never);
    expect(fonts.version()).toBe(1);
    expect(calls[0]!.slice(0, 2)).toEqual(['registerFont', 'Board Font']);
    const after = fonts.font({
      family: 'Board Font, Menlo',
      size: 10,
      weight: 400,
      style: 0,
      stretch: 5,
    });
    expect(after).toMatchObject({ family: 'board-file' });
  });
});

describe('canvas helpers', () => {
  it('inverts and multiplies transforms', () => {
    const m = [2, 0, 0, 4, 10, 20];
    const identity = multiply(invert(m)!, m);
    identity.forEach((value, index) =>
      expect(value).toBeCloseTo([1, 0, 0, 1, 0, 0][index]!)
    );
    expect(invert([0, 0, 0, 0, 5, 5])).toBeNull();
  });

  it('unpacks 0xRRGGBBAA', () => {
    expect(Array.from(unpackColor(0xff000080))).toEqual(
      [1, 0, 0, 128 / 255].map(Math.fround)
    );
  });

  it('splits a family list', () => {
    expect(familyNames('"Courier Prime", Menlo, \'A, B\'')).toEqual([
      'Courier Prime',
      'Menlo',
      'A, B',
    ]);
  });
});
