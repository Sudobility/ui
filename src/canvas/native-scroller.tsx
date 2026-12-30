/// <reference types="nativewind/types" />
/**
 * `CanvasScroller` on React Native: `ScrollView`s over an empty spacer of the
 * content's size, with the children pinned under them, viewport-sized and
 * taking no touch. The spacer carries the touch, so scrolling still works
 * and a tap is told from a scroll by time and travel.
 */
import { forwardRef, useImperativeHandle, useRef, useState } from 'react';
import {
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import type {
  GestureResponderEvent,
  LayoutChangeEvent,
  NativeScrollEvent,
  NativeSyntheticEvent,
} from 'react-native';

import type {
  CanvasScrollOffset,
  CanvasScrollerHandle,
  CanvasScrollerPointerEvent,
  CanvasScrollerProps,
  CanvasSize,
} from './contract';
import { CLICK_SLOP, LONG_PRESS_MS } from './layers';

/** How often a scroll reports. 16 ms is one frame; more is wasted painting. */
const SCROLL_EVENT_THROTTLE = 16;

/** A mouse surface: its presses come from `Pressable`, not from touches. */
const MOUSE = Platform.OS === 'windows';

export const CanvasScroller = forwardRef<
  CanvasScrollerHandle,
  CanvasScrollerProps
>(function CanvasScroller(
  {
    contentWidth,
    contentHeight,
    horizontal = false,
    contentInsetRight = 0,
    onScroll,
    onResize,
    onContentSize,
    onClick,
    onLongPress,
    onPointerDown,
    onPointerMove,
    onPointerUp,
    onPointerCancel,
    children,
    overlay,
    className,
    'aria-label': ariaLabel,
    testID,
  },
  ref
) {
  const vertical = useRef<ScrollView>(null);
  const sideways = useRef<ScrollView>(null);
  const [viewport, setViewport] = useState<CanvasSize | null>(null);
  const measured = useRef<CanvasSize | null>(null);
  const offset = useRef<CanvasScrollOffset>({ left: 0, top: 0 });
  const content = useRef({ width: 0, height: 0 });

  const handlers = useRef({ onScroll, onContentSize });
  handlers.current = { onScroll, onContentSize };

  /** Reports the offset once, however many times it is noticed. */
  const report = (next: CanvasScrollOffset) => {
    if (next.left === offset.current.left && next.top === offset.current.top)
      return;
    offset.current = next;
    handlers.current.onScroll?.(next);
  };

  useImperativeHandle(
    ref,
    () => ({
      scrollTo: ({ left, top, animated = false }) => {
        if (top !== undefined) vertical.current?.scrollTo({ y: top, animated });
        if (left !== undefined)
          sideways.current?.scrollTo({ x: left, animated });
        if (animated) return;
        // Told now: a scroll view moved from code may send no scroll event
        // (a window behind another app), or send it frames later.
        const size = measured.current;
        const limit = (value: number, extent: number, view: number) =>
          Math.max(0, Math.min(value, Math.max(0, extent - view)));
        report({
          left:
            left === undefined || !size
              ? offset.current.left
              : limit(left, content.current.width, size.width),
          top:
            top === undefined || !size
              ? offset.current.top
              : limit(top, content.current.height, size.height),
        });
      },
      offset: () => offset.current,
      viewport: () => measured.current,
    }),
    // `report` reads refs only.

    []
  );

  const onLayout = (event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    const last = measured.current;
    if (last && last.width === width && last.height === height) return;
    const next = { width, height };
    measured.current = next;
    setViewport(next);
    onResize?.(next);
  };

  // The spacer scrolls with the content, so its touch is in content
  // coordinates.
  const at = (event: GestureResponderEvent): CanvasScrollerPointerEvent => {
    const { locationX, locationY, pageX, pageY } = event.nativeEvent;
    return {
      x: locationX - offset.current.left,
      y: locationY - offset.current.top,
      contentX: locationX,
      contentY: locationY,
      pageX,
      pageY,
      button: 0,
      shiftKey: false,
      altKey: false,
      metaKey: false,
      ctrlKey: false,
    };
  };

  /*
    Where and when the press began. Travel is measured in page coordinates,
    never the spacer's own: the spacer scrolls with the finger, so during a
    scroll its `location` barely moves and a flick that came to rest would
    read as a tap. Nothing here claims the responder: that would take the
    scroll with it.
  */
  const press = useRef<{ x: number; y: number; at: number } | null>(null);
  const touches = MOUSE
    ? {
        onPress: onClick
          ? (event: GestureResponderEvent) => onClick(at(event))
          : undefined,
        onLongPress: onLongPress
          ? (event: GestureResponderEvent) => onLongPress(at(event))
          : undefined,
        onPressIn: onPointerDown
          ? (event: GestureResponderEvent) => onPointerDown(at(event))
          : undefined,
        onPressOut: onPointerUp
          ? (event: GestureResponderEvent) => onPointerUp(at(event))
          : undefined,
      }
    : {
        onTouchStart: (event: GestureResponderEvent) => {
          const { pageX, pageY } = event.nativeEvent;
          press.current = { x: pageX, y: pageY, at: Date.now() };
          onPointerDown?.(at(event));
        },
        onTouchMove: onPointerMove
          ? (event: GestureResponderEvent) => onPointerMove(at(event))
          : undefined,
        onTouchEnd: (event: GestureResponderEvent) => {
          const began = press.current;
          press.current = null;
          onPointerUp?.(at(event));
          if (!began) return;
          const { pageX, pageY } = event.nativeEvent;
          if (Math.hypot(pageX - began.x, pageY - began.y) > CLICK_SLOP) return;
          if (Date.now() - began.at >= LONG_PRESS_MS) onLongPress?.(at(event));
          else onClick?.(at(event));
        },
        onTouchCancel: () => {
          press.current = null;
          onPointerCancel?.();
        },
      };
  const Surface = MOUSE ? Pressable : View;

  const spacer = (
    <Surface
      style={{
        height: contentHeight,
        width: horizontal ? contentWidth : undefined,
        // A press below a short content still lands on the scroller.
        minHeight: viewport?.height,
      }}
      {...touches}
    >
      {overlay}
    </Surface>
  );

  return (
    <View
      className={className}
      style={styles.fill}
      testID={testID}
      onLayout={onLayout}
      accessibilityLabel={ariaLabel}
    >
      <View
        style={[styles.pinned, viewport ? { height: viewport.height } : null]}
        pointerEvents='none'
      >
        {typeof children === 'function'
          ? viewport
            ? children(viewport)
            : null
          : children}
      </View>
      <ScrollView
        ref={vertical}
        style={styles.fill}
        scrollEventThrottle={SCROLL_EVENT_THROTTLE}
        onScroll={(event: NativeSyntheticEvent<NativeScrollEvent>) =>
          report({
            left: offset.current.left,
            top: event.nativeEvent.contentOffset.y,
          })
        }
        onContentSizeChange={(width: number, height: number) => {
          content.current = {
            width: horizontal ? content.current.width : width,
            height,
          };
          handlers.current.onContentSize?.(content.current);
        }}
      >
        {horizontal ? (
          <ScrollView
            ref={sideways}
            horizontal
            scrollEventThrottle={SCROLL_EVENT_THROTTLE}
            // The last of the content scrolls clear of a cutout, and the
            // indicator stays inboard of it (iOS).
            contentInset={{ right: contentInsetRight }}
            scrollIndicatorInsets={{ right: contentInsetRight }}
            onScroll={(event: NativeSyntheticEvent<NativeScrollEvent>) =>
              report({
                left: event.nativeEvent.contentOffset.x,
                top: offset.current.top,
              })
            }
            onContentSizeChange={(width: number) => {
              content.current = { width, height: content.current.height };
              handlers.current.onContentSize?.(content.current);
            }}
          >
            {spacer}
          </ScrollView>
        ) : (
          spacer
        )}
      </ScrollView>
    </View>
  );
});

const styles = StyleSheet.create({
  fill: { flex: 1 },
  // An explicit height when known: on React Native Windows a top/bottom
  // pair does not always resolve to one for a native view inside.
  pinned: {
    position: 'absolute',
    left: 0,
    top: 0,
    right: 0,
    bottom: 0,
    overflow: 'hidden',
  },
});
