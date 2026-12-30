/**
 * `CanvasScroller` on the web: a scroll box whose content is an empty spacer
 * of the content's size, with the children pinned to the box's top-left
 * corner by a zero-sized sticky anchor. The spacer takes the pointer.
 */
import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import type {
  MouseEvent as ReactMouseEvent,
  PointerEvent as ReactPointerEvent,
} from 'react';

import type {
  CanvasScrollOffset,
  CanvasScrollerHandle,
  CanvasScrollerPointerEvent,
  CanvasScrollerProps,
  CanvasSize,
} from './contract';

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
  const box = useRef<HTMLDivElement>(null);
  const [viewport, setViewport] = useState<CanvasSize | null>(null);
  const measured = useRef<CanvasSize | null>(null);
  const reported = useRef<CanvasScrollOffset>({ left: 0, top: 0 });

  const handlers = useRef({ onScroll, onResize, onContentSize });
  handlers.current = { onScroll, onResize, onContentSize };

  const offset = (): CanvasScrollOffset => ({
    left: box.current?.scrollLeft ?? 0,
    top: box.current?.scrollTop ?? 0,
  });

  /** Reports the offset once, however many times it is noticed. */
  const report = () => {
    const now = offset();
    if (now.left === reported.current.left && now.top === reported.current.top)
      return;
    reported.current = now;
    handlers.current.onScroll?.(now);
  };

  useLayoutEffect(() => {
    const element = box.current;
    if (!element) return;
    const measure = () => {
      const next = {
        width: element.clientWidth,
        height: element.clientHeight,
      };
      const last = measured.current;
      if (last && last.width === next.width && last.height === next.height)
        return;
      measured.current = next;
      setViewport(next);
      handlers.current.onResize?.(next);
    };
    measure();
    if (typeof globalThis.ResizeObserver === 'undefined') return;
    const observer = new globalThis.ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const width = horizontal ? contentWidth + contentInsetRight : 0;
  useLayoutEffect(() => {
    if (contentHeight <= 0) return;
    handlers.current.onContentSize?.({
      width: horizontal ? width : (measured.current?.width ?? 0),
      height: contentHeight,
    });
  }, [horizontal, width, contentHeight]);

  useImperativeHandle(
    ref,
    () => ({
      scrollTo: ({ left, top, animated }) => {
        const element = box.current;
        if (!element) return;
        if (animated && typeof element.scrollTo === 'function') {
          element.scrollTo({ left, top, behavior: 'smooth' });
          return;
        }
        if (left !== undefined) element.scrollLeft = left;
        if (top !== undefined) element.scrollTop = top;
        report();
      },
      offset,
      viewport: () => measured.current,
    }),
    // `report` and `offset` read refs only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  const at = (
    event: ReactMouseEvent<HTMLDivElement> | ReactPointerEvent<HTMLDivElement>
  ): CanvasScrollerPointerEvent => {
    const rect = box.current?.getBoundingClientRect();
    const x = event.clientX - (rect?.left ?? 0);
    const y = event.clientY - (rect?.top ?? 0);
    const scrolled = offset();
    return {
      x,
      y,
      contentX: x + scrolled.left,
      contentY: y + scrolled.top,
      pageX: event.clientX,
      pageY: event.clientY,
      button: event.button,
      shiftKey: event.shiftKey,
      altKey: event.altKey,
      metaKey: event.metaKey,
      ctrlKey: event.ctrlKey,
    };
  };

  // A drag goes on outside the box: the pointer is kept while it is down.
  const captured = useRef<number | null>(null);
  useEffect(
    () => () => {
      captured.current = null;
    },
    []
  );
  const tracks = Boolean(onPointerDown || onPointerMove || onPointerUp);

  return (
    <div
      ref={box}
      className={className}
      data-testid={testID}
      onScroll={report}
      style={{
        position: 'relative',
        flex: '1 1 0%',
        minWidth: 0,
        minHeight: 0,
        overflowX: horizontal ? 'auto' : 'hidden',
        overflowY: 'auto',
        overscrollBehavior: 'contain',
      }}
    >
      <div
        role={ariaLabel ? 'application' : undefined}
        aria-label={ariaLabel}
        tabIndex={ariaLabel ? 0 : undefined}
        style={{
          position: 'relative',
          width: horizontal ? width : '100%',
          minWidth: '100%',
          height: contentHeight,
          minHeight: '100%',
        }}
        onClick={onClick ? event => onClick(at(event)) : undefined}
        onContextMenu={
          onLongPress
            ? event => {
                event.preventDefault();
                onLongPress(at(event));
              }
            : undefined
        }
        onPointerDown={
          tracks
            ? event => {
                if (onPointerMove) {
                  captured.current = event.pointerId;
                  event.currentTarget.setPointerCapture?.(event.pointerId);
                }
                onPointerDown?.(at(event));
              }
            : undefined
        }
        onPointerMove={
          onPointerMove ? event => onPointerMove(at(event)) : undefined
        }
        onPointerUp={
          tracks
            ? event => {
                if (captured.current === event.pointerId) {
                  captured.current = null;
                  event.currentTarget.releasePointerCapture?.(event.pointerId);
                }
                onPointerUp?.(at(event));
              }
            : undefined
        }
        onPointerCancel={
          tracks
            ? () => {
                captured.current = null;
                onPointerCancel?.();
              }
            : undefined
        }
      >
        <div
          aria-hidden='true'
          style={{
            position: 'sticky',
            left: 0,
            top: 0,
            width: 0,
            height: 0,
            overflow: 'visible',
            pointerEvents: 'none',
          }}
        >
          {typeof children === 'function'
            ? viewport
              ? children(viewport)
              : null
            : children}
        </div>
        {overlay}
      </div>
    </div>
  );
});
