import type { Item, Plan, Pt } from '../../src/api';

export function item(fields: Partial<Item> & Pick<Item, 'kind'>): Item {
  return {
    id: 1,
    shape: fields.kind === 'tent' ? 'dome' : fields.kind === 'tarp' ? 'rect' : fields.kind === 'car' ? 'sedan' : '',
    name: '',
    l: 1,
    w: 1,
    h: 1,
    color: 0x888888,
    x: 0,
    z: 0,
    rot: 0,
    ...fields,
  };
}

export function plan(fields: Partial<Plan> = {}): Plan {
  return { site: { l: 8, w: 5, surface: 'grass' }, items: [], ropeMargin: 0, ...fields };
}

/** Axis-aligned bounds [minX, maxX, minZ, maxZ]. */
export function bounds(poly: Pt[]): [number, number, number, number] {
  const xs = poly.map((p) => p[0]);
  const zs = poly.map((p) => p[1]);
  return [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
}

/** Signed shoelace area in the (x, z) plane. */
export function area(poly: Pt[]): number {
  let sum = 0;
  poly.forEach(([x1, z1], i) => {
    const [x2, z2] = poly[(i + 1) % poly.length];
    sum += x1 * z2 - x2 * z1;
  });
  return sum / 2;
}

/** A share string built by hand from the documented array form, independent of the encoder. */
export function shareString(data: unknown, version = '1'): string {
  return `${version}.${Buffer.from(JSON.stringify(data)).toString('base64url')}`;
}
