/** Camera framing, limits and the top / 3/4 view presets, with a short eased transition. */
import * as THREE from 'three';
import type { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { Site, ViewPreset } from '../api';

/**
 * Field of view per preset. The top view uses a narrow lens so tall things (tarps, cars) don't
 * drift far from their footprints through perspective; the 3/4 view keeps some depth.
 */
const FOV: Record<ViewPreset, number> = { top: 24, iso: 38 };
export const INITIAL_FOV = FOV.iso;
/** Polar angle of the top view: straight down, but with a defined azimuth so the long side is horizontal. */
const TOP_PHI = 1e-4;
const ISO_PHI = 0.95;
/** How far the 3/4 view turns away from facing the long side square-on. */
const ISO_TURN = 0.6;
const MAX_PHI = THREE.MathUtils.degToRad(84);
const TRANSITION_MS = 450;
/** Breathing room around the framed pitch. */
const FIT_MARGIN = 1.08;
/** The framed pitch never gets squeezed into less than this share of the view height. */
const MIN_BAND = 0.4;

type PitchSize = Pick<Site, 'l' | 'w' | 'roofH'>;

/**
 * OrbitControls azimuth of the 3/4 view: θ puts the camera at (sin θ, cos θ) in (x, z), so θ near 0
 * looks across the X-long side from +Z, θ near −π/2 across the Z-long side from −X.
 */
export function isoAzimuth(site: Pick<Site, 'l' | 'w'>): number {
  return site.l >= site.w ? ISO_TURN : -Math.PI / 2 + ISO_TURN;
}

/** Top view azimuth: θ = 0 shows +X to the right; θ = −π/2 shows +Z to the right. */
function topAzimuth(site: Pick<Site, 'l' | 'w'>): number {
  return site.l >= site.w ? 0 : -Math.PI / 2;
}

/**
 * Ground directions [x, z] that point right and down the screen in the top view — which turns a
 * quarter when the pitch is longer along Z. For keyboard nudges.
 */
export function topViewAxes(site: Pick<Site, 'l' | 'w'>): { right: [number, number]; down: [number, number] } {
  return site.l >= site.w ? { right: [1, 0], down: [0, 1] } : { right: [0, 1], down: [-1, 0] };
}

/**
 * The pitch edges the dimension labels sit beside: the ones facing the default 3/4 camera.
 * `x` is the sign of the X edge with the width label, `z` of the Z edge with the length label.
 */
export function labelSides(site: Pick<Site, 'l' | 'w'>): { x: 1 | -1; z: 1 | -1 } {
  const azimuth = isoAzimuth(site); // camera at (sin θ, cos θ) in (x, z)
  return { x: Math.sin(azimuth) >= 0 ? 1 : -1, z: Math.cos(azimuth) >= 0 ? 1 : -1 };
}

/** A box standing on the ground: [x0, x1] × [0, height] × [z0, z1]. */
export interface GroundBox {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
  height: number;
}

/** A camera-facing label (sprite) to keep in frame: centre and half its width / height, metres. */
export interface Billboard {
  x: number;
  y: number;
  z: number;
  halfW: number;
  halfH: number;
}

/**
 * Smallest distance from the origin at which a camera looking at it from (phi, theta) sees the
 * whole box and the billboards within `band` of the view height (and all of its width), allowing
 * the picture to be shifted on screen; and where their middle then appears (NDC, before any shift).
 */
export function fitBox(
  phi: number,
  theta: number,
  box: GroundBox,
  fovDeg: number,
  aspect: number,
  band = 1,
  billboards: readonly Billboard[] = [],
): { distance: number; centre: [number, number] } {
  const back = new THREE.Vector3().setFromSphericalCoords(1, phi, theta); // target → camera
  const right = new THREE.Vector3(back.z, 0, -back.x).normalize(); // up × back
  const up = new THREE.Vector3().crossVectors(back, right);
  const tanV = Math.tan(THREE.MathUtils.degToRad(fovDeg) / 2);
  const tanH = tanV * aspect;
  const corners: [right: number, up: number, along: number][] = [];
  const p = new THREE.Vector3();
  for (const x of [box.x0, box.x1]) {
    for (const y of [0, box.height]) {
      for (const z of [box.z0, box.z1]) {
        p.set(x, y, z);
        corners.push([p.dot(right), p.dot(up), p.dot(back)]);
      }
    }
  }
  // A sprite stays square-on to the camera: its corners are offsets along the view's right / up.
  for (const b of billboards) {
    p.set(b.x, b.y, b.z);
    const [r, u, along] = [p.dot(right), p.dot(up), p.dot(back)];
    for (const sr of [-1, 1]) for (const su of [-1, 1]) corners.push([r + sr * b.halfW, u + su * b.halfH, along]);
  }
  /** NDC bounds of the box seen from `d`, or null when part of it is behind the camera. */
  const bounds = (d: number) => {
    let [x0, x1, y0, y1] = [Infinity, -Infinity, Infinity, -Infinity];
    for (const [r, u, along] of corners) {
      const depth = d - along;
      if (depth <= 1e-3) return null;
      const [x, y] = [r / (depth * tanH), u / (depth * tanV)];
      [x0, x1, y0, y1] = [Math.min(x0, x), Math.max(x1, x), Math.min(y0, y), Math.max(y1, y)];
    }
    return { x0, x1, y0, y1 };
  };
  const fits = (d: number) => {
    const b = bounds(d);
    return b !== null && (b.x1 - b.x0) * FIT_MARGIN <= 2 && (b.y1 - b.y0) * FIT_MARGIN <= 2 * band;
  };
  let lo = Math.max(0, ...corners.map((c) => c[2]));
  let hi = 2 * lo + 1;
  while (!fits(hi)) hi *= 2;
  for (let i = 0; i < 48; i++) {
    const mid = (lo + hi) / 2;
    if (fits(mid)) hi = mid;
    else lo = mid;
  }
  const b = bounds(hi)!;
  return { distance: hi, centre: [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2] };
}

interface Pose {
  target: THREE.Vector3;
  radius: number;
  phi: number;
  theta: number;
  fov: number;
  /** Translation of the whole picture on screen, NDC; the target appears here. */
  shift: [number, number];
}

export interface CameraRig {
  /** Sets the pitch the camera works around and updates zoom/pan limits (no camera move). */
  setSite(site: PitchSize): void;
  /** The pitch's dimension labels, kept in frame along with the pitch. */
  setLabels(labels: readonly Billboard[]): void;
  /**
   * The view's size and the strips at its top and bottom that overlays cover (CSS px). The pitch
   * is framed in the band between them. Sets the camera's aspect.
   */
  setViewport(width: number, height: number, insetTop?: number, insetBottom?: number): void;
  /** Ground metres per screen pixel when the pitch alone is framed (sizes things to a pixel size). */
  metresPerPixel(viewPx: number): number;
  /** Re-fits the current view preset to the pitch. */
  frame(animate: boolean): void;
  /** Re-fits the current view after a size change: retargets a running transition, else jumps. */
  refit(): void;
  setView(view: ViewPreset, animate: boolean): void;
  /** Advances a transition; returns true while one is running. */
  tick(now: number): boolean;
}

export function createCameraRig(camera: THREE.PerspectiveCamera, controls: OrbitControls): CameraRig {
  let site: PitchSize = { l: 10, w: 10 };
  let labels: readonly Billboard[] = [];
  /** Share of the view height the pitch is framed in (1 = all of it), and that band's centre (NDC y). */
  let band = 1;
  let bandCentre = 0;
  let shift: [number, number] = [0, 0];
  let view: ViewPreset = 'iso';
  let transition: { from: Pose; to: Pose; start: number } | null = null;

  controls.minPolarAngle = 0;
  controls.maxPolarAngle = MAX_PHI;
  controls.screenSpacePanning = false; // pan along the ground, never under it
  controls.addEventListener('start', () => (transition = null));

  function poseFor(preset: ViewPreset, withLabels = true): Pose {
    const top = preset === 'top';
    const phi = top ? TOP_PHI : ISO_PHI;
    const theta = top ? topAzimuth(site) : isoAzimuth(site);
    const fov = FOV[preset];
    const [hx, hz] = [site.l / 2, site.w / 2];
    const box: GroundBox = { x0: -hx, x1: hx, z0: -hz, z1: hz, height: top ? 0 : Math.max(site.roofH ?? 0, 2) };
    // The labels sit beside two edges only, so the whole is lopsided: the picture is shifted to put
    // it in the middle of the free band.
    const fit = fitBox(phi, theta, box, fov, camera.aspect, band, withLabels ? labels : []);
    return {
      target: new THREE.Vector3(),
      radius: fit.distance,
      phi,
      theta,
      fov,
      shift: [-fit.centre[0], bandCentre - fit.centre[1]],
    };
  }

  function currentPose(): Pose {
    const s = new THREE.Spherical().setFromVector3(new THREE.Vector3().subVectors(camera.position, controls.target));
    return { target: controls.target.clone(), radius: s.radius, phi: s.phi, theta: s.theta, fov: camera.fov, shift };
  }

  /**
   * Shifts the picture by `shift` (NDC) with a same-size view window: moves the image without
   * scaling it, so fov and pixel sizes keep their meaning (and picking, which unprojects, follows).
   */
  function applyShift(next: [number, number]) {
    shift = next;
    // Sizes in units of the view height, so the camera's aspect is kept as it is.
    const aspect = camera.aspect;
    if (Math.abs(shift[0]) < 1e-4 && Math.abs(shift[1]) < 1e-4) camera.clearViewOffset();
    else camera.setViewOffset(aspect, 1, (-shift[0] * aspect) / 2, shift[1] / 2, aspect, 1);
  }

  function apply(pose: Pose) {
    camera.fov = pose.fov;
    applyShift(pose.shift);
    camera.updateProjectionMatrix();
    controls.target.copy(pose.target);
    camera.position.setFromSphericalCoords(pose.radius, pose.phi, pose.theta).add(pose.target);
    camera.lookAt(pose.target);
  }

  function updateLimits() {
    const reach = Math.hypot(site.l, site.w) / 2;
    controls.minDistance = 0.8;
    controls.maxDistance = 2.5 * Math.max(poseFor('top').radius, poseFor('iso').radius);
    controls.maxTargetRadius = reach + 3;
  }

  function go(preset: ViewPreset, animate: boolean) {
    view = preset;
    const to = poseFor(preset);
    if (animate) {
      transition = { from: currentPose(), to, start: performance.now() };
    } else {
      transition = null;
      apply(to);
      controls.update();
    }
  }

  return {
    setSite(next) {
      site = next;
      updateLimits();
    },
    setLabels(next) {
      labels = next;
      updateLimits();
    },
    setViewport(width, height, insetTop = 0, insetBottom = 0) {
      // Keep at least MIN_BAND of the view for the pitch, taking the room from both strips alike.
      const covered = insetTop + insetBottom;
      const scale = covered > 0 ? Math.min(1, ((1 - MIN_BAND) * height) / covered) : 1;
      const [top, bottom] = [insetTop * scale, insetBottom * scale];
      band = (height - top - bottom) / height;
      bandCentre = (bottom - top) / height;
      camera.aspect = width / height;
      applyShift(shift); // same NDC shift, for the new aspect
      camera.updateProjectionMatrix();
      updateLimits();
    },
    refit() {
      if (transition) transition.to = poseFor(view);
      else go(view, false);
    },
    metresPerPixel(viewPx) {
      const spans = (['top', 'iso'] as const).map((preset) => {
        const pose = poseFor(preset, false);
        return 2 * pose.radius * Math.tan(THREE.MathUtils.degToRad(pose.fov) / 2);
      });
      return Math.max(...spans) / Math.max(1, viewPx);
    },
    frame: (animate) => go(view, animate),
    setView: go,
    tick(now) {
      if (!transition) return false;
      const { from, to, start } = transition;
      const t = THREE.MathUtils.clamp((now - start) / TRANSITION_MS, 0, 1);
      const e = t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2; // ease in-out cubic
      const turn = Math.atan2(Math.sin(to.theta - from.theta), Math.cos(to.theta - from.theta));
      apply({
        target: from.target.clone().lerp(to.target, e),
        radius: THREE.MathUtils.lerp(from.radius, to.radius, e),
        phi: THREE.MathUtils.lerp(from.phi, to.phi, e),
        theta: from.theta + turn * e,
        fov: THREE.MathUtils.lerp(from.fov, to.fov, e),
        shift: [THREE.MathUtils.lerp(from.shift[0], to.shift[0], e), THREE.MathUtils.lerp(from.shift[1], to.shift[1], e)],
      });
      if (t < 1) return true;
      transition = null;
      controls.update();
      return false;
    },
  };
}
