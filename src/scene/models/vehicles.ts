/**
 * Car models: side profiles extruded across the width. The front faces +X. Profiles are written as
 * fractions of half-length (x) and height (y) so every car keeps its proportions at any size.
 */
import * as THREE from 'three';
import type { CarShape, Item } from '../../api';
import { GLASS_COLOR, TYRE_COLOR, matte } from './materials';
import { PartList } from './parts';

interface CarSpec {
  /** Underside of the body. */
  floor: number;
  wheelRadius: number;
  /** Axle position, ± along X. */
  axle: number;
  /** Body outline above the floor, from the front bumper over the bonnet to the rear bumper. */
  body: [number, number][];
  /** Glasshouse outline; its top edge sits at y = 1. */
  cabin: [number, number][];
  /** Roof panel thickness over the glasshouse. */
  roof: number;
}

const CARS: Record<CarShape, CarSpec> = {
  sedan: {
    floor: 0.15,
    wheelRadius: 0.22,
    axle: 0.62,
    body: [[1, 0.22], [1, 0.4], [0.95, 0.48], [0.45, 0.54], [-0.62, 0.57], [-0.95, 0.55], [-1, 0.44], [-1, 0.22]],
    cabin: [[-0.66, 0.55], [0.46, 0.53], [0.1, 1], [-0.44, 1]],
    roof: 0.05,
  },
  suv: {
    floor: 0.17,
    wheelRadius: 0.21,
    axle: 0.64,
    body: [[1, 0.24], [1, 0.46], [0.94, 0.53], [0.5, 0.57], [-0.8, 0.58], [-1, 0.56], [-1, 0.24]],
    cabin: [[-0.92, 0.56], [0.52, 0.56], [0.22, 1], [-0.9, 1]],
    roof: 0.06,
  },
  van: {
    floor: 0.13,
    wheelRadius: 0.17,
    axle: 0.68,
    body: [[1, 0.2], [1, 0.45], [0.9, 0.52], [0.62, 0.54], [-1, 0.54], [-1, 0.2]],
    cabin: [[-0.995, 0.52], [0.64, 0.52], [0.26, 1], [-0.995, 1]],
    roof: 0.12,
  },
};

/** Wheel arch radius relative to the wheel. */
const ARCH = 1.1;

export function buildCar(item: Item): THREE.Group {
  const spec = CARS[item.shape as CarShape] ?? CARS.sedan;
  const L = item.l / 2;
  const W = item.w / 2;
  const H = item.h;
  // Short, tall vehicles get smaller wheels so the arches stay inside the bumpers.
  const r = Math.min(spec.wheelRadius * H, 0.8 * (1 - spec.axle) * L);
  const tyreWidth = Math.min(0.26, 0.22 * W);

  const paint = matte(item.color, 0.55);
  const glass = matte(GLASS_COLOR, 0.3);
  const tyre = matte(TYRE_COLOR, 0.85);
  const parts = new PartList();

  parts.add(paint, extrude(bodyOutline(spec, L, H, r), item.w));
  parts.add(glass, extrude(spec.cabin.map(([x, y]) => [x * L, y * H]), item.w * 0.84));

  const top = spec.cabin.filter(([, y]) => y === 1).map(([x]) => x * L);
  const roofLength = Math.max(...top) - Math.min(...top);
  const roof = new THREE.BoxGeometry(roofLength, spec.roof * H, item.w * 0.86);
  roof.translate((Math.max(...top) + Math.min(...top)) / 2, H * (1 - spec.roof / 2), 0);
  parts.add(paint, roof);

  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const wheel = new THREE.CylinderGeometry(r, r, tyreWidth, 16);
      wheel.rotateX(Math.PI / 2);
      wheel.translate(sx * spec.axle * L, r, sz * (W - tyreWidth / 2));
      parts.add(tyre, wheel);
    }
  }
  return parts.toGroup();
}

/** Side outline in metres: underside with two wheel-arch notches, then the given upper outline. */
function bodyOutline(spec: CarSpec, L: number, H: number, r: number): [number, number][] {
  const floor = spec.floor * H;
  const archR = ARCH * r;
  // Where the arch circle (centred on the axle) crosses the floor line.
  const drop = Math.asin(Math.min(1, (r - floor) / archR));
  const outline: [number, number][] = [[-0.97 * L, floor]];
  for (const axleX of [-spec.axle * L, spec.axle * L]) {
    for (let k = 0; k <= 10; k++) {
      const a = Math.PI + drop - (k / 10) * (Math.PI + 2 * drop);
      outline.push([axleX + archR * Math.cos(a), r + archR * Math.sin(a)]);
    }
  }
  outline.push([0.97 * L, floor]);
  for (const [x, y] of spec.body) outline.push([x * L, y * H]);
  return outline;
}

/** Extrudes an (x, y) outline symmetrically across Z. */
function extrude(outline: [number, number][], width: number): THREE.BufferGeometry {
  const shape = new THREE.Shape(outline.map(([x, y]) => new THREE.Vector2(x, y)));
  const geometry = new THREE.ExtrudeGeometry(shape, { depth: width, bevelEnabled: false });
  return geometry.translate(0, 0, -width / 2);
}
