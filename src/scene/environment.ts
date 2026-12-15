/** Everything around the pitch: sky, fog, light, the wider ground and a few low-poly trees. */
import * as THREE from 'three';
import type { Site } from '../api';
import { isoAzimuth } from './camera';
import { disposeObject } from './dispose';

const SKY = 0xdde6ea;
const FAR_GROUND = 0x8e9b7d;
const GROUND_RADIUS = 500;
const TREE_SLOTS = 16;
/** Trees are left out within this angle of the default 3/4 camera, so they never block it. */
const CAMERA_CLEARANCE = THREE.MathUtils.degToRad(55);
/** Direction the sunlight comes from. */
const SUN_DIRECTION = new THREE.Vector3(-0.45, 1, 0.3).normalize();

export interface Environment {
  update(site: Site): void;
  dispose(): void;
}

export function createEnvironment(scene: THREE.Scene): Environment {
  const group = new THREE.Group();
  scene.add(group);
  scene.background = new THREE.Color(SKY);
  scene.fog = new THREE.Fog(SKY, 50, 120);

  const hemi = new THREE.HemisphereLight(0xeef4ff, 0x8d8573, 1.5);
  const sun = new THREE.DirectionalLight(0xfff2dc, 2.3);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.radius = 4;
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.03;
  group.add(hemi, sun, sun.target);

  const farGround = new THREE.Mesh(
    new THREE.CircleGeometry(GROUND_RADIUS, 48).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: FAR_GROUND, roughness: 1, metalness: 0 }),
  );
  farGround.position.y = -0.02;
  farGround.receiveShadow = true;
  group.add(farGround);

  const trees = createTrees();
  group.add(trees.trunks, trees.crowns);

  return {
    update(site) {
      const reach = Math.hypot(site.l, site.w) / 2; // pitch centre to corner
      const fog = scene.fog as THREE.Fog;
      // Clear of the pitch even at the furthest zoom, gone well before the far ground's rim.
      fog.near = 14 * reach + 20;
      fog.far = 2.2 * fog.near;

      // Shadows cover the pitch plus a margin for items dragged past its edge.
      const extent = reach + 4;
      const cam = sun.shadow.camera;
      cam.left = cam.bottom = -extent;
      cam.right = cam.top = extent;
      cam.near = 1;
      cam.far = 4 * extent + 20;
      cam.updateProjectionMatrix();
      sun.position.copy(SUN_DIRECTION).multiplyScalar(2 * extent + 10);

      trees.place(site);
    },
    dispose() {
      scene.remove(group);
      sun.dispose();
      disposeObject(group);
    },
  };
}

function createTrees() {
  const trunks = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.09, 0.14, 1, 6).translate(0, 0.5, 0),
    new THREE.MeshStandardMaterial({ color: 0x6f5440, roughness: 1, flatShading: true }),
    TREE_SLOTS,
  );
  const crowns = new THREE.InstancedMesh(
    new THREE.ConeGeometry(1, 1, 7).translate(0, 0.5, 0),
    new THREE.MeshStandardMaterial({ roughness: 1, flatShading: true }),
    TREE_SLOTS,
  );
  const matrix = new THREE.Matrix4();
  const rotation = new THREE.Quaternion();
  const colour = new THREE.Color();

  function place(site: Site) {
    const rand = seeded(7);
    const camera = isoAzimuth(site);
    const [hl, hw] = [site.l / 2, site.w / 2];
    let count = 0;
    for (let k = 0; k < TREE_SLOTS; k++) {
      const angle = ((k + rand() * 0.6) / TREE_SLOTS) * Math.PI * 2;
      const height = 3 + rand() * 2;
      const gap = 4 + rand() * 7;
      const tint = rand();
      // OrbitControls' azimuth θ puts the camera at (sin θ, cos θ) in (x, z).
      const offCamera = Math.abs(Math.atan2(Math.sin(angle - camera), Math.cos(angle - camera)));
      if (offCamera < CAMERA_CLEARANCE) continue;
      const [dx, dz] = [Math.sin(angle), Math.cos(angle)];
      // Distance from the centre to the pitch's edge in this direction, then out by `gap`.
      const edge = Math.min(hl / Math.max(Math.abs(dx), 1e-6), hw / Math.max(Math.abs(dz), 1e-6));
      const [x, z] = [dx * (edge + gap), dz * (edge + gap)];
      const trunkH = height * 0.3;
      const crownR = height * 0.24;
      trunks.setMatrixAt(count, matrix.compose(new THREE.Vector3(x, 0, z), rotation, new THREE.Vector3(1, trunkH, 1)));
      crowns.setMatrixAt(
        count,
        matrix.compose(new THREE.Vector3(x, trunkH * 0.8, z), rotation, new THREE.Vector3(crownR, height - trunkH * 0.8, crownR)),
      );
      crowns.setColorAt(count, colour.setHSL(0.26 + tint * 0.06, 0.2, 0.36 + tint * 0.07));
      count++;
    }
    for (const mesh of [trunks, crowns]) {
      mesh.count = count;
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
    }
    if (crowns.instanceColor) crowns.instanceColor.needsUpdate = true;
  }

  return { trunks, crowns, place };
}

function seeded(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}
