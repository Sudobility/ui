/**
 * Pointer events for a React Native canvas, from the responder system: the
 * props for the view that takes the touch. `locationX/Y` is relative to that
 * view, whose origin is the canvas's (the pictures inside take no touch).
 */
import type { GestureResponderEvent } from 'react-native';

import type { CanvasPointerEvent } from './contract';
import { CLICK_SLOP } from './layers';

export type PointerHandlers = {
  onClick?: (event: CanvasPointerEvent) => void;
  onPointerDown?: (event: CanvasPointerEvent) => void;
  onPointerMove?: (event: CanvasPointerEvent) => void;
  onPointerUp?: (event: CanvasPointerEvent) => void;
};

const at = (event: GestureResponderEvent) => ({
  x: event.nativeEvent.locationX,
  y: event.nativeEvent.locationY,
});

export function pointerResponder(
  { onClick, onPointerDown, onPointerMove, onPointerUp }: PointerHandlers,
  /** Where the press began; kept by the component between events. */
  start: { current: { x: number; y: number } | null }
) {
  const interactive = Boolean(
    onClick || onPointerDown || onPointerMove || onPointerUp
  );
  if (!interactive) return {};
  return {
    onStartShouldSetResponder: () => true,
    onResponderGrant: (event: GestureResponderEvent) => {
      const point = at(event);
      start.current = point;
      onPointerDown?.(point);
    },
    onResponderMove: onPointerMove
      ? (event: GestureResponderEvent) => onPointerMove(at(event))
      : undefined,
    onResponderRelease: (event: GestureResponderEvent) => {
      const point = at(event);
      const began = start.current;
      start.current = null;
      onPointerUp?.(point);
      if (
        began &&
        Math.hypot(point.x - began.x, point.y - began.y) <= CLICK_SLOP
      ) {
        onClick?.(point);
      }
    },
    onResponderTerminate: () => {
      start.current = null;
    },
  };
}
