/**
 * `@sudobility/ui/canvas`: a `Canvas` component that draws with the standard
 * canvas 2D API (plan decision 7) on every platform: the HTML canvas on web,
 * Skia on iOS, Android and macOS, and `@sudobility/windows_canvas_rn` on
 * Windows.
 *
 * The context type is written out here instead of taken from the DOM library,
 * because a React Native app's TypeScript has no DOM types. It lists what all
 * three back ends draw the same way. Left out on purpose: `getImageData`
 * (Windows cannot read pixels back), `putImageData`/`createImageData` and the
 * focus and scroll helpers. `canvas` is only a size.
 *
 * Two components draw with it. `Canvas` is one picture from one `onDraw`.
 * `LayeredCanvas` is a stack of named layers, each kept until it is painted
 * again, painted from anywhere (`ref.paint`), moved without drawing
 * (`ref.setLayerTransform`, `ref.animateLayer`) and timed (`ref.presented`).
 * `CanvasScroller` scrolls a large content under a canvas pinned to the
 * viewport.
 */
import type {
  ForwardRefExoticComponent,
  ReactNode,
  RefAttributes,
} from 'react';

export type CanvasFillRule = 'nonzero' | 'evenodd';
export type CanvasLineCap = 'butt' | 'round' | 'square';
export type CanvasLineJoin = 'miter' | 'round' | 'bevel';
export type CanvasTextAlign = 'start' | 'end' | 'left' | 'right' | 'center';
export type CanvasTextBaseline =
  'alphabetic' | 'top' | 'hanging' | 'middle' | 'ideographic' | 'bottom';
export type CanvasDirection = 'ltr' | 'rtl' | 'inherit';
export type CanvasImageSmoothingQuality = 'low' | 'medium' | 'high';
export type CanvasPatternRepetition =
  'repeat' | 'repeat-x' | 'repeat-y' | 'no-repeat';
export type CanvasCompositeOperation =
  | 'source-over'
  | 'source-in'
  | 'source-out'
  | 'source-atop'
  | 'destination-over'
  | 'destination-in'
  | 'destination-out'
  | 'destination-atop'
  | 'lighter'
  | 'copy'
  | 'xor'
  | 'multiply'
  | 'screen'
  | 'overlay'
  | 'darken'
  | 'lighten'
  | 'color-dodge'
  | 'color-burn'
  | 'hard-light'
  | 'soft-light'
  | 'difference'
  | 'exclusion'
  | 'hue'
  | 'saturation'
  | 'color'
  | 'luminosity';

/** What `createLinearGradient` and the other gradient makers return. */
export interface CanvasGradientLike {
  addColorStop(offset: number, color: string): void;
}

/** What `createPattern` returns. Opaque: pass it to `fillStyle`. */
export type CanvasPatternLike = object;

export type CanvasStyle = string | CanvasGradientLike | CanvasPatternLike;

/**
 * An image `drawImage` and `createPattern` accept: what `useCanvasImage`
 * returns. Its size is in CSS pixels / points.
 */
export interface CanvasImage {
  readonly width: number;
  readonly height: number;
}

/** The answer of `measureText`, as in a browser. */
export interface CanvasTextMetrics {
  readonly width: number;
  readonly actualBoundingBoxLeft: number;
  readonly actualBoundingBoxRight: number;
  readonly actualBoundingBoxAscent: number;
  readonly actualBoundingBoxDescent: number;
  readonly fontBoundingBoxAscent: number;
  readonly fontBoundingBoxDescent: number;
}

/** The path-building calls, shared by the context and `Path2D`. */
export interface CanvasPathMethods {
  closePath(): void;
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  quadraticCurveTo(cpx: number, cpy: number, x: number, y: number): void;
  bezierCurveTo(
    cp1x: number,
    cp1y: number,
    cp2x: number,
    cp2y: number,
    x: number,
    y: number
  ): void;
  arc(
    x: number,
    y: number,
    radius: number,
    startAngle: number,
    endAngle: number,
    counterclockwise?: boolean
  ): void;
  arcTo(x1: number, y1: number, x2: number, y2: number, radius: number): void;
  ellipse(
    x: number,
    y: number,
    radiusX: number,
    radiusY: number,
    rotation: number,
    startAngle: number,
    endAngle: number,
    counterclockwise?: boolean
  ): void;
  rect(x: number, y: number, width: number, height: number): void;
  roundRect(
    x: number,
    y: number,
    width: number,
    height: number,
    radii?: number | number[]
  ): void;
}

