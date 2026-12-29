/**
 * Type-level checks that an implementation module matches its contract:
 * it exports every contract name, nothing else, and each export is
 * assignable to the contract's type (so a component accepts every prop the
 * contract promises). They run in `tsc` (`bun run typecheck`): a drift is a
 * compile error naming the export.
 */

/** Contract names the implementation does not export. */
export type Missing<Impl, Contract> = Exclude<keyof Contract, keyof Impl>;

/** Exports the contract does not list: shared code would not see them. */
export type Extra<Impl, Contract> = Exclude<keyof Impl, keyof Contract>;

/**
 * Exports whose type does not satisfy the contract's. Both sides are wrapped
 * in a tuple so the comparison is one check per export: unwrapped, a module
 * whose exports include unions (React 19 contexts, overloaded hooks) made the
 * whole result `any`.
 */
export type Mismatched<Impl, Contract> = {
  [K in keyof Contract]: K extends keyof Impl
    ? [Impl[K]] extends [Contract[K]]
      ? never
      : K
    : never;
}[keyof Contract];

/** Compiles only when `T` is `never`; otherwise names the offenders. */
export type None<T extends never> = T;

/**
 * Every offence as a labelled string (`missing: Button`, `extra: Foo`,
 * `mismatched: Card`); `never` when the module matches its contract. Wrap it
 * in `None<...>` at the use site so the compiler names what is wrong.
 */
export type Offences<Impl, Contract> =
  | `missing: ${Missing<Impl, Contract> & string}`
  | `extra: ${Extra<Impl, Contract> & string}`
  | `mismatched: ${Mismatched<Impl, Contract> & string}`;
