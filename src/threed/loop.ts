/**
 * The frame loop of `Scene3D`, the same on every platform: frames are paced
 * by whatever `request` is (the browser's `requestAnimationFrame`, or
 * react-native-webgpu's), and drawn either on demand or continuously. No
 * three.js and no React here, so it runs in a test as it is.
 */
export type FrameLoopOptions = {
  request: (callback: (time: number) => void) => number;
  cancel: (handle: number) => void;
  /** Draws one frame. `delta` is seconds since the last one drawn; 0 at first. */
  draw: (time: number, delta: number) => void;
};

export type FrameLoop = {
  /** Asks for one frame. Calls before it is drawn fold into it. */
  invalidate(): void;
  /** Continuous drawing on or off. Turning it on asks for a frame. */
  setContinuous(continuous: boolean): void;
  /** Cancels a pending frame. The loop can be asked again afterwards. */
  stop(): void;
};

export function createFrameLoop({
  request,
  cancel,
  draw,
}: FrameLoopOptions): FrameLoop {
  let pending: number | null = null;
  let continuous = false;
  let last: number | null = null;

  const schedule = () => {
    if (pending === null) pending = request(frame);
  };

  function frame(time: number) {
    pending = null;
    const delta = last === null ? 0 : Math.max(0, (time - last) / 1000);
    last = time;
    // Asked for first, so a draw that throws does not end a continuous loop,
    // and an `invalidate()` from inside the draw waits for the next frame.
    if (continuous) schedule();
    draw(time, delta);
  }

  return {
    invalidate: schedule,
    setContinuous(next) {
      continuous = next;
      if (next) schedule();
    },
    stop() {
      if (pending !== null) cancel(pending);
      pending = null;
      // A loop that starts again does not count the pause as one long frame.
      last = null;
    },
  };
}

/** The camera kept to the surface's shape, if it is one with an aspect. */
export function fitCamera(
  camera: object,
  size: { width: number; height: number }
): void {
  const perspective = camera as {
    isPerspectiveCamera?: boolean;
    aspect: number;
    updateProjectionMatrix(): void;
  };
  if (!perspective.isPerspectiveCamera || size.height <= 0) return;
  const aspect = size.width / size.height;
  if (perspective.aspect === aspect) return;
  perspective.aspect = aspect;
  perspective.updateProjectionMatrix();
}
