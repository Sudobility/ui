// react-reconciler ships no types; tests/canvas.host.ts uses this much of it.
declare module 'react-reconciler' {
  type Container = object;
  type Renderer = {
    createContainer(
      root: object,
      tag: number,
      hydrationCallbacks: null,
      isStrictMode: boolean,
      concurrentUpdatesByDefaultOverride: null,
      identifierPrefix: string,
      onUncaughtError: (error: unknown) => void,
      onCaughtError: (error: unknown) => void,
      onRecoverableError: (error: unknown) => void,
      transitionCallbacks: null
    ): Container;
    updateContainerSync(
      element: unknown,
      container: Container,
      parent: null,
      callback: null
    ): void;
    flushSyncWork(): void;
    flushPassiveEffects(): void;
    flushSyncFromReconciler(action: () => void): void;
  };
  export default function Reconciler(config: never): Renderer;
}
declare module 'react-reconciler/constants.js' {
  export const DefaultEventPriority: number;
}
