import { createRequire } from 'node:module';

import { PictureRecorder } from '@sudobility/windows_canvas_rn/core';
import { beforeAll, describe, expect, it } from 'vitest';

import { replayPicture } from '../src/canvas/replay';
import type { SkiaApi } from '../src/canvas/replay';
import type { PlacedPicture } from '../src/canvas/scene';
import { createSkiaLayers } from '../src/canvas/skia-layers';

// The replay drawn by real Skia (its WebAssembly build, which
// `@shopify/react-native-skia` uses on web and installs with itself), and the
// pixels read back. Text is left to tests/canvas.test.ts: this build has no
// system fonts.

const require = createRequire(import.meta.url);
const SIZE = 100;
let skia: SkiaApi;

beforeAll(async () => {
  const init =
    require('canvaskit-wasm/bin/full/canvaskit') as () => Promise<unknown>;
  const { JsiSkApi } =
    require('@shopify/react-native-skia/lib/commonjs/skia/web') as {
      JsiSkApi: (canvasKit: unknown) => SkiaApi;
    };
  skia = JsiSkApi(await init());
});

/** Draws on a transparent 100 × 100 canvas and answers `[r, g, b, a]` at a point. */
function render(draw: (ctx: PictureRecorder) => void) {
  const recorder = new PictureRecorder(SIZE, SIZE);
  draw(recorder);
  const surface = skia.Surface.Make(SIZE, SIZE)!;
  replayPicture(skia, surface.getCanvas(), recorder.finish(), {
    image: () => null,
    drawText: () => {
      throw new Error('no text in these tests');
    },
  });
  surface.flush();
  const pixels = surface.makeImageSnapshot().readPixels(0, 0, {
    width: SIZE,
    height: SIZE,
    colorType: 4, // RGBA_8888
    alphaType: 3, // Unpremul
  }) as Uint8Array;
  return (x: number, y: number) =>
    Array.from(pixels.slice((y * SIZE + x) * 4, (y * SIZE + x) * 4 + 4));
}

const RED = [255, 0, 0, 255];
const BLUE = [0, 0, 255, 255];
const NONE = [0, 0, 0, 0];

describe('canvas replay, drawn by Skia', () => {
  it('fills where the canvas says, under the current transform', () => {
    const at = render(ctx => {
      ctx.translate(50, 0);
      ctx.scale(2, 2);
      ctx.fillStyle = 'red';
      ctx.fillRect(5, 5, 10, 10);
    });
    expect(at(65, 15)).toEqual(RED);
    expect(at(78, 28)).toEqual(RED);
    expect(at(55, 15)).toEqual(NONE);
    expect(at(85, 15)).toEqual(NONE);
  });

  it('strokes a line of the given width', () => {
    const at = render(ctx => {
      ctx.strokeStyle = 'blue';
      ctx.lineWidth = 10;
      ctx.beginPath();
      ctx.moveTo(10, 50);
      ctx.lineTo(90, 50);
      ctx.stroke();
    });
    expect(at(50, 47)).toEqual(BLUE);
    expect(at(50, 53)).toEqual(BLUE);
    expect(at(50, 40)).toEqual(NONE);
    expect(at(5, 50)).toEqual(NONE);
  });

  it('leaves gaps in a dashed line', () => {
    const at = render(ctx => {
      ctx.strokeStyle = 'blue';
      ctx.lineWidth = 4;
      ctx.setLineDash([20, 20]);
      ctx.beginPath();
      ctx.moveTo(0, 50);
      ctx.lineTo(100, 50);
      ctx.stroke();
    });
    expect(at(10, 50)).toEqual(BLUE);
    expect(at(30, 50)).toEqual(NONE);
    expect(at(50, 50)).toEqual(BLUE);
  });

  it('clips, and stops clipping after restore', () => {
    const at = render(ctx => {
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, 50, 100);
      ctx.clip();
      ctx.fillStyle = 'red';
      ctx.fillRect(0, 0, 100, 40);
      ctx.restore();
      ctx.fillStyle = 'blue';
      ctx.fillRect(0, 60, 100, 40);
    });
    expect(at(25, 20)).toEqual(RED);
    expect(at(75, 20)).toEqual(NONE);
    expect(at(75, 80)).toEqual(BLUE);
  });

  it('runs a linear gradient from its start to its end', () => {
    const at = render(ctx => {
      const gradient = ctx.createLinearGradient(0, 0, 100, 0);
      gradient.addColorStop(0, 'red');
      gradient.addColorStop(1, 'blue');
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, 100, 100);
    });
    const [leftRed, , leftBlue] = at(2, 50);
    const [rightRed, , rightBlue] = at(97, 50);
    expect(leftRed).toBeGreaterThan(240);
    expect(leftBlue).toBeLessThan(15);
    expect(rightRed).toBeLessThan(15);
    expect(rightBlue).toBeGreaterThan(240);
  });

  it('keeps a gradient in place under a stroke transform', () => {
    const at = render(ctx => {
      ctx.scale(2, 2);
      // In the scaled space: red on the left half, blue on the right.
      const gradient = ctx.createLinearGradient(24, 0, 26, 0);
      gradient.addColorStop(0, 'red');
      gradient.addColorStop(1, 'blue');
      ctx.strokeStyle = gradient;
      ctx.lineWidth = 10;
      ctx.beginPath();
      ctx.moveTo(0, 25);
      ctx.lineTo(50, 25);
      ctx.stroke();
    });
    expect(at(20, 50)).toEqual(RED);
    expect(at(80, 50)).toEqual(BLUE);
  });

  it('applies global alpha and composite operations', () => {
    const at = render(ctx => {
      ctx.fillStyle = 'red';
      ctx.fillRect(0, 0, 100, 100);
      ctx.globalCompositeOperation = 'destination-out';
      ctx.fillRect(0, 0, 50, 100);
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 0.5;
      ctx.fillStyle = 'blue';
      ctx.fillRect(50, 0, 50, 50);
    });
    expect(at(25, 50)).toEqual(NONE);
    expect(at(75, 75)).toEqual(RED);
    const [red, , blue, alpha] = at(75, 25);
    expect(alpha).toBe(255);
    expect(Math.abs(red! - 128)).toBeLessThan(4);
    expect(Math.abs(blue! - 127)).toBeLessThan(4);
  });

  it('clears a rectangle to transparent', () => {
    const at = render(ctx => {
      ctx.fillStyle = 'red';
      ctx.fillRect(0, 0, 100, 100);
      ctx.clearRect(40, 40, 20, 20);
    });
    expect(at(50, 50)).toEqual(NONE);
    expect(at(20, 20)).toEqual(RED);
  });

  it('draws a shadow beside the shape', () => {
    const at = render(ctx => {
      ctx.shadowColor = 'blue';
      ctx.shadowOffsetX = 30;
      ctx.fillStyle = 'red';
      ctx.fillRect(10, 10, 20, 20);
    });
    expect(at(20, 20)).toEqual(RED);
    expect(at(50, 20)).toEqual(BLUE);
    expect(at(80, 20)).toEqual(NONE);
  });

  it('fills with the even-odd rule', () => {
    const at = render(ctx => {
      ctx.fillStyle = 'red';
      ctx.beginPath();
      ctx.rect(10, 10, 80, 80);
      ctx.rect(30, 30, 40, 40);
      ctx.fill('evenodd');
    });
    expect(at(20, 20)).toEqual(RED);
    expect(at(50, 50)).toEqual(NONE);
  });
});

