/** Which item a press lands on, decided from what the pointer ray hit. Pure, so it can be tested without WebGL. */

export interface ModelHit {
  id: number;
  /** Tarps hang overhead; they shouldn't swallow presses meant for what stands beneath them. */
  overhead: boolean;
}

export interface FootprintHit {
  id: number;
  overhead: boolean;
  /** Ground distance from the pointer to the footprint, metres (0 = inside). */
  distance: number;
  area: number;
}

/**
 * `models` must be ordered nearest first (as the raycaster returns them, one entry per item);
 * `footprints` are the footprints within reach of the pointer's ground point.
 *
 *   1. The nearest model, if it is the selected one: it is what the user sees under the pointer.
 *   2. Otherwise the nearest ground model (tent, car, …): something in front wins over the selection.
 *   3. No ground model hit: the nearest ground footprint within reach — the selected one if it is
 *      among them, so a small selected item stays easy to grab with a finger.
 *   4. Then the same for tarps: nearest tarp model, else a tarp footprint (selected first).
 */
export function choosePick(models: readonly ModelHit[], footprints: readonly FootprintHit[], preferId: number | null): number | null {
  if (preferId !== null && models[0]?.id === preferId) return preferId;
  const nearby = [...footprints].sort((a, b) => a.distance - b.distance || a.area - b.area);
  for (const overhead of [false, true]) {
    const model = models.find((m) => m.overhead === overhead);
    if (model) return model.id;
    const feet = nearby.filter((f) => f.overhead === overhead);
    if (feet.length) return feet.some((f) => f.id === preferId) ? preferId : feet[0].id;
  }
  return null;
}
