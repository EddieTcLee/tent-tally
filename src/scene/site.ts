/** The pitch: textured ground, border, 1 m grid, edge dimensions and the optional rain shelter. */
import * as THREE from 'three';
import type { Pt, Site, SurfaceType } from '../api';
import { type Billboard, labelSides } from './camera';
import { disposeObject } from './dispose';
import { outlineRibbon } from './footprints';
import { createLabel, sizeLabel } from './labels';
import { TILE_METRES, surfaceTexture } from './textures';

/** Grid line colour per surface: light lines on dark ground, dark lines on light ground. */
const GRID: Record<SurfaceType, [number, number]> = {
  grass: [0xffffff, 0.2],
  gravel: [0x1d1f22, 0.16],
  deck: [0xfff4e6, 0.16],
  concrete: [0x1d1f22, 0.15],
  mixed: [0xffffff, 0.2],
  other: [0xffffff, 0.18],
};

const POST = 0.1;

export interface SiteView {
  readonly group: THREE.Group;
  /** Redraws the pitch if it changed; returns whether it did. */
  update(site: Site): boolean;
  /** Sizes the dimension labels; returns where they are, for the camera framing. */
  setLabelHeight(metres: number): Billboard[];
  dispose(): void;
}

export function createSiteView(anisotropy: number): SiteView {
  const group = new THREE.Group();
  const groundMaterial = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0 });
  const ground = new THREE.Mesh(new THREE.BufferGeometry(), groundMaterial);
  ground.receiveShadow = true;
  let decor = new THREE.Group();
  group.add(ground, decor);
  let key = '';
  let surface: SurfaceType | null = null;
  let current: Site | null = null;
  let labels: THREE.Sprite[] = [];
  let labelHeight = 0.4;

  return {
    group,
    update(site) {
      const next = `${site.l}|${site.w}|${site.surface}|${site.roofH ?? ''}`;
      if (next === key) return false;
      key = next;

      ground.geometry.dispose();
      ground.geometry = new THREE.PlaneGeometry(site.l, site.w).rotateX(-Math.PI / 2);
      if (surface !== site.surface) {
        groundMaterial.map?.dispose();
        groundMaterial.map = surfaceTexture(site.surface, anisotropy);
        groundMaterial.needsUpdate = true;
        surface = site.surface;
      }
      groundMaterial.map!.repeat.set(site.l / TILE_METRES, site.w / TILE_METRES);

      group.remove(decor);
      disposeObject(decor);
      // Length beside a Z edge, width beside an X edge.
      labels = [site.l, site.w].map((metres) => createLabel(`${Math.round(metres * 100) / 100} m`, false));
      decor = new THREE.Group().add(border(site), grid(site), ...labels);
      if (site.roofH !== undefined) decor.add(shelter(site, site.roofH));
      group.add(decor);
      current = site;
      placeLabels(labels, site, labelHeight);
      return true;
    },
    setLabelHeight(metres) {
      labelHeight = metres;
      return current ? placeLabels(labels, current, metres) : [];
    },
    dispose() {
      disposeObject(group);
    },
  };
}

/** A dark band with a light line on it, so the edge reads on light and dark surfaces alike. */
function border(site: Site): THREE.Group {
  const rect: Pt[] = [
    [-site.l / 2, -site.w / 2],
    [site.l / 2, -site.w / 2],
    [site.l / 2, site.w / 2],
    [-site.l / 2, site.w / 2],
  ];
  const width = THREE.MathUtils.clamp(0.012 * Math.max(site.l, site.w), 0.06, 0.16);
  const band = (w: number, y: number, color: number, opacity: number) =>
    new THREE.Mesh(
      outlineRibbon(rect, w, y),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, toneMapped: false }),
    );
  return new THREE.Group().add(band(width * 2, 0.004, 0x1d1f22, 0.35), band(width * 0.8, 0.005, 0xffffff, 0.92));
}

/** Faint lines every metre, counted from the pitch's -X / -Z corner. */
function grid(site: Site): THREE.LineSegments {
  const y = 0.006;
  const points: number[] = [];
  const [hl, hw] = [site.l / 2, site.w / 2];
  for (let x = -hl + 1; x < hl - 0.05; x++) points.push(x, y, -hw, x, y, hw);
  for (let z = -hw + 1; z < hw - 0.05; z++) points.push(-hl, y, z, hl, y, z);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  const [color, opacity] = GRID[site.surface];
  return new THREE.LineSegments(
    geometry,
    new THREE.LineBasicMaterial({ color, transparent: true, opacity, depthWrite: false, toneMapped: false }),
  );
}

/**
 * Puts the length label beside a Z edge and the width label beside an X edge — the edges facing
 * the default 3/4 camera — far enough out to clear the edge however the camera turns.
 * Returns where they are, for the camera framing.
 */
function placeLabels([length, width]: THREE.Sprite[], site: Site, height: number): Billboard[] {
  const { x: sx, z: sz } = labelSides(site);
  const offset = (label: THREE.Sprite) => {
    sizeLabel(label, height);
    const halfDiagonal = (height / 2) * Math.hypot(label.userData.aspect as number, 1);
    return halfDiagonal + 0.5 * height;
  };
  length.position.set(0, 0.05, sz * (site.w / 2 + offset(length)));
  width.position.set(sx * (site.l / 2 + offset(width)), 0.05, 0);
  return [length, width].map((label) => ({
    x: label.position.x,
    y: label.position.y,
    z: label.position.z,
    halfW: label.scale.x / 2,
    halfH: label.scale.y / 2,
  }));
}

/** Corner posts, edge beams and a faint roof panel at the shelter's clear height. */
function shelter(site: Site, roofH: number): THREE.Group {
  const steel = new THREE.MeshStandardMaterial({ color: 0x8b9097, roughness: 0.6, metalness: 0.2 });
  const panel = new THREE.MeshStandardMaterial({
    color: 0xdfe7ec,
    roughness: 0.4,
    transparent: true,
    opacity: 0.14,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const group = new THREE.Group();
  const solid = (geometry: THREE.BufferGeometry) => {
    const mesh = new THREE.Mesh(geometry, steel);
    mesh.castShadow = true;
    group.add(mesh);
  };
  const [hl, hw] = [site.l / 2, site.w / 2];
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) solid(new THREE.BoxGeometry(POST, roofH, POST).translate(sx * hl, roofH / 2, sz * hw));
    solid(new THREE.BoxGeometry(POST, POST, site.w + POST).translate(sx * hl, roofH + POST / 2, 0));
  }
  for (const sz of [-1, 1]) solid(new THREE.BoxGeometry(site.l + POST, POST, POST).translate(0, roofH + POST / 2, sz * hw));

  const roof = new THREE.Mesh(new THREE.PlaneGeometry(site.l + POST, site.w + POST).rotateX(-Math.PI / 2), panel);
  roof.position.y = roofH + POST;
  roof.renderOrder = 2;
  group.add(roof);
  return group;
}
