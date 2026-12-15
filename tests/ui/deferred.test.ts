import { describe, expect, it } from 'vitest';
import { deferAfterPaint, type Timers } from '../../src/ui/deferred';

/** Hand-driven timers: `advance` fires due timeouts, `paint` runs pending frame callbacks. */
function fakeTimers() {
  let now = 0;
  let seq = 0;
  const timeouts = new Map<number, { at: number; fn: () => void }>();
  const frames = new Map<number, () => void>();
  const timers: Timers = {
    setTimeout: (fn, ms) => (timeouts.set(++seq, { at: now + ms, fn }), seq),
    clearTimeout: (id) => void timeouts.delete(id),
    requestAnimationFrame: (fn) => (frames.set(++seq, fn), seq),
    cancelAnimationFrame: (id) => void frames.delete(id),
  };
  const advance = (ms: number) => {
    now += ms;
    for (const [id, t] of [...timeouts].sort((a, b) => a[1].at - b[1].at)) {
      if (t.at > now || !timeouts.has(id)) continue;
      timeouts.delete(id);
      t.fn();
    }
  };
  const paint = () => {
    const due = [...frames];
    frames.clear();
    for (const [, fn] of due) fn();
  };
  return { timers, advance, paint };
}

describe('deferAfterPaint', () => {
  it('runs only after the quiet time and a painted frame, never synchronously', () => {
    const t = fakeTimers();
    let runs = 0;
    const d = deferAfterPaint(() => runs++, t.timers);
    d.schedule(150);
    expect(runs).toBe(0);
    t.advance(149);
    t.paint();
    expect(runs).toBe(0);
    t.advance(1); // quiet time over: waits for the next frame
    expect(runs).toBe(0);
    t.paint(); // frame callback queues the task behind the paint
    expect(runs).toBe(0);
    expect(d.pending).toBe(true);
    t.advance(0);
    expect(runs).toBe(1);
    expect(d.pending).toBe(false);
  });

  it('runs once for a burst of requests', () => {
    const t = fakeTimers();
    let runs = 0;
    const d = deferAfterPaint(() => runs++, t.timers);
    for (let i = 0; i < 10; i++) {
      d.schedule(150);
      t.advance(50);
      t.paint();
    }
    t.advance(150);
    t.paint();
    t.advance(0);
    expect(runs).toBe(1);
  });

  it('can be cancelled at any stage', () => {
    for (const stage of [0, 1, 2]) {
      const t = fakeTimers();
      let runs = 0;
      const d = deferAfterPaint(() => runs++, t.timers);
      d.schedule(10);
      if (stage >= 1) t.advance(10);
      if (stage >= 2) t.paint();
      d.cancel();
      expect(d.pending).toBe(false);
      t.advance(100);
      t.paint();
      t.advance(100);
      expect(runs, `stage ${stage}`).toBe(0);
    }
  });
});
