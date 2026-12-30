/**
 * Draws a recorded canvas picture onto a Skia canvas.
 *
 * `@sudobility/windows_canvas_rn`'s recorder turns canvas 2D calls into a
 * `Picture` (it plays them back with Direct2D on Windows). This plays the same
 * picture back with Skia, which is how iOS, Android and macOS get the canvas
 * 2D API: one recorder, tested once, and one replay per renderer.
 *
 * Platform-free: Skia is handed in and only its types are imported, so this
 * runs under vitest against a stand-in.
 */
import type {
  SkCanvas,
  SkColor,
  SkImage,
  SkImageFilter,
  SkPaint,
  SkPath,
  SkShader,
  Skia,
} from '@shopify/react-native-skia';
import { decodePicture } from '@sudobility/windows_canvas_rn/core';
import type { Picture } from '@sudobility/windows_canvas_rn/core';

/** The `Skia` object of `@shopify/react-native-skia`. */
export type SkiaApi = typeof Skia;

type Decoded = ReturnType<typeof decodePicture>[number];
type DecodedPaint = Extract<Decoded, { op: 'Fill' }>['paint'];
type DecodedPath = Extract<Decoded, { op: 'Fill' }>['path'];
type DecodedStroke = Extract<Decoded, { op: 'Stroke' }>['stroke'];

/** `[a, b, c, d, e, f]`, as a canvas transform. */
export type Affine = readonly number[];

/** What the replay asks for a text op's font. */
export type FontRequest = {
  /** Comma-separated family list. */
  family: string;
  size: number;
  /** 1–1000 */
  weight: number;
  /** 0 normal, 1 italic, 2 oblique */
  style: number;
  /** 1 (ultra-condensed) – 9 (ultra-expanded) */
  stretch: number;
};

export type ReplayResources = {
  /** A loaded image, or null while it is loading or if it failed. */
  image(source: string): SkImage | null;
  /** Draws text whose alphabetic baseline starts at `x, y` (see ./fonts). */
  drawText(
    canvas: SkCanvas,
    run: {
      text: string;
      x: number;
      y: number;
      font: FontRequest;
      letterSpacing: number;
      wordSpacing: number;
    },
    paint: SkPaint
  ): void;
};

// Skia's enums by value (see its `Paint`, `Path`, `Canvas`, `ImageFilter` and
// `Image` type files), so this file imports no Skia code.
const STYLE_FILL = 0;
const STYLE_STROKE = 1;
const CLIP_INTERSECT = 1;
const TILE_CLAMP = 0;
const TILE_REPEAT = 1;
const TILE_DECAL = 3;
const FILTER_NEAREST = 0;
const FILTER_LINEAR = 1;
const MIPMAP_NONE = 0;
const BLEND_CLEAR = 0;
const BLEND_SRC_OVER = 3;

/** `globalCompositeOperation`, in the picture format's order → `BlendMode`. */
const BLEND = [
  3, // source-over
  5, // source-in
  7, // source-out
  9, // source-atop
  4, // destination-over
  6, // destination-in
  8, // destination-out
  10, // destination-atop
  12, // lighter
  1, // copy
  11, // xor
  24, // multiply
  14, // screen
  15, // overlay
  16, // darken
  17, // lighten
  18, // color-dodge
  19, // color-burn
  20, // hard-light
  21, // soft-light
  22, // difference
  23, // exclusion
  25, // hue
  26, // saturation
  27, // color
  28, // luminosity
];

const IDENTITY: Affine = [1, 0, 0, 1, 0, 0];

