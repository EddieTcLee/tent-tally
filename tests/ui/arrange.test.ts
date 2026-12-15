import { describe, expect, it } from 'vitest';
import { ropeReserveApplies } from '../../src/core/check';
import { arrangedText } from '../../src/ui/arrange';
import { item } from '../core/helpers';

describe('auto-arrange wording', () => {
  const tent = item({ id: 1, kind: 'tent' });
  const car = item({ id: 2, kind: 'car' });

  it('knows when a guy-line margin is actually reserved', () => {
    expect(ropeReserveApplies([tent, car], 0.5)).toBe(true);
    expect(ropeReserveApplies([tent, car], 0)).toBe(false);
    expect(ropeReserveApplies([car, item({ id: 3, kind: 'tarp' })], 0.5)).toBe(false);
    expect(ropeReserveApplies([], 0.5)).toBe(false);
  });

  it('mentions the guy-line margin only when one was honoured', () => {
    expect(arrangedText('full', true)).toBe('已自動排好（含營繩預留）');
    expect(arrangedText('full', false)).toBe('已自動排好');
    expect(arrangedText('body', true)).toBe('排好了，但營繩範圍會超出營位');
  });
});
