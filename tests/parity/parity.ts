// Every implementation entry against its contract. See ./check.ts.
import type * as Root from '../../src/contract';
import type * as RootWeb from '../../src/index.web';
import type * as RootNative from '../../src/index.native';
import type * as Components from '../../src/components/contract';
import type * as ComponentsWeb from '../../src/components/index.web';
import type * as ComponentsNative from '../../src/components/index.native';
import type * as Subscription from '../../src/components/subscription/contract';
import type * as SubscriptionWeb from '../../src/components/subscription/index.web';
import type * as SubscriptionNative from '../../src/components/subscription/index.native';
import type * as Entity from '../../src/components/entity/contract';
import type * as EntityWeb from '../../src/components/entity/index.web';
import type * as EntityNative from '../../src/components/entity/index.native';
import type * as Ratelimit from '../../src/components/ratelimit/contract';
import type * as RatelimitWeb from '../../src/components/ratelimit/index.web';
import type * as RatelimitNative from '../../src/components/ratelimit/index.native';
import type * as Web3 from '../../src/components/web3/contract';
import type * as Web3Web from '../../src/components/web3/index.web';
import type * as Web3Native from '../../src/components/web3/index.native';
import type * as Blocks from '../../src/building_blocks/contract';
import type * as BlocksWeb from '../../src/building_blocks/index.web';
import type * as BlocksNative from '../../src/building_blocks/index.native';
import type * as Firebase from '../../src/building_blocks/firebase.contract';
import type * as FirebaseWeb from '../../src/building_blocks/firebase.web';
import type * as FirebaseNative from '../../src/building_blocks/firebase.native';
import type * as Canvas from '../../src/canvas/contract';
import type * as CanvasWeb from '../../src/canvas/index.web';
import type * as CanvasNative from '../../src/canvas/index.native';
import type * as Threed from '../../src/threed/contract';
import type * as ThreedWeb from '../../src/threed/index.web';
import type * as ThreedNative from '../../src/threed/index.native';

import type { None, Offences } from './check';

export type Checks = [
  None<Offences<typeof RootWeb, typeof Root>>,
  None<Offences<typeof RootNative, typeof Root>>,
  None<Offences<typeof ComponentsWeb, typeof Components>>,
  None<Offences<typeof ComponentsNative, typeof Components>>,
  None<Offences<typeof SubscriptionWeb, typeof Subscription>>,
  None<Offences<typeof SubscriptionNative, typeof Subscription>>,
  None<Offences<typeof EntityWeb, typeof Entity>>,
  None<Offences<typeof EntityNative, typeof Entity>>,
  None<Offences<typeof RatelimitWeb, typeof Ratelimit>>,
  None<Offences<typeof RatelimitNative, typeof Ratelimit>>,
  None<Offences<typeof Web3Web, typeof Web3>>,
  None<Offences<typeof Web3Native, typeof Web3>>,
  None<Offences<typeof BlocksWeb, typeof Blocks>>,
  None<Offences<typeof BlocksNative, typeof Blocks>>,
  None<Offences<typeof FirebaseWeb, typeof Firebase>>,
  None<Offences<typeof FirebaseNative, typeof Firebase>>,
  None<Offences<typeof CanvasWeb, typeof Canvas>>,
  None<Offences<typeof CanvasNative, typeof Canvas>>,
  None<Offences<typeof ThreedWeb, typeof Threed>>,
  None<Offences<typeof ThreedNative, typeof Threed>>,
];
