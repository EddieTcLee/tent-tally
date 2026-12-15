/** Running heavy work after the browser has had a chance to paint, once per burst of requests. */

export interface Timers {
  setTimeout(fn: () => void, ms: number): number;
  clearTimeout(id: number): void;
  requestAnimationFrame(fn: () => void): number;
  cancelAnimationFrame(id: number): void;
}

const browserTimers: Timers = {
  setTimeout: (fn, ms) => window.setTimeout(fn, ms),
  clearTimeout: (id) => window.clearTimeout(id),
  requestAnimationFrame: (fn) => window.requestAnimationFrame(fn),
  cancelAnimationFrame: (id) => window.cancelAnimationFrame(id),
};

export interface Deferred {
  /**
   * Runs the task once `delay` ms have passed without another schedule() and the next frame has been
   * painted. Scheduling again before it runs restarts the wait, so a burst of requests runs it once.
   */
  schedule(delay: number): void;
  cancel(): void;
  readonly pending: boolean;
}

export function deferAfterPaint(task: () => void, timers: Timers = browserTimers): Deferred {
  let wait: number | undefined;
  let frame: number | undefined;
  let run: number | undefined;

  function cancel() {
    if (wait !== undefined) timers.clearTimeout(wait);
    if (frame !== undefined) timers.cancelAnimationFrame(frame);
    if (run !== undefined) timers.clearTimeout(run);
    wait = frame = run = undefined;
  }

  return {
    schedule(delay) {
      cancel();
      wait = timers.setTimeout(() => {
        wait = undefined;
        frame = timers.requestAnimationFrame(() => {
          frame = undefined;
          // A task queued from a frame callback runs after that frame has been painted.
          run = timers.setTimeout(() => {
            run = undefined;
            task();
          }, 0);
        });
      }, delay);
    },
    cancel,
    get pending() {
      return wait !== undefined || frame !== undefined || run !== undefined;
    },
  };
}
