/**
 * A stand-in for `react-native` in the canvas component tests
 * (`vi.mock('react-native', () => import('./canvas.rn'))`): its components
 * are host element names for `./canvas.host`, whose factory (`rnFactory`)
 * gives them `setNativeProps` and `scrollTo`.
 */
export const View = 'View';
export const ScrollView = 'ScrollView';
export const Pressable = 'Pressable';

export const Platform = { OS: 'ios' };
export const PixelRatio = { get: () => 2 };
export const StyleSheet = { create: <T>(styles: T): T => styles };
export const Image = {
  resolveAssetSource: () => null,
  getSize: () => undefined,
};
export const Easing = { linear: 'linear' };

/** Every animation started, for a test to look at. */
export const animations: {
  value: AnimatedValue;
  config: Record<string, unknown>;
}[] = [];

class AnimatedValue {
  value: number;
  stopped = 0;
  constructor(value: number) {
    this.value = value;
  }
  setValue(value: number) {
    this.value = value;
  }
  stopAnimation() {
    this.stopped += 1;
  }
  interpolate(config: object) {
    return { interpolated: config };
  }
}

export const Animated = {
  Value: AnimatedValue,
  View: 'AnimatedView',
  timing: (value: AnimatedValue, config: Record<string, unknown>) => ({
    start: () => {
      animations.push({ value, config });
    },
  }),
};

/** What a host element of the stand-in can do, for `createHost`. */
export function rnFactory(type: string) {
  return {
    /** What `setNativeProps` has written, merged. */
    native: {} as Record<string, any>,
    setNativeProps(props: { style?: object }) {
      this.native = { ...this.native, ...props.style };
    },
    scrolled: [] as object[],
    scrollTo(target: object) {
      if (type === 'ScrollView') this.scrolled.push(target);
    },
  };
}
