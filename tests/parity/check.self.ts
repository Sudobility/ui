// The checks of ./check.ts must reject each kind of drift: if one of these
// stops being an error, `@ts-expect-error` fails the typecheck.
import type { None, Offences } from './check';

type Contract = { Button: (props: { title: string }) => null };
type UnionImpl = {
  Button:
    ((props: { title: string }) => null) | ((props: { label: number }) => null);
};

export type SelfChecks = [
  None<Offences<Contract, Contract>>,
  // @ts-expect-error missing: Button
  None<Offences<object, Contract>>,
  // @ts-expect-error extra: Card
  None<Offences<Contract & { Card: () => null }, Contract>>,
  // @ts-expect-error mismatched: Button (requires a prop the contract lacks)
  None<Offences<{ Button: (props: { label: number }) => null }, Contract>>,
  // @ts-expect-error mismatched: Button (one member of a union export does not fit)
  None<Offences<UnionImpl, Contract>>,
];
