/**
 * A minimal React renderer for the canvas component tests: host elements
 * become plain objects made by the test (a stand-in `<canvas>`, a stand-in
 * React Native `View`), so the web and native canvases mount in node with
 * their refs, effects and handlers, and a test can count renders and call
 * the handlers.
 */
import type { ReactNode } from 'react';
import Reconciler from 'react-reconciler';
import { DefaultEventPriority } from 'react-reconciler/constants.js';

export type HostNode = {
  type: string;
  props: Record<string, any>;
  children: HostNode[];
  parent: HostNode | null;
  [member: string]: any;
};

/** Makes the object React hands to a `ref` for one host element. */
export type HostFactory = (
  type: string,
  props: Record<string, any>
) => Record<string, any>;

function detach(parent: HostNode, child: HostNode) {
  const index = parent.children.indexOf(child);
  if (index >= 0) parent.children.splice(index, 1);
  child.parent = null;
}

function attach(parent: HostNode, child: HostNode, before?: HostNode) {
  if (child.parent) detach(child.parent, child);
  const index = before ? parent.children.indexOf(before) : -1;
  if (index >= 0) parent.children.splice(index, 0, child);
  else parent.children.push(child);
  child.parent = parent;
}

export function createHost(factory: HostFactory = () => ({})) {
  let priority = DefaultEventPriority;
  let commits = 0;
  const reconciler = Reconciler({
    supportsMutation: true,
    supportsPersistence: false,
    supportsHydration: false,
    isPrimaryRenderer: true,
    noTimeout: -1,
    scheduleTimeout: setTimeout,
    cancelTimeout: clearTimeout,
    supportsMicrotasks: true,
    scheduleMicrotask: globalThis.queueMicrotask,
    createInstance: (type: string, props: Record<string, any>) => {
      const { children: _children, ...rest } = props;
      // The test's object is the element itself, so what it refers to
      // (a context's `canvas`) is what React hands to a ref.
      return Object.assign(factory(type, rest), {
        type,
        props: rest,
        children: [],
        parent: null,
      }) as HostNode;
    },
    createTextInstance: (text: string) => ({
      type: '#text',
      props: { text },
      children: [],
      parent: null,
    }),
    appendInitialChild: attach,
    appendChild: attach,
    appendChildToContainer: attach,
    insertBefore: attach,
    insertInContainerBefore: attach,
    removeChild: detach,
    removeChildFromContainer: detach,
    finalizeInitialChildren: () => false,
    commitUpdate: (
      node: HostNode,
      _type: string,
      _previous: object,
      next: Record<string, any>
    ) => {
      const { children: _children, ...rest } = next;
      node.props = rest;
    },
    commitTextUpdate: (node: HostNode, _old: string, text: string) => {
      node.props = { text };
    },
    shouldSetTextContent: () => false,
    getRootHostContext: () => ({}),
    getChildHostContext: (context: object) => context,
    getPublicInstance: (node: HostNode) => node,
    prepareForCommit: () => null,
    resetAfterCommit: () => {
      commits += 1;
    },
    preparePortalMount: () => undefined,
    clearContainer: (container: HostNode) => {
      container.children.length = 0;
    },
    getInstanceFromNode: () => null,
    beforeActiveInstanceBlur: () => undefined,
    afterActiveInstanceBlur: () => undefined,
    prepareScopeUpdate: () => undefined,
    getInstanceFromScope: () => null,
    detachDeletedInstance: () => undefined,
    setCurrentUpdatePriority: (next: number) => {
      priority = next;
    },
    getCurrentUpdatePriority: () => priority,
    resolveUpdatePriority: () => priority || DefaultEventPriority,
    shouldAttemptEagerTransition: () => false,
    trackSchedulerEvent: () => undefined,
    resolveEventType: () => null,
    resolveEventTimeStamp: () => -1.1,
    requestPostPaintCallback: () => undefined,
    maySuspendCommit: () => false,
    preloadInstance: () => true,
    startSuspendingCommit: () => undefined,
    suspendInstance: () => undefined,
    waitForCommitToBeReady: () => null,
    NotPendingTransition: null,
    HostTransitionContext: null,
    resetFormInstance: () => undefined,
  } as never);

  const root: HostNode = {
    type: '#root',
    props: {},
    children: [],
    parent: null,
  };
  const container = reconciler.createContainer(
    root,
    0,
    null,
    false,
    null,
    '',
    error => {
      throw error;
    },
    error => {
      throw error;
    },
    () => undefined,
    null
  );

  const flush = () => {
    reconciler.flushSyncWork();
    reconciler.flushPassiveEffects();
    reconciler.flushSyncWork();
  };

  return {
    root,
    /** Renders, and runs every effect before it returns. */
    render(element: ReactNode) {
      reconciler.updateContainerSync(element, container, null, null);
      flush();
    },
    /** Runs `action` and every render and effect it leads to. */
    act(action: () => void) {
      reconciler.flushSyncFromReconciler(action);
      flush();
    },
    unmount() {
      reconciler.updateContainerSync(null, container, null, null);
      flush();
    },
    /** How many times React has committed anything to this tree. */
    commits: () => commits,
    /** Every host element of a type, in document order. */
    all(type: string): HostNode[] {
      const found: HostNode[] = [];
      const visit = (node: HostNode) => {
        if (node.type === type) found.push(node);
        node.children.forEach(visit);
      };
      visit(root);
      return found;
    },
    /** The first host element with this test id (`data-testid` or `testID`). */
    byTestId(id: string): HostNode | null {
      let found: HostNode | null = null;
      const visit = (node: HostNode) => {
        if (found) return;
        if (node.props['data-testid'] === id || node.props.testID === id) {
          found = node;
          return;
        }
        node.children.forEach(visit);
      };
      visit(root);
      return found;
    },
  };
}

/** `requestAnimationFrame`, run by hand: `frame()` calls what is waiting. */
export function manualFrames() {
  let next = 1;
  let waiting = new Map<number, (time: number) => void>();
  return {
    request(callback: (time: number) => void) {
      const id = next;
      next += 1;
      waiting.set(id, callback);
      return id;
    },
    cancel(id: number) {
      waiting.delete(id);
    },
    waiting: () => waiting.size,
    frame() {
      const due = waiting;
      waiting = new Map();
      for (const callback of due.values()) callback(performance.now());
    },
  };
}
