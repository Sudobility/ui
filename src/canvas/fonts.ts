/**
 * Fonts for the Skia replay: finds a system typeface for a canvas font, and
 * measures text with it, so text is anchored (`textAlign`, `textBaseline`)
 * with the same font it is drawn with.
 *
 * Platform-free: Skia and the platform name are handed in.
 */
import type {
  SkCanvas,
  SkFont,
  SkFontMgr,
  SkPaint,
  SkParagraph,
  SkTypeface,
  SkTypefaceFontProvider,
} from '@shopify/react-native-skia';
import type {
  TextMeasure,
  TextMeasurer,
} from '@sudobility/windows_canvas_rn/core';

import type { FontRequest, SkiaApi } from './replay';

/**
 * The recorder resolves CSS generic families to the faces a browser on
 * Windows uses. These are their counterparts elsewhere; `System` is the
 * platform's interface font.
 */
const COUNTERPARTS: Record<string, { apple: string; android: string }> = {
  'segoe ui': { apple: 'System', android: 'System' },
  consolas: { apple: 'Menlo', android: 'monospace' },
  'times new roman': { apple: 'Times New Roman', android: 'serif' },
  'comic sans ms': { apple: 'Chalkboard SE', android: 'casual' },
  impact: { apple: 'Impact', android: 'sans-serif-condensed' },
};

/** Splits a family list on commas outside quotes, and drops the quotes. */
export function familyNames(list: string): string[] {
  const names: string[] = [];
  let current = '';
  let quote: string | null = null;
  for (const character of list) {
    if (quote) {
      if (character === quote) quote = null;
      else current += character;
    } else if (character === '"' || character === "'") {
      quote = character;
    } else if (character === ',') {
      names.push(current.trim());
      current = '';
    } else {
      current += character;
    }
  }
  names.push(current.trim());
  return names.filter(Boolean);
}

/** One piece of text to draw: where its alphabetic baseline starts, and how. */
export type TextRun = {
  text: string;
  x: number;
  y: number;
  font: FontRequest;
  letterSpacing: number;
  wordSpacing: number;
};

export type SkiaFonts = {
  font(request: FontRequest): SkFont;
  measure: TextMeasurer;
  /** Draws a run with `paint` (fill or stroke, colour or shader). */
  drawText(canvas: SkCanvas, run: TextRun, paint: SkPaint): void;
  /**
   * Makes a font file's typeface available under `family`, ahead of any
   * system family of that name.
   */
  register(family: string, typeface: SkTypeface): void;
  /** Bumped by `register`, so cached measurements can be dropped. */
  version(): number;
};

/**
 * Text Skia's plain `drawText` gets wrong: it maps each character to one
 * glyph of one typeface, so a character the font lacks (kanji in a Latin
 * font) is a box, and sequences that form one glyph (an emoji with a
 * variation selector, a keycap, a joined family) come apart. Such text is
 * laid out as a paragraph instead, which shapes it and falls back to other
 * system fonts per character.
 */
function isShaped(text: string): boolean {
  for (let index = 0; index < text.length; index += 1) {
    const unit = text.charCodeAt(index);
    if (
      unit === 0x200d || // zero-width joiner
      unit === 0xfe0e || // text / emoji variation selectors
      unit === 0xfe0f ||
      unit === 0x20e3 || // combining keycap
      (unit >= 0x0300 && unit <= 0x036f) || // combining marks
      (unit >= 0xd800 && unit <= 0xdfff) // beyond the basic plane (emoji)
    ) {
      return true;
    }
  }
  return false;
}

