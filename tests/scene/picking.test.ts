import { describe, expect, it } from 'vitest';
import { choosePick, type FootprintHit, type ModelHit } from '../../src/scene/picking';

const DOME = 1;
const TWO_ROOM = 2;
const CHAIR = 3;
const TARP = 4;

const model = (id: number, overhead = false): ModelHit => ({ id, overhead });
const foot = (id: number, distance: number, area = 4, overhead = false): FootprintHit => ({ id, overhead, distance, area });

describe('choosePick', () => {
  it('takes the nearest model, even over the selected item behind it', () => {
    // Two-room tent's roof in front of the selected dome.
    expect(choosePick([model(TWO_ROOM), model(DOME)], [foot(DOME, 0), foot(TWO_ROOM, 0, 19)], DOME)).toBe(TWO_ROOM);
  });

  it('keeps the selected item when it is the nearest model', () => {
    expect(choosePick([model(DOME), model(TWO_ROOM)], [], DOME)).toBe(DOME);
  });

  it('lets a selected tarp be grabbed where it is the nearest thing', () => {
    expect(choosePick([model(TARP, true), model(DOME)], [], TARP)).toBe(TARP);
  });

  it('reaches past an unselected tarp to what stands under it', () => {
    expect(choosePick([model(TARP, true), model(DOME)], [], null)).toBe(DOME);
    // ...also when only the footprint of the thing beneath is in reach.
    expect(choosePick([model(TARP, true)], [foot(CHAIR, 0.1, 0.3), foot(TARP, 0, 20, true)], null)).toBe(CHAIR);
  });

  it('keeps a small item grabbable by its footprint when the ray misses every model', () => {
    expect(choosePick([], [foot(CHAIR, 0.12, 0.3)], null)).toBe(CHAIR);
    // Nearest footprint first, then the smaller one.
    expect(choosePick([], [foot(DOME, 0.05), foot(CHAIR, 0.1, 0.3)], null)).toBe(DOME);
    expect(choosePick([], [foot(DOME, 0), foot(CHAIR, 0, 0.3)], null)).toBe(CHAIR);
  });

  it('prefers the selected item among footprints when no model was hit', () => {
    expect(choosePick([], [foot(DOME, 0), foot(CHAIR, 0.1, 0.3)], CHAIR)).toBe(CHAIR);
  });

  it('falls back to tarps, then to nothing', () => {
    expect(choosePick([], [foot(TARP, 0.2, 20, true)], null)).toBe(TARP);
    expect(choosePick([], [], DOME)).toBeNull();
  });
});
