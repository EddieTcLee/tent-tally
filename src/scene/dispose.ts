import type * as THREE from 'three';

/** Frees the GPU resources of an object tree: geometries, materials and their textures. */
export function disposeObject(root: THREE.Object3D): void {
  root.traverse((node) => {
    const { geometry, material } = node as Partial<THREE.Mesh>;
    // All sprites share one quad owned by three.js.
    if (!(node as THREE.Sprite).isSprite) geometry?.dispose();
    if (!material) return;
    for (const m of Array.isArray(material) ? material : [material]) disposeMaterial(m);
  });
}

export function disposeMaterial(material: THREE.Material): void {
  for (const value of Object.values(material)) {
    if (value && (value as THREE.Texture).isTexture) (value as THREE.Texture).dispose();
  }
  material.dispose();
}