/** A transform, as `getTransform` answers it: `x' = a·x + c·y + e`. */
export interface CanvasTransform {
  readonly a: number;
  readonly b: number;
  readonly c: number;
  readonly d: number;
  readonly e: number;
  readonly f: number;
}

/** A path kept between draws: `new Path2D()` or `new Path2D('M0 0L…')`. */
export type CanvasPath = CanvasPathMethods;

/** The drawing context `onDraw` receives. One unit is one CSS pixel / point. */
export interface CanvasContext2D extends CanvasPathMethods {
  /**
   * The size of what is drawn on, in the units of an identity transform:
   * device pixels on web (the size times the screen's density), points on
   * React Native. See `CanvasDrawInfo.pixelRatio`.
   */
  readonly canvas: { readonly width: number; readonly height: number };

  // State
  save(): void;
  restore(): void;

  // Transforms
  scale(x: number, y: number): void;
  rotate(angle: number): void;
  translate(x: number, y: number): void;
  transform(
    a: number,
    b: number,
    c: number,
    d: number,
    e: number,
    f: number
  ): void;
  setTransform(
    a: number,
    b: number,
    c: number,
    d: number,
    e: number,
    f: number
  ): void;
  resetTransform(): void;
  /** The current transform (a browser answers a `DOMMatrix`, which fits). */
  getTransform(): CanvasTransform;

  // Compositing
  globalAlpha: number;
  globalCompositeOperation: CanvasCompositeOperation;

  // Styles
  fillStyle: CanvasStyle;
  strokeStyle: CanvasStyle;
  createLinearGradient(
    x0: number,
    y0: number,
    x1: number,
    y1: number
  ): CanvasGradientLike;
  createRadialGradient(
    x0: number,
    y0: number,
    r0: number,
    x1: number,
    y1: number,
    r1: number
  ): CanvasGradientLike;
  createConicGradient(
    startAngle: number,
    x: number,
    y: number
  ): CanvasGradientLike;
  createPattern(
    image: CanvasImage,
    repetition: CanvasPatternRepetition | null
  ): CanvasPatternLike | null;

  // Shadows
  shadowColor: string;
  shadowBlur: number;
  shadowOffsetX: number;
  shadowOffsetY: number;

  /** CSS filter functions, such as `'blur(4px)'`. Safari ignores it. */
  filter: string;

  // Rectangles
  clearRect(x: number, y: number, width: number, height: number): void;
  fillRect(x: number, y: number, width: number, height: number): void;
  strokeRect(x: number, y: number, width: number, height: number): void;

  // Paths
  beginPath(): void;
  fill(fillRule?: CanvasFillRule): void;
  fill(path: CanvasPath, fillRule?: CanvasFillRule): void;
  stroke(): void;
  stroke(path: CanvasPath): void;
  clip(fillRule?: CanvasFillRule): void;
  clip(path: CanvasPath, fillRule?: CanvasFillRule): void;
  isPointInPath(x: number, y: number, fillRule?: CanvasFillRule): boolean;
  isPointInPath(
    path: CanvasPath,
    x: number,
    y: number,
    fillRule?: CanvasFillRule
  ): boolean;

  // Line styles
  lineWidth: number;
  lineCap: CanvasLineCap;
  lineJoin: CanvasLineJoin;
  miterLimit: number;
  lineDashOffset: number;
  setLineDash(segments: number[]): void;
  getLineDash(): number[];

  // Text
  font: string;
  textAlign: CanvasTextAlign;
  textBaseline: CanvasTextBaseline;
  direction: CanvasDirection;
  /** A CSS length, such as `'2px'`. */
  letterSpacing: string;
  /** A CSS length, such as `'2px'`. */
  wordSpacing: string;
  fillText(text: string, x: number, y: number, maxWidth?: number): void;
  strokeText(text: string, x: number, y: number, maxWidth?: number): void;
  measureText(text: string): CanvasTextMetrics;

