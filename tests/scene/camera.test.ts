import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { describe, expect, it } from 'vitest';
import type { ViewPreset } from '../../src/api';
import { INITIAL_FOV, createCameraRig, labelSides, topViewAxes } from '../../src/scene/camera';

function setUp(l: number, w: number, view: ViewPreset, aspect = 16 / 9) {
  const camera = new THREE.PerspectiveCamera(INITIAL_FOV, aspect, 0.1, 800);
  const controls = new OrbitControls(camera); // no DOM element: nothing is listened to
  const rig = createCameraRig(camera, controls);
  rig.setSite({ l, w });
  rig.setView(view, false);
  camera.updateMatrixWorld(true);
  const toScreen = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z).project(camera);
  return { camera, toScreen };
}

describe('camera views', () => {
  it('top view looks straight down with the long X side horizontal', () => {
    const { camera, toScreen } = setUp(8, 5, 'top');
    expect(camera.getWorldDirection(new THREE.Vector3()).y).toBeCloseTo(-1, 6);
    const east = toScreen(4, 0, 0);
    expect(east.x).toBeGreaterThan(0.3);
    expect(Math.abs(east.y)).toBeLessThan(1e-3);
  });

  it('top view turns a pitch that is longer along Z so that Z is horizontal', () => {
    const { toScreen } = setUp(5, 8, 'top');
    const south = toScreen(0, 0, 4);
    expect(Math.abs(south.x)).toBeGreaterThan(0.3);
    expect(Math.abs(south.y)).toBeLessThan(1e-3);
  });

  it.each(['top', 'iso'] as const)('%s view keeps the whole pitch in frame, also on a portrait screen', (view) => {
    for (const aspect of [16 / 9, 9 / 19]) {
      const { toScreen } = setUp(12, 6, view, aspect);
      for (const [x, z] of [
        [-6, -3],
        [6, -3],
        [6, 3],
        [-6, 3],
      ]) {
        const p = toScreen(x, 0, z);
        expect(Math.abs(p.x)).toBeLessThan(1);
        expect(Math.abs(p.y)).toBeLessThan(1);
      }
    }
  });

  it.each([
    [8, 5],
    [5, 8],
  ])('top view of a %s × %s pitch: topViewAxes point right and down the screen', (l, w) => {
    const { toScreen } = setUp(l, w, 'top');
    const axes = topViewAxes({ l, w });
    const right = toScreen(axes.right[0], 0, axes.right[1]);
    const down = toScreen(axes.down[0], 0, axes.down[1]);
    expect(right.x).toBeGreaterThan(0.05);
    expect(Math.abs(right.y)).toBeLessThan(1e-3);
    expect(down.y).toBeLessThan(-0.05); // NDC y grows upward
    expect(Math.abs(down.x)).toBeLessThan(1e-3);
  });

  it.each(['top', 'iso'] as const)('%s view frames the pitch in the band the overlays leave free', (view) => {
    const [width, height, top, bottom] = [390, 400, 66, 92];
    const camera = new THREE.PerspectiveCamera(INITIAL_FOV, 1, 0.1, 800);
    const rig = createCameraRig(camera, new OrbitControls(camera));
    rig.setSite({ l: 8, w: 5 });
    rig.setViewport(width, height, top, bottom);
    rig.setView(view, false);
    camera.updateMatrixWorld(true);
    // Screen position (px) of the framed box: the pitch, and 2 m above it in the 3/4 view.
    const [xs, ys]: number[][] = [[], []];
    for (const [x, z] of [
      [-4, -2.5],
      [4, -2.5],
      [4, 2.5],
      [-4, 2.5],
    ]) {
      for (const y of view === 'iso' ? [0, 2] : [0]) {
        const p = new THREE.Vector3(x, y, z).project(camera);
        xs.push(((p.x + 1) / 2) * width);
        ys.push(((1 - p.y) / 2) * height);
      }
    }
    expect(Math.min(...xs)).toBeGreaterThan(0);
    expect(Math.max(...xs)).toBeLessThan(width);
    expect(Math.min(...ys)).toBeGreaterThan(top);
    expect(Math.max(...ys)).toBeLessThan(height - bottom);
    // Centred in the band, and as large as the margin allows one way or the other.
    expect((Math.min(...ys) + Math.max(...ys)) / 2).toBeCloseTo((top + height - bottom) / 2, 1);
    expect((Math.min(...xs) + Math.max(...xs)) / 2).toBeCloseTo(width / 2, 1);
    const fill = Math.max((Math.max(...xs) - Math.min(...xs)) / width, (Math.max(...ys) - Math.min(...ys)) / (height - top - bottom));
    expect(fill).toBeCloseTo(1 / 1.08, 2);
  });

  it('frames the dimension labels beside the pitch without shrinking it more than needed', () => {
    const camera = new THREE.PerspectiveCamera(INITIAL_FOV, 1, 0.1, 800);
    const rig = createCameraRig(camera, new OrbitControls(camera));
    rig.setSite({ l: 8, w: 5 });
    rig.setViewport(390, 400);
    rig.setView('top', false);
    const bare = camera.position.y;
    // A 1.8 m wide label beside the +X edge (where labelSides puts it for this pitch).
    expect(labelSides({ l: 8, w: 5 }).x).toBe(1);
    rig.setLabels([{ x: 5.5, y: 0.05, z: 0, halfW: 0.9, halfH: 0.45 }]);
    rig.setView('top', false);
    camera.updateMatrixWorld(true);
    const edge = new THREE.Vector3(-4, 0, 0).project(camera).x;
    const label = new THREE.Vector3(5.5 + 0.9, 0, 0).project(camera).x;
    expect(edge).toBeGreaterThan(-1);
    expect(label).toBeLessThan(1);
    // Only as much further away as the 2.4 m the label adds on one side (8 → 10.4 m wide).
    expect(camera.position.y / bare).toBeCloseTo(10.4 / 8, 1);
  });

  it('3/4 view is above the ground, looking down at the pitch centre', () => {
    const { camera, toScreen } = setUp(8, 5, 'iso');
    expect(camera.position.y).toBeGreaterThan(2);
    const towardCentre = camera.position.clone().negate().normalize();
    expect(camera.getWorldDirection(new THREE.Vector3()).dot(towardCentre)).toBeCloseTo(1, 9);
    // The picture is shifted to centre the pitch together with the room above it for tall items
    // (lopsided through perspective), so the centre sits near, not exactly at, the middle.
    const centre = toScreen(0, 0, 0);
    expect(Math.abs(centre.x)).toBeLessThan(0.05);
    expect(Math.abs(centre.y)).toBeLessThan(0.2);
  });
});
