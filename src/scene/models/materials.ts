/** Materials for item models. Every model owns its materials, so disposing a model frees them. */
import * as THREE from 'three';

export const POLE_COLOR = 0x3a3f46;
export const TYRE_COLOR = 0x24272c;
export const GLASS_COLOR = 0x4a5d6c;
export const SKIN_COLOR = 0xd9ab86;
export const DENIM_COLOR = 0x3e4c5f;

/**
 * Opaque, matte, faceted: the low-poly look used for every closed solid. Single-sided, so the
 * shadow pass draws back faces and lit surfaces stay free of shadow acne.
 */
export function matte(color: THREE.ColorRepresentation, roughness = 0.9): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness: 0, flatShading: true });
}

/** Tent fabric: open shells, so visible from both sides. */
export function fabric(color: THREE.ColorRepresentation): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.95, metalness: 0, flatShading: true, side: THREE.DoubleSide });
}

/** Overhead fabric: see-through enough to show what stands underneath. */
export function canopy(color: number): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color,
    roughness: 0.95,
    metalness: 0,
    flatShading: true,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.6,
    depthWrite: false,
  });
}

/** `color` scaled towards black (factor < 1) or white (factor > 1). */
export function shade(color: number, factor: number): THREE.Color {
  const c = new THREE.Color(color);
  return factor <= 1 ? c.multiplyScalar(factor) : c.lerp(new THREE.Color(0xffffff), factor - 1);
}
