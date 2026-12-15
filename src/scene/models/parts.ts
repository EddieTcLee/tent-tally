/**
 * Collects a model's geometry per material and turns it into one mesh per material, so an item
 * costs a handful of draw calls however many poles and panels it has.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export class PartList {
  private readonly byMaterial = new Map<THREE.Material, THREE.BufferGeometry[]>();

  add(material: THREE.Material, ...geometries: THREE.BufferGeometry[]): void {
    const list = this.byMaterial.get(material) ?? [];
    list.push(...geometries);
    this.byMaterial.set(material, list);
  }

  /** Builds the meshes; the collected geometries are consumed. */
  toGroup(): THREE.Group {
    const group = new THREE.Group();
    for (const [material, geometries] of this.byMaterial) {
      const parts = geometries.map(normalise);
      const merged = mergeGeometries(parts, false);
      for (const g of [...geometries, ...parts]) g.dispose();
      if (!merged) throw new Error('model parts have incompatible attributes');
      const mesh = new THREE.Mesh(merged, material);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);
    }
    this.byMaterial.clear();
    return group;
  }
}

/** Non-indexed position + normal + uv, the common denominator of every geometry used here. */
function normalise(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = geometry.index ? geometry.toNonIndexed() : geometry.clone();
  for (const name of Object.keys(g.attributes)) {
    if (name !== 'position' && name !== 'normal' && name !== 'uv') g.deleteAttribute(name);
  }
  if (!g.getAttribute('normal')) g.computeVertexNormals();
  if (!g.getAttribute('uv')) {
    g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.getAttribute('position').count * 2), 2));
  }
  g.clearGroups();
  return g;
}

/**
 * Scales and moves the model's geometry so its bounding box is exactly l × w × h, centred on the
 * origin and standing on y = 0. Builders aim for that box already; this only absorbs pole radii
 * and panel offsets. The applied scale is kept in `userData.fitScale` for tests.
 */
export function fitToBox(group: THREE.Group, l: number, w: number, h: number): THREE.Group {
  const box = new THREE.Box3();
  for (const child of group.children) {
    const geometry = (child as THREE.Mesh).geometry;
    geometry.computeBoundingBox();
    box.union(geometry.boundingBox!);
  }
  const size = box.getSize(new THREE.Vector3());
  const scale = new THREE.Vector3(l / size.x, h / size.y, w / size.z);
  const centre = box.getCenter(new THREE.Vector3());
  const matrix = new THREE.Matrix4()
    .makeScale(scale.x, scale.y, scale.z)
    .multiply(new THREE.Matrix4().makeTranslation(-centre.x, -box.min.y, -centre.z));
  for (const child of group.children) {
    const geometry = (child as THREE.Mesh).geometry;
    geometry.applyMatrix4(matrix);
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
  }
  group.userData.fitScale = scale.toArray();
  return group;
}