describe('what the notation renderer draws, drawn by Skia', () => {
  it('rounds the corners of a roundRect', () => {
    const at = render(ctx => {
      ctx.fillStyle = 'red';
      ctx.beginPath();
      ctx.roundRect(10, 10, 80, 80, 30);
      ctx.fill();
    });
    expect(at(50, 50)).toEqual(RED);
    expect(at(12, 12)).toEqual(NONE);
    expect(at(87, 87)).toEqual(NONE);
  });

  it('draws under an absolute transform, as the renderer sets one per pass', () => {
    const at = render(ctx => {
      ctx.translate(40, 40);
      // Absolute: the translate before it is gone.
      ctx.setTransform(2, 0, 0, 2, 10, 0);
      ctx.fillStyle = 'blue';
      ctx.fillRect(0, 0, 10, 10);
    });
    expect(at(20, 10)).toEqual(BLUE);
    expect(at(60, 60)).toEqual(NONE);
    expect(at(5, 5)).toEqual(NONE);
  });

  it('tints with globalAlpha and breaks a line into dashes', () => {
    const at = render(ctx => {
      ctx.globalAlpha = 0.5;
      ctx.fillStyle = 'red';
      ctx.fillRect(0, 0, 100, 20);
      ctx.globalAlpha = 1;
      ctx.strokeStyle = 'blue';
      ctx.lineWidth = 6;
      ctx.setLineDash([20, 20]);
      ctx.beginPath();
      ctx.moveTo(0, 60);
      ctx.lineTo(100, 60);
      ctx.stroke();
    });
    const [r, , , a] = at(50, 10);
    expect(r).toBe(255);
    expect(Math.abs(a! - 128)).toBeLessThanOrEqual(2);
    expect(at(10, 60)).toEqual(BLUE);
    expect(at(30, 60)).toEqual(NONE);
    expect(at(50, 60)).toEqual(BLUE);
  });
});