  // Images
  imageSmoothingEnabled: boolean;
  imageSmoothingQuality: CanvasImageSmoothingQuality;
  drawImage(image: CanvasImage, dx: number, dy: number): void;
  drawImage(
    image: CanvasImage,
    dx: number,
    dy: number,
    dw: number,
    dh: number
  ): void;
  drawImage(
    image: CanvasImage,
    sx: number,
    sy: number,
    sw: number,
    sh: number,
    dx: number,
    dy: number,
    dw: number,
    dh: number
  ): void;
}

/** A pointer position, in the canvas's own coordinates (as `onDraw` uses). */
export interface CanvasPointerEvent {
  readonly x: number;
  readonly y: number;
}

export interface CanvasSize {
  readonly width: number;
  readonly height: number;
}

export interface CanvasProps {
  /** Size in CSS pixels / points. The canvas draws at the screen's density. */
  width: number;
  height: number;
  /**
   * Draws the picture. Called again whenever this function, `width` or
   * `height` changes, so wrap it in `useCallback` with what it reads; call
   * `redraw()` on the ref for a change React cannot see. The canvas is cleared
   * before each call.
   */
  onDraw: (ctx: CanvasContext2D, size: CanvasSize) => void;
  /** A press that ended where it began. */
  onClick?: (event: CanvasPointerEvent) => void;
  onPointerDown?: (event: CanvasPointerEvent) => void;
  /** While a pointer is down (and on web, also while it hovers). */
  onPointerMove?: (event: CanvasPointerEvent) => void;
  onPointerUp?: (event: CanvasPointerEvent) => void;
  className?: string;
  'aria-label'?: string;
  testID?: string;
}

/** A picture of the canvas, as a PNG. */
export interface CanvasSnapshot {
  /** `data:image/png;base64,…` */
  readonly dataUrl: string;
  /** Size in pixels: the canvas's size times the screen's density. */
  readonly width: number;
  readonly height: number;
}

export interface CanvasHandle {
  /** Calls `onDraw` again. */
  redraw(): void;
  /**
   * The canvas as it is drawn now. `null` where pixels cannot be read back:
   * on Windows, and for a web canvas that drew an image from another origin.
   */
  snapshot(): Promise<CanvasSnapshot | null>;
}

export declare const Canvas: ForwardRefExoticComponent<
  CanvasProps & RefAttributes<CanvasHandle>
>;

// --- Layers ---------------------------------------------------------------

/** What a layer's draw function is told about its surface. */
export interface CanvasDrawInfo extends CanvasSize {
  /**
   * The scale the context starts with. `setTransform` and `resetTransform`
   * are absolute, so after them one unit is `1 / pixelRatio` CSS pixels: a
   * drawing that sets its own transform multiplies by this. The screen's
   * density on web; 1 on React Native, where a picture is recorded in points
   * and drawn at the screen's density later. `ctx.canvas` is `width ×
   * pixelRatio` by `height × pixelRatio`.
   */
  readonly pixelRatio: number;
}

export type CanvasLayerDraw = (
  ctx: CanvasContext2D,
  info: CanvasDrawInfo
) => void;

export interface CanvasLayerSpec {
  name: string;
  /**
   * Draws the layer declaratively: called after mount and whenever this
   * function or the layer's size changes (wrap it in `useCallback`), as
   * `Canvas`'s `onDraw` is. Left out, the layer is empty until
   * `ref.paint(name, draw)`.
   */
  draw?: CanvasLayerDraw;
  /**
   * The layer has a surface of its own, so moving it (`setLayerTransform`,
   * `animateLayer`) draws nothing. For what moves every frame: a caret, a
   * playhead, a drag ghost. Other layers share one surface where the
   * platform composites them itself (Skia), and moving one of them
   * composites that surface again.
   */
  floating?: boolean;
  /**
   * A floating layer's own size, when smaller than the canvas (a caret is 2
   * wide): its drawing starts at its own top-left corner, and its transform
   * places it. Left out: the canvas's size.
   */
  width?: number;
  height?: number;
}

/** Where a layer is drawn, as an offset from the canvas's top-left corner. */
export interface CanvasLayerTransform {
  readonly x: number;
  readonly y: number;
}