export function multiply(m: Affine, n: Affine): Affine {
  const [a, b, c, d, e, f] = m as [
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  const [g, h, i, j, k, l] = n as [
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  return [
    a * g + c * h,
    b * g + d * h,
    a * i + c * j,
    b * i + d * j,
    a * k + c * l + e,
    b * k + d * l + f,
  ];
}

/** Null for a matrix that flattens everything (nothing would be drawn). */
export function invert(m: Affine): Affine | null {
  const [a, b, c, d, e, f] = m as [
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  const det = a * d - b * c;
  if (!Number.isFinite(det) || Math.abs(det) < 1e-12) return null;
  return [
    d / det,
    -b / det,
    -c / det,
    a / det,
    (c * f - d * e) / det,
    (b * e - a * f) / det,
  ];
}

/** Skia's row-major 3×3. */
const toSkia = (m: Affine): number[] => [
  m[0]!,
  m[2]!,
  m[4]!,
  m[1]!,
  m[3]!,
  m[5]!,
  0,
  0,
  1,
];

/** `0xRRGGBBAA` → Skia's float colour. */
export function unpackColor(packed: number): SkColor {
  const value = packed >>> 0;
  return Float32Array.of(
    ((value >>> 24) & 255) / 255,
    ((value >>> 16) & 255) / 255,
    ((value >>> 8) & 255) / 255,
    (value & 255) / 255
  );
}

/** The CSS filter functions as 4×5 colour matrices (offsets in 0–1). */
function colorMatrix(kind: number, amount: number): number[] | null {
  const k = amount;
  switch (kind) {
    case 2: // brightness
      return [k, 0, 0, 0, 0, 0, k, 0, 0, 0, 0, 0, k, 0, 0, 0, 0, 0, 1, 0];
    case 3: {
      // contrast
      const o = 0.5 - 0.5 * k;
      return [k, 0, 0, 0, o, 0, k, 0, 0, o, 0, 0, k, 0, o, 0, 0, 0, 1, 0];
    }
    case 4: {
      // grayscale
      const s = 1 - Math.min(1, k);
      return saturation(s);
    }
    case 5: {
      // hue-rotate, in degrees
      const r = (k * Math.PI) / 180;
      const cos = Math.cos(r);
      const sin = Math.sin(r);
      return [
        0.213 + cos * 0.787 - sin * 0.213,
        0.715 - cos * 0.715 - sin * 0.715,
        0.072 - cos * 0.072 + sin * 0.928,
        0,
        0,
        0.213 - cos * 0.213 + sin * 0.143,
        0.715 + cos * 0.285 + sin * 0.14,
        0.072 - cos * 0.072 - sin * 0.283,
        0,
        0,
        0.213 - cos * 0.213 - sin * 0.787,
        0.715 - cos * 0.715 + sin * 0.715,
        0.072 + cos * 0.928 + sin * 0.072,
        0,
        0,
        0,
        0,
        0,
        1,
        0,
      ];
    }
    case 6: {
      // invert
      const i = Math.min(1, k);
      const s = 1 - 2 * i;
      return [s, 0, 0, 0, i, 0, s, 0, 0, i, 0, 0, s, 0, i, 0, 0, 0, 1, 0];
    }
    case 7: // opacity
      return [
        1,
        0,
        0,
        0,
        0,
        0,
        1,
        0,
        0,
        0,
        0,
        0,
        1,
        0,
        0,
        0,
        0,
        0,
        Math.min(1, k),
        0,
      ];
    case 8: // saturate
      return saturation(k);
    case 9: {
      // sepia
      const t = 1 - Math.min(1, k);
      return [
        0.393 + 0.607 * t,
        0.769 - 0.769 * t,
        0.189 - 0.189 * t,
        0,
        0,
        0.349 - 0.349 * t,
        0.686 + 0.314 * t,
        0.168 - 0.168 * t,
        0,
        0,
        0.272 - 0.272 * t,
        0.534 - 0.534 * t,
        0.131 + 0.869 * t,
        0,
        0,
        0,
        0,
        0,
        1,
        0,
      ];
    }
    default:
      return null;
  }
}

function saturation(s: number): number[] {
  return [
    0.213 + 0.787 * s,
    0.715 - 0.715 * s,
    0.072 - 0.072 * s,
    0,
    0,
    0.213 - 0.213 * s,
    0.715 + 0.285 * s,
    0.072 - 0.072 * s,
    0,
    0,
    0.213 - 0.213 * s,
    0.715 - 0.715 * s,
    0.072 + 0.928 * s,
    0,
    0,
    0,
    0,
    0,
    1,
    0,
  ];
}

/** The image sources a picture draws, for loading them before a replay. */
export function imageSources(picture: Picture): string[] {
  const found = new Set<string>();
  const fromPaint = (paint: DecodedPaint) => {
    if (paint.kind === 'Pattern') found.add(paint.image);
  };
  for (const op of decodePicture(picture)) {
    if (op.op === 'Image') found.add(op.image);
    else if (op.op === 'Fill' || op.op === 'Stroke' || op.op === 'Text') {
      fromPaint(op.paint);
    }
  }
  return [...found];
}

/**
 * Draws `picture` onto `canvas`, whose matrix must map one unit to one point
 * (the canvas is left as it was found).
 *
 * Answers whether the picture replaces pixels instead of drawing over them
 * (a `clearRect`, or a composite operation other than source-over): drawn
 * over something else, such a picture needs a layer of its own.
 */
export function replayPicture(
  skia: SkiaApi,
  canvas: SkCanvas,
  picture: Picture,
  resources: ReplayResources
): boolean {
  let replaces = false;
  let blend = BLEND_SRC_OVER;
  let shadow: { color: number; blur: number; x: number; y: number } | null =
    null;
  let filter: number[][] = [];
  let effects: SkImageFilter | null = null;
  let smooth = true;
  let clips = 0;

  const rebuildEffects = () => {
    let chain: SkImageFilter | null = null;
    for (const [kind, ...args] of filter) {
      if (kind === 1) {
        const sigma = args[0] ?? 0;
        if (sigma > 0) {
          chain = skia.ImageFilter.MakeBlur(sigma, sigma, TILE_DECAL, chain);
        }
      } else if (kind === 10) {
        const [dx = 0, dy = 0, sigma = 0, color = 0] = args;
        chain = skia.ImageFilter.MakeDropShadow(
          dx,
          dy,
          sigma,
          sigma,
          unpackColor(color),
          chain
        );
      } else {
        const matrix = colorMatrix(kind ?? 0, args[0] ?? 0);
        if (matrix) {
          chain = skia.ImageFilter.MakeColorFilter(
            skia.ColorFilter.MakeMatrix(matrix),
            chain
          );
        }
      }
    }
    if (shadow) {
      // A canvas shadow's blur is twice its standard deviation.
      const sigma = shadow.blur / 2;
      chain = skia.ImageFilter.MakeDropShadow(
        shadow.x,
        shadow.y,
        sigma,
        sigma,
        unpackColor(shadow.color),
        chain
      );
    }
    effects = chain;
  };

  const buildPath = (segments: DecodedPath, rule: number): SkPath => {
    const path = skia.Path.Make();
    for (const { kind, points: p } of segments) {
      if (kind === 'Move') path.moveTo(p[0]!, p[1]!);
      else if (kind === 'Line') path.lineTo(p[0]!, p[1]!);
      else if (kind === 'Quad') path.quadTo(p[0]!, p[1]!, p[2]!, p[3]!);
      else if (kind === 'Cubic') {
        path.cubicTo(p[0]!, p[1]!, p[2]!, p[3]!, p[4]!, p[5]!);
      } else path.close();
    }
    path.setFillType(rule);
    return path;
  };

  const gradientStops = (stops: [number, number][]) => ({
    colors: stops.map(([, color]) => unpackColor(color)),
    positions: stops.map(([offset]) => offset),
  });

  /**
   * `drawn` is the transform the canvas has while this paint is used, so the
   * shader lands where the paint's own matrix says, whatever is concatenated.
   */
  const buildShader = (paint: DecodedPaint, drawn: Affine): SkShader | null => {
    if (paint.kind === 'Solid') return null;
    const inverse = invert(drawn);
    if (!inverse) return null;
    const local = multiply(inverse, paint.matrix);
    if (paint.kind === 'Pattern') {
      const image = resources.image(paint.image);
      if (!image) return null;
      const tileX =
        paint.repetition === 0 || paint.repetition === 1
          ? TILE_REPEAT
          : TILE_DECAL;
      const tileY =
        paint.repetition === 0 || paint.repetition === 2
          ? TILE_REPEAT
          : TILE_DECAL;
      // One tile is the size the image was placed with, not its pixel count.
      const scaled = multiply(local, [
        paint.imageWidth / (image.width() || 1),
        0,
        0,
        paint.imageHeight / (image.height() || 1),
        0,
        0,
      ]);
      return image.makeShaderOptions(
        tileX,
        tileY,
        smooth ? FILTER_LINEAR : FILTER_NEAREST,
        MIPMAP_NONE,
        skia.Matrix(toSkia(scaled))
      );
    }
    if (paint.stops.length === 0) return null;
    const { colors, positions } = gradientStops(paint.stops);
    const g = paint.geometry;
    if (paint.kind === 'Linear') {
      return skia.Shader.MakeLinearGradient(
        skia.Point(g[0]!, g[1]!),
        skia.Point(g[2]!, g[3]!),
        colors,
        positions,
        TILE_CLAMP,
        skia.Matrix(toSkia(local))
      );
    }
    if (paint.kind === 'Radial') {
      return skia.Shader.MakeTwoPointConicalGradient(
        skia.Point(g[0]!, g[1]!),
        g[2]!,
        skia.Point(g[3]!, g[4]!),
        g[5]!,
        colors,
        positions,
        TILE_CLAMP,
        skia.Matrix(toSkia(local))
      );
    }
    // Conic: Skia's sweep starts on the +x axis; turn it to the start angle.
    const [angle = 0, x = 0, y = 0] = g;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const turned = multiply(local, [
      cos,
      sin,
      -sin,
      cos,
      x - cos * x + sin * y,
      y - sin * x - cos * y,
    ]);
    return skia.Shader.MakeSweepGradient(
      x,
      y,
      colors,
      positions,
      TILE_CLAMP,
      skia.Matrix(toSkia(turned))
    );
  };

  /** Null when the paint cannot draw anything (an image not loaded yet). */
  const buildPaint = (
    paint: DecodedPaint,
    drawn: Affine,
    stroke: DecodedStroke | null
  ): SkPaint | null => {
    const out = skia.Paint();
    out.setAntiAlias(true);
    out.setBlendMode(blend);
    if (paint.kind === 'Solid') {
      out.setColor(unpackColor(paint.color));
    } else {
      const shader = buildShader(paint, drawn);
      if (!shader) return null;
      out.setShader(shader);
      out.setAlphaf(paint.alpha);
    }
    if (stroke) {
      out.setStyle(STYLE_STROKE);
      out.setStrokeWidth(stroke.width);
      out.setStrokeCap(stroke.cap);
      out.setStrokeJoin(stroke.join);
      out.setStrokeMiter(stroke.miterLimit);
      if (stroke.dashes.length > 0 && stroke.dashes.some(dash => dash > 0)) {
        out.setPathEffect(
          skia.PathEffect.MakeDash(stroke.dashes, stroke.dashOffset)
        );
      }
    } else {
      out.setStyle(STYLE_FILL);
    }
    if (effects) out.setImageFilter(effects);
    return out;
  };

  for (const op of decodePicture(picture)) {
    switch (op.op) {
      case 'Fill': {
        const paint = buildPaint(op.paint, IDENTITY, null);
        if (paint) canvas.drawPath(buildPath(op.path, op.rule), paint);
        break;
      }
      case 'Stroke': {
        const paint = buildPaint(op.paint, op.matrix, op.stroke);
        if (!paint) break;
        canvas.save();
        canvas.concat(toSkia(op.matrix));
        canvas.drawPath(buildPath(op.path, 0), paint);
        canvas.restore();
        break;
      }
      case 'Text': {
        const paint = buildPaint(op.paint, op.matrix, op.stroke);
        if (!paint) break;
        canvas.save();
        canvas.concat(toSkia(op.matrix));
        resources.drawText(
          canvas,
          {
            text: op.text,
            x: op.x,
            y: op.y,
            font: {
              family: op.family,
              size: op.size,
              weight: op.weight,
              style: op.style,
              stretch: op.stretch,
            },
            letterSpacing: op.letterSpacing,
            wordSpacing: op.wordSpacing,
          },
          paint
        );
        canvas.restore();
        break;
      }
      case 'Clear': {
        const paint = skia.Paint();
        paint.setAntiAlias(true);
        paint.setBlendMode(BLEND_CLEAR);
        replaces = true;
        canvas.drawPath(buildPath(op.path, 0), paint);
        break;
      }
      case 'Clip':
        canvas.save();
        clips += 1;
        canvas.clipPath(buildPath(op.path, op.rule), CLIP_INTERSECT, true);
        break;
      case 'PopClip':
        for (let i = 0; i < op.count && clips > 0; i += 1) {
          canvas.restore();
          clips -= 1;
        }
        break;
      case 'Image': {
        const image = resources.image(op.image);
        if (!image) break;
        const paint = skia.Paint();
        paint.setAntiAlias(true);
        paint.setBlendMode(blend);
        paint.setAlphaf(op.alpha);
        if (effects) paint.setImageFilter(effects);
        // The source rectangle is in units of the size the image was placed
        // with; Skia wants pixels.
        const scaleX = image.width() / (op.imageWidth || 1);
        const scaleY = image.height() / (op.imageHeight || 1);
        const [sx = 0, sy = 0, sw = 0, sh = 0] = op.source;
        const [dx = 0, dy = 0, dw = 0, dh = 0] = op.destination;
        canvas.save();
        canvas.concat(toSkia(op.matrix));
        canvas.drawImageRectOptions(
          image,
          skia.XYWHRect(sx * scaleX, sy * scaleY, sw * scaleX, sh * scaleY),
          skia.XYWHRect(dx, dy, dw, dh),
          smooth ? FILTER_LINEAR : FILTER_NEAREST,
          MIPMAP_NONE,
          paint
        );
        canvas.restore();
        break;
      }
      case 'PutImage':
        // `putImageData` is not in the contract (see ./contract.ts).
        break;
      case 'SetComposite':
        blend = BLEND[op.composite] ?? BLEND_SRC_OVER;
        if (blend !== BLEND_SRC_OVER) replaces = true;
        break;
      case 'SetShadow': {
        const visible = (op.color >>> 0) % 256 !== 0;
        shadow =
          visible && (op.blur > 0 || op.offsetX !== 0 || op.offsetY !== 0)
            ? { color: op.color, blur: op.blur, x: op.offsetX, y: op.offsetY }
            : null;
        rebuildEffects();
        break;
      }
      case 'SetFilter':
        filter = op.primitives;
        rebuildEffects();
        break;
      case 'SetSmoothing':
        smooth = op.enabled;
        break;
    }
  }
  // A picture that ends inside a clip: leave the canvas as it was found.
  for (; clips > 0; clips -= 1) canvas.restore();
  return replaces;
}
