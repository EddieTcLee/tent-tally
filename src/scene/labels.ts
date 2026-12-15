/** Text labels drawn into the WebGL canvas (so they also appear in exported images). */
import * as THREE from 'three';

const FONT_PX = 40;
const PAD_X = 18;
const HEIGHT_PX = 64;
const FONT = `600 ${FONT_PX}px system-ui, -apple-system, "Segoe UI", "Noto Sans TC", sans-serif`;

/** A camera-facing text tag on a dark rounded plate. Its world size is set with `sizeLabel`. */
export function createLabel(text: string, screenSized: boolean): THREE.Sprite {
  const material = new THREE.SpriteMaterial({
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
    sizeAttenuation: !screenSized,
  });
  const sprite = new THREE.Sprite(material);
  sprite.renderOrder = 10;
  setLabelText(sprite, text);
  return sprite;
}

export function setLabelText(sprite: THREE.Sprite, text: string): void {
  if (sprite.userData.text === text) return;
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d')!;
  ctx.font = FONT;
  canvas.width = Math.ceil(ctx.measureText(text).width + 2 * PAD_X);
  canvas.height = HEIGHT_PX;
  ctx.font = FONT; // resizing the canvas resets its state
  ctx.fillStyle = 'rgba(24, 28, 32, 0.8)';
  ctx.beginPath();
  ctx.roundRect(0, 0, canvas.width, canvas.height, HEIGHT_PX / 2);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, canvas.width / 2, canvas.height / 2 + 1);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.generateMipmaps = false;
  texture.minFilter = THREE.LinearFilter;
  sprite.material.map?.dispose();
  sprite.material.map = texture;
  sprite.material.needsUpdate = true;
  sprite.userData.text = text;
  sprite.userData.aspect = canvas.width / canvas.height;
}

/**
 * Sets the label's height: in metres for world-sized labels, or as a fraction of the view height
 * for screen-sized ones (sizeAttenuation off: scale 1 spans 2·tan(fov/2) of the view).
 */
export function sizeLabel(sprite: THREE.Sprite, height: number): void {
  sprite.scale.set(height * (sprite.userData.aspect as number), height, 1);
}

/** Screen-sized label height giving `px` CSS pixels on a view `viewPx` tall. */
export function screenLabelHeight(px: number, viewPx: number, camera: THREE.PerspectiveCamera): number {
  return (px / Math.max(1, viewPx)) * 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
}
