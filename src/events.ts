/**
 * The events shared code receives from `@sudobility/ui` components (plan
 * decision 13): the fields both platforms provide, and no others.
 *
 * On web the components pass React's own events, which have all of these and
 * more; `@sudobility/components-rn` builds objects with exactly these (its
 * `lib/web-events.ts`). A handler typed with these types is therefore
 * accepted by both, and reading a field outside them is a type error in
 * shared code instead of an `undefined` on a phone.
 */

/** What every event has. */
export interface UiEvent {
  readonly type: string;
  readonly timeStamp: number;
  readonly defaultPrevented: boolean;
  /** Stops what the component does next (see each component). */
  preventDefault(): void;
  /** Stops an enclosing pressable component handling the same press. */
  stopPropagation(): void;
  isDefaultPrevented(): boolean;
  isPropagationStopped(): boolean;
}

/** `onClick`, `onPointerDown`, `onPointerUp`. */
export interface UiPointerEvent extends UiEvent {
  /** Coordinates in CSS pixels / points, relative to the window. */
  readonly clientX: number;
  readonly clientY: number;
  readonly pageX: number;
  readonly pageY: number;
  readonly button: number;
  readonly altKey: boolean;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly shiftKey: boolean;
}

/** The field a change, key or focus event targets. */
export interface UiFieldTarget<Value = string> {
  readonly value: Value;
  readonly name?: string;
  readonly id?: string;
}

/** `onChange` of a text field: read `e.target.value`. */
export interface UiChangeEvent<Value = string> extends UiEvent {
  readonly target: UiFieldTarget<Value>;
}

/** `onChange` of a checkbox or switch that passes an event. */
export interface UiCheckedChangeEvent extends UiEvent {
  readonly target: UiFieldTarget<string> & { readonly checked: boolean };
}

/** `onKeyDown` of a text field. */
export interface UiKeyboardEvent extends UiEvent {
  /** The web's key name: `'a'`, `'Enter'`, `'Backspace'`, … */
  readonly key: string;
  /**
   * The field. `currentTarget`, not `target`: React types a keyboard
   * event's `target` as a bare `EventTarget`.
   */
  readonly currentTarget: UiFieldTarget<string>;
  readonly altKey: boolean;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly shiftKey: boolean;
}

/**
 * `onFocus`, `onBlur` and `onSelect` of a text field. The field is
 * `currentTarget`: React types `onSelect`'s `target` as a bare `EventTarget`.
 */
export interface UiFieldEvent extends UiEvent {
  readonly currentTarget: UiFieldTarget<string> & {
    readonly selectionStart: number | null;
    readonly selectionEnd: number | null;
  };
}

/** A handler: `unknown` return, so `async` handlers are accepted. */
export type UiHandler<Event> = (event: Event) => unknown;