export function createSkiaFonts(skia: SkiaApi, os: string): SkiaFonts {
  let manager: SkFontMgr | null = null;
  let installed: Set<string> | null = null;
  const fonts = new Map<string, SkFont>();
  const registered = new Map<string, SkTypeface>();
  let provider: SkTypefaceFontProvider | null = null;
  let registrations = 0;

  const system = () => (manager ??= skia.FontMgr.System());
  const isInstalled = (name: string) => {
    if (!installed) {
      installed = new Set();
      const mgr = system();
      for (let i = 0; i < mgr.countFamilies(); i += 1) {
        installed.add(mgr.getFamilyName(i).toLowerCase());
      }
    }
    return installed.has(name.toLowerCase());
  };

  /** The first family of the list this device has, else the system font. */
  const pick = (list: string): string => {
    for (const name of familyNames(list)) {
      const counterpart = COUNTERPARTS[name.toLowerCase()];
      const local = counterpart
        ? os === 'android'
          ? counterpart.android
          : counterpart.apple
        : name;
      if (registered.has(name.toLowerCase())) return name;
      if (local === 'System' || isInstalled(local)) return local;
    }
    return 'System';
  };

  const font = (request: FontRequest): SkFont => {
    const key = [
      request.family,
      request.size,
      request.weight,
      request.style,
      request.stretch,
    ].join('|');
    const known = fonts.get(key);
    if (known) return known;
    const family = pick(request.family);
    const typeface =
      registered.get(family.toLowerCase()) ??
      system().matchFamilyStyle(family, {
        weight: request.weight,
        width: request.stretch,
        slant: request.style,
      });
    const made = skia.Font(typeface, request.size);
    made.setSubpixel(true);
    made.setLinearMetrics(true);
    if (fonts.size >= 256) fonts.clear();
    fonts.set(key, made);
    return made;
  };

  const needsShaping = (text: string, skFont: SkFont): boolean =>
    isShaped(text) || skFont.getGlyphIDs(text).includes(0);

  const paragraph = (
    request: FontRequest,
    text: string,
    letterSpacing: number,
    wordSpacing: number,
    paint?: SkPaint
  ): SkParagraph => {
    const family = pick(request.family);
    const custom = registered.has(family.toLowerCase());
    // A registered font is only known to the provider; system fonts (and
    // their per-character fallback) only without one.
    const builder = custom
      ? skia.ParagraphBuilder.Make({}, provider ?? undefined)
      : skia.ParagraphBuilder.Make({});
    builder.pushStyle(
      {
        fontFamilies: family === 'System' ? [] : [family],
        fontSize: request.size,
        fontStyle: {
          weight: request.weight,
          width: request.stretch,
          slant: request.style,
        },
        letterSpacing,
        wordSpacing,
      },
      paint
    );
    builder.addText(text);
    const built = builder.build();
    // Wide enough that nothing wraps: a canvas draws one line.
    built.layout(1e6);
    return built;
  };

  const measure: TextMeasurer = (spec, text, style): TextMeasure => {
    const skFont = font(spec);
    if (needsShaping(text, skFont)) {
      const line = paragraph(
        spec,
        text,
        style.letterSpacing,
        style.wordSpacing
      ).getLineMetrics()[0];
      const width = line?.width ?? 0;
      const ascent = line?.ascent ?? spec.size * 0.8;
      const descent = line?.descent ?? spec.size * 0.2;
      const total = ascent + descent || 1;
      const emAscent = (spec.size * ascent) / total;
      // A paragraph reports no ink bounds: the line box stands in.
      return {
        width,
        inkLeft: 0,
        inkRight: width,
        inkAscent: ascent,
        inkDescent: descent,
        fontAscent: ascent,
        fontDescent: descent,
        emAscent,
        emDescent: spec.size - emAscent,
        hanging: emAscent * 0.8,
      };
    }
    const characters = Array.from(text);
    const spaces = characters.filter(character => character === ' ').length;
    const extra =
      characters.length * style.letterSpacing + spaces * style.wordSpacing;
    const width = skFont.getTextWidth(text) + extra;
    // Ink bounds, relative to the start of the baseline; y grows downwards.
    const ink = skFont.measureText(text);
    const metrics = skFont.getMetrics();
    const fontAscent = -metrics.ascent;
    const fontDescent = metrics.descent;
    // The em box splits in the proportion of the font's ascent and descent.
    const total = fontAscent + fontDescent || 1;
    const emAscent = (spec.size * fontAscent) / total;
    return {
      width,
      inkLeft: ink.x,
      inkRight: ink.x + ink.width + extra,
      inkAscent: -ink.y,
      inkDescent: ink.y + ink.height,
      fontAscent,
      fontDescent,
      emAscent,
      emDescent: spec.size - emAscent,
      hanging: emAscent * 0.8,
    };
  };

  const drawText = (canvas: SkCanvas, run: TextRun, paint: SkPaint): void => {
    const skFont = font(run.font);
    if (needsShaping(run.text, skFont)) {
      const shaped = paragraph(
        run.font,
        run.text,
        run.letterSpacing,
        run.wordSpacing,
        paint
      );
      // A paragraph is placed by its top-left corner.
      const baseline = shaped.getLineMetrics()[0]?.baseline ?? 0;
      shaped.paint(canvas, run.x, run.y - baseline);
      return;
    }
    if (run.letterSpacing === 0 && run.wordSpacing === 0) {
      canvas.drawText(run.text, run.x, run.y, paint, skFont);
      return;
    }
    // Skia's drawText has no spacing: place each character.
    let x = run.x;
    for (const character of Array.from(run.text)) {
      canvas.drawText(character, x, run.y, paint, skFont);
      x +=
        skFont.getTextWidth(character) +
        run.letterSpacing +
        (character === ' ' ? run.wordSpacing : 0);
    }
  };

  const register = (family: string, typeface: SkTypeface): void => {
    registered.set(family.toLowerCase(), typeface);
    provider ??= skia.TypefaceFontProvider.Make();
    provider.registerFont(typeface, family);
    fonts.clear();
    registrations += 1;
  };

  return { font, measure, drawText, register, version: () => registrations };
}
