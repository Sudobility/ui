import { OrthographicCamera, PerspectiveCamera } from 'three';
import { describe, expect, it } from 'vitest';

import { createFrameLoop, fitCamera } from '../src/threed/loop';

// The frame loop of `Scene3D` on a hand-cranked display: `tick(time)` is one
// frame of it. Drawing itself needs a GPU and is not covered here.
function display() {
  let next = 1;
  const waiting = new Map<number, (time: number) => void>();
  const drawn: { time: number; delta: number }[] = [];
  return {
    drawn,
    waiting,
    request: (callback: (time: number) => void) => {
      waiting.set(next, callback);
      return next++;
    },
    cancel: (handle: number) => {
      waiting.delete(handle);
    },
    tick(time: number) {
      const callbacks = [...waiting.values()];
      waiting.clear();
      for (const callback of callbacks) callback(time);
    },
  };
}

describe('createFrameLoop', () => {
  it('draws nothing until asked, and one frame for any number of asks', () => {
    const screen = display();
    const loop = createFrameLoop({
      ...screen,
      draw: (time, delta) => screen.drawn.push({ time, delta }),
    });
    screen.tick(0);
    expect(screen.drawn).toEqual([]);

    loop.invalidate();
    loop.invalidate();
    loop.invalidate();
    expect(screen.waiting.size).toBe(1);
    screen.tick(16);
    expect(screen.drawn).toEqual([{ time: 16, delta: 0 }]);

    // Idle again: an on-demand loop asks for no frame of its own.
    screen.tick(32);
    expect(screen.drawn).toHaveLength(1);
    expect(screen.waiting.size).toBe(0);
  });

  it('reports the seconds between drawn frames', () => {
    const screen = display();
    const loop = createFrameLoop({
      ...screen,
      draw: (time, delta) => screen.drawn.push({ time, delta }),
    });
    loop.invalidate();
    screen.tick(1000);
    loop.invalidate();
    screen.tick(1250);
    expect(screen.drawn[1]).toEqual({ time: 1250, delta: 0.25 });
  });

  it('draws every frame while continuous, and stops when it is turned off', () => {
    const screen = display();
    const loop = createFrameLoop({
      ...screen,
      draw: (time, delta) => screen.drawn.push({ time, delta }),
    });
    loop.setContinuous(true);
    screen.tick(0);
    screen.tick(10);
    screen.tick(20);
    expect(screen.drawn.map(frame => frame.time)).toEqual([0, 10, 20]);

    loop.setContinuous(false);
    // The frame already asked for is still drawn; none follows it.
    screen.tick(30);
    screen.tick(40);
    expect(screen.drawn.map(frame => frame.time)).toEqual([0, 10, 20, 30]);
  });

  it('gives an invalidate from inside a draw the next frame', () => {
    const screen = display();
    let again = true;
    const loop = createFrameLoop({
      ...screen,
      draw: (time, delta) => {
        screen.drawn.push({ time, delta });
        if (again) loop.invalidate();
        again = false;
      },
    });
    loop.invalidate();
    screen.tick(0);
    expect(screen.drawn).toHaveLength(1);
    screen.tick(16);
    expect(screen.drawn).toHaveLength(2);
    screen.tick(32);
    expect(screen.drawn).toHaveLength(2);
  });

  it('keeps a continuous loop going when a draw throws', () => {
    const screen = display();
    let calls = 0;
    const loop = createFrameLoop({
      ...screen,
      draw: () => {
        calls++;
        if (calls === 1) throw new Error('lost device');
      },
    });
    loop.setContinuous(true);
    expect(() => screen.tick(0)).toThrow('lost device');
    screen.tick(16);
    expect(calls).toBe(2);
  });

  it('cancels the pending frame on stop and starts clean afterwards', () => {
    const screen = display();
    const loop = createFrameLoop({
      ...screen,
      draw: (time, delta) => screen.drawn.push({ time, delta }),
    });
    loop.invalidate();
    screen.tick(100);
    loop.invalidate();
    loop.stop();
    expect(screen.waiting.size).toBe(0);
    screen.tick(200);
    expect(screen.drawn).toHaveLength(1);

    // The pause is not one long frame.
    loop.invalidate();
    screen.tick(5000);
    expect(screen.drawn[1]).toEqual({ time: 5000, delta: 0 });
  });
});

describe('fitCamera', () => {
  it("keeps a perspective camera's aspect to the surface", () => {
    const camera = new PerspectiveCamera(70, 1, 0.1, 100);
    const before = camera.projectionMatrix.clone();
    fitCamera(camera, { width: 800, height: 400 });
    expect(camera.aspect).toBe(2);
    expect(camera.projectionMatrix.equals(before)).toBe(false);
  });

  it('leaves an unsized surface and other cameras alone', () => {
    const camera = new PerspectiveCamera(70, 1.5, 0.1, 100);
    fitCamera(camera, { width: 0, height: 0 });
    expect(camera.aspect).toBe(1.5);

    const flat = new OrthographicCamera(-1, 1, 1, -1);
    const before = flat.projectionMatrix.clone();
    fitCamera(flat, { width: 800, height: 400 });
    expect(flat.projectionMatrix.equals(before)).toBe(true);
  });
});