/** A rectangle of the canvas outside which a layer is not shown. */
export interface CanvasLayerClip {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/**
 * A layer moving by itself: its offset is a piecewise-linear function of a
 * position that advances at a steady rate (a playhead: positions are ticks,
 * `x` is where the line is at each). Added to the layer's transform.
 */
export interface CanvasLayerMotion {
  /** The knots' positions, ascending, in any unit. */
  readonly at: readonly number[];
  /** The x offset at each knot. Before the first and after the last it holds. */
  readonly x: readonly number[];
  /** The y offset at each knot. Left out: 0. */
  readonly y?: readonly number[];
  /** The position at the moment of the call. */
  readonly from: number;
  /** Units of position per second. 0 holds the layer at `from`. */
  readonly rate: number;
}

/** When painted layers reached the screen. Times are `performance.now()`. */
export interface CanvasPresentation {
  /** When the last paint before the call returned. */
  readonly paintedAt: number;
  /** The frame in which that paint was shown, as closely as the platform tells. */
  readonly presentedAt: number;
}

export interface LayeredCanvasProps {
  /** Size in CSS pixels / points. Every layer draws at the screen's density. */
  width: number;
  height: number;
  /**
   * The layers, bottom first. A name alone is a layer the size of the canvas
   * on the shared surface. The names are read at mount and when the list of
   * names changes.
   */
  layers: readonly (string | CanvasLayerSpec)[];
  /**
   * The surfaces exist, or their size or density changed: every layer
   * without a `draw` of its own must be painted (again). Called from a
   * layout effect, so `ref.paint` works inside it.
   */
  onInvalidate?: (info: CanvasDrawInfo) => void;
  /** A press that ended where it began. */
  onClick?: (event: CanvasPointerEvent) => void;
  onPointerDown?: (event: CanvasPointerEvent) => void;
  /** While a pointer is down (and on web, also while it hovers). */
  onPointerMove?: (event: CanvasPointerEvent) => void;
  onPointerUp?: (event: CanvasPointerEvent) => void;
  className?: string;
  'aria-label'?: string;
  testID?: string;
}

export interface LayeredCanvasHandle {
  /**
   * Clears the layer, draws it and shows it, before returning: no React
   * state changes and nothing renders, so it is safe in a scroll handler, an
   * animation frame or an audio callback. The other layers are neither
   * drawn nor recorded again. An unknown name does nothing.
   */
  paint(layer: string, draw: CanvasLayerDraw): void;
  /** Empties the layer. */
  clear(layer: string): void;
  /** Moves the layer without drawing it. */
  setLayerTransform(layer: string, transform: CanvasLayerTransform): void;
  /** Shows the layer only inside a rectangle of the canvas; `null` lifts it. */
  setLayerClip(layer: string, clip: CanvasLayerClip | null): void;
  /** 0 hides the layer, 1 shows it. */
  setLayerOpacity(layer: string, opacity: number): void;
  /**
   * Starts a motion of a floating layer, replacing the one before; `null`
   * stops it. Off the JavaScript thread where the platform can (iOS,
   * Android, macOS), an animation-frame loop elsewhere.
   */
  animateLayer(layer: string, motion: CanvasLayerMotion | null): void;
  /**
   * Resolves when everything painted so far has been shown. The difference
   * `presentedAt - paintedAt` is how long a paint takes to reach the screen.
   */
  presented(): Promise<CanvasPresentation>;
  /**
   * Every layer, composited in order with its transform, clip and opacity,
   * as a PNG. `null` where pixels cannot be read back (see `CanvasHandle`).
   */
  snapshot(): Promise<CanvasSnapshot | null>;
}

export declare const LayeredCanvas: ForwardRefExoticComponent<
  LayeredCanvasProps & RefAttributes<LayeredCanvasHandle>
>;

// --- Scrolling --------------------------------------------------------------

export interface CanvasScrollOffset {
  readonly left: number;
  readonly top: number;
}

/** A pointer over a `CanvasScroller`. */
export interface CanvasScrollerPointerEvent {
  /** From the viewport's top-left corner: what a pinned canvas draws at. */
  readonly x: number;
  readonly y: number;
  /** From the content's top-left corner: `x` and `y` with the scroll added. */
  readonly contentX: number;
  readonly contentY: number;
  /** From the window's top-left corner: where a menu opens. */
  readonly pageX: number;
  readonly pageY: number;
  /** The mouse button; 0 for a touch. */
  readonly button: number;
  readonly shiftKey: boolean;
  readonly altKey: boolean;
  readonly metaKey: boolean;
  readonly ctrlKey: boolean;
}

export interface CanvasScrollerProps {
  /** The size of what is scrolled over, in CSS pixels / points. */
  contentWidth: number;
  contentHeight: number;
  /**
   * Whether the content also scrolls sideways. Left out, it scrolls
   * vertically only and `contentWidth` is not used.
   */
  horizontal?: boolean;
  /** Space kept clear after the content's right edge when it scrolls sideways. */
  contentInsetRight?: number;
  /**
   * The offset changed: by the user, or by `ref.scrollTo` (which reports
   * before it returns when not animated, as a platform may send no event
   * for it). Called in the scroll event itself, so painting here keeps the
   * drawing in step with the scroll.
   */
  onScroll?: (offset: CanvasScrollOffset) => void;
  /** The viewport was laid out or resized. */
  onResize?: (viewport: CanvasSize) => void;
  /**
   * The scrollable content was laid out at this size: from now a `scrollTo`
   * within it is not clamped to a smaller one.
   */
  onContentSize?: (size: CanvasSize) => void;
  /** A press that ended where it began. */
  onClick?: (event: CanvasScrollerPointerEvent) => void;
  /** A press held in place; with a mouse, the context-menu button. */
  onLongPress?: (event: CanvasScrollerPointerEvent) => void;
  /**
   * Pointer input that does not take the scroll: a mouse or pen on web
   * (captured while down), touches as they pass on React Native.
   */
  onPointerDown?: (event: CanvasScrollerPointerEvent) => void;
  onPointerMove?: (event: CanvasScrollerPointerEvent) => void;
  onPointerUp?: (event: CanvasScrollerPointerEvent) => void;
  onPointerCancel?: () => void;
  /**
   * What is pinned to the viewport and does not move when the content
   * scrolls: a canvas of the viewport's size that draws the visible part. A
   * function is called with the viewport once it has been measured. It
   * takes no pointer input: that is reported by the scroller.
   */
  children?: ReactNode | ((viewport: CanvasSize) => ReactNode);
  /** What scrolls with the content, placed in content coordinates. */
  overlay?: ReactNode;
  className?: string;
  'aria-label'?: string;
  testID?: string;
}

export interface CanvasScrollerHandle {
  /** Scrolls; an axis left out is not moved. Not animated unless asked. */
  scrollTo(target: { left?: number; top?: number; animated?: boolean }): void;
  /** The offset now. */
  offset(): CanvasScrollOffset;
  /** The viewport's size; `null` before it has been measured. */
  viewport(): CanvasSize | null;
}

/** Fills its parent (`flex: 1`), which must bound its height. */
export declare const CanvasScroller: ForwardRefExoticComponent<
  CanvasScrollerProps & RefAttributes<CanvasScrollerHandle>
>;

/**
 * `new Path2D()`, or `new Path2D(svgPathData)`, or a copy of another path.
 * Usable outside `onDraw`, so a path can be built once and drawn many times.
 */
export declare const Path2D: new (path?: CanvasPath | string) => CanvasPath;

/**
 * Loads an image for `drawImage` / `createPattern`. `null` until it has
 * loaded (and if it fails); the component re-renders when it arrives, so list
 * the result in `onDraw`'s dependencies. `source` is a URL, or what a bundler
 * gives for an imported or required image.
 */
export declare function useCanvasImage(
  source: string | number | { uri: string } | null | undefined
): CanvasImage | null;

/**
 * Loads a font file and makes it usable in `ctx.font` under `family`.
 * `false` until it has loaded, then `true`: list the result in `onDraw`'s
 * dependencies so text is drawn again with it. `source` is a URL, or what a
 * bundler gives for an imported or required font file. On Windows, which
 * draws with installed fonts only, it is always `false` and the family falls
 * back to the rest of the font list.
 */
export declare function useCanvasFont(
  family: string,
  source: string | number | { uri: string } | null | undefined
): boolean;

/**
 * Measures text outside `onDraw`, with the same answer `ctx.measureText`
 * gives for that `font` (a CSS font string such as `'bold 16px sans-serif'`).
 */
export declare function measureCanvasText(
  text: string,
  font: string
): CanvasTextMetrics;