describe('layers, drawn by Skia', () => {
  const record = (draw: (ctx: PictureRecorder) => void) => {
    const recorder = new PictureRecorder(SIZE, SIZE);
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
  const setup = () =>
    createSkiaLayers(skia, {
      image: () => null,
      drawText: () => {
        throw new Error('no text in these tests');
      },
    });
  /** Shows the layers as a view would and answers `[r, g, b, a]` at a point. */
  const show = (
    layers: ReturnType<typeof setup>,
    list: readonly PlacedPicture[]
  ) => {
    const surface = skia.Surface.Make(SIZE, SIZE)!;
    surface.getCanvas().drawPicture(layers.compose(list, SIZE, SIZE));
    surface.flush();
    const pixels = surface.makeImageSnapshot().readPixels(0, 0, {
      width: SIZE,
      height: SIZE,
      colorType: 4,
      alphaType: 3,
    }) as Uint8Array;
    return (x: number, y: number) =>
      Array.from(pixels.slice((y * SIZE + x) * 4, (y * SIZE + x) * 4 + 4));
  };
  const red = record(ctx => {
    ctx.fillStyle = 'red';
    ctx.fillRect(0, 0, SIZE, SIZE);
  });
  const blueSquare = (x: number, y: number) =>
    record(ctx => {
      ctx.fillStyle = 'blue';
      ctx.fillRect(x, y, 20, 20);
    });

  it('composites in order: the later layer is on top', () => {
    const layers = setup();
    const square = blueSquare(40, 40);
    expect(show(layers, [layer(red), layer(square)])(50, 50)).toEqual(BLUE);
    expect(show(layers, [layer(square), layer(red)])(50, 50)).toEqual(RED);
  });

  it('keeps the base while the overlay is painted again', () => {
    const layers = setup();
    let at = show(layers, [layer(red), layer(blueSquare(40, 40))]);
    expect(at(50, 50)).toEqual(BLUE);
    at = show(layers, [layer(red), layer(blueSquare(0, 0))]);
    expect(at(50, 50)).toEqual(RED);
    expect(at(10, 10)).toEqual(BLUE);
    // Three pictures were replayed: the base once, each overlay once.
    expect(layers.replays()).toBe(3);
  });

  it('moves a layer by its offset without replaying it', () => {
    const layers = setup();
    const square = blueSquare(0, 0);
    show(layers, [layer(red), layer(square)]);
    const at = show(layers, [layer(red), layer(square, { x: 60, y: 30 })]);
    expect(at(10, 10)).toEqual(RED);
    expect(at(70, 40)).toEqual(BLUE);
    expect(layers.replays()).toBe(2);
  });

  it('clips a layer to a rectangle of the canvas, whatever its offset', () => {
    const layers = setup();
    const blue = record(ctx => {
      ctx.fillStyle = 'blue';
      ctx.fillRect(0, 0, SIZE, SIZE);
    });
    const at = show(layers, [
      layer(red),
      layer(blue, {
        x: -10,
        clip: { x: 50, y: 0, width: 50, height: SIZE },
      }),
    ]);
    expect(at(49, 50)).toEqual(RED);
    expect(at(51, 50)).toEqual(BLUE);
    // The layer was moved left by 10, so it ends at 90.
    expect(at(95, 50)).toEqual(RED);
  });

  it('fades a layer as a whole', () => {
    const layers = setup();
    const blue = record(ctx => {
      ctx.fillStyle = 'blue';
      ctx.fillRect(0, 0, SIZE, SIZE);
    });
    const [r, g, b, a] = show(layers, [
      layer(red),
      layer(blue, { opacity: 0.5 }),
    ])(50, 50);
    expect(Math.abs(r! - 128)).toBeLessThanOrEqual(2);
    expect(g).toBe(0);
    expect(Math.abs(b! - 128)).toBeLessThanOrEqual(2);
    expect(a).toBe(255);
    expect(
      show(layers, [layer(red), layer(blue, { opacity: 0 })])(50, 50)
    ).toEqual(RED);
  });

  it("keeps a layer's clearRect from erasing the layer under it", () => {
    const layers = setup();
    const cleared = record(ctx => {
      ctx.fillStyle = 'blue';
      ctx.fillRect(0, 0, SIZE, SIZE);
      ctx.clearRect(0, 0, 50, SIZE);
    });
    const at = show(layers, [layer(red), layer(cleared)]);
    expect(at(25, 50)).toEqual(RED);
    expect(at(75, 50)).toEqual(BLUE);
    // Alone, it clears to transparent.
    expect(show(layers, [layer(cleared)])(25, 50)).toEqual(NONE);
  });

  it('draws the same layers onto a snapshot surface at another scale', () => {
    const layers = setup();
    const surface = skia.Surface.Make(SIZE * 2, SIZE * 2)!;
    const canvas = surface.getCanvas();
    canvas.scale(2, 2);
    layers.draw(canvas, [layer(red), layer(blueSquare(40, 40), { x: 10 })]);
    surface.flush();
    const pixels = surface.makeImageSnapshot().readPixels(0, 0, {
      width: SIZE * 2,
      height: SIZE * 2,
      colorType: 4,
      alphaType: 3,
    }) as Uint8Array;
    const at = (x: number, y: number) =>
      Array.from(
        pixels.slice((y * SIZE * 2 + x) * 4, (y * SIZE * 2 + x) * 4 + 4)
      );
    expect(at(120, 100)).toEqual(BLUE);
    expect(at(90, 100)).toEqual(RED);
  });
});
