/**
 * The three.js stage: draws the plan, follows the store, turns pointer gestures into store calls.
 * Renders on demand only — after a change, during a camera transition or while the controls are
 * still gliding — so an idle stage costs nothing.
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { ChangeKind, CheckResult, Plan, Pt, Site, Stage, Store } from '../api';
import { checkPlan } from '../core/check';
import { INITIAL_FOV, createCameraRig } from './camera';
import { createEnvironment } from './environment';
import { attachPointerInput } from './interaction';
import { createItemLayer } from './items';
import { createSiteView } from './site';

/** How far (CSS px) outside an item's footprint a press still grabs it. */
const PICK_SLACK_PX: Record<string, number> = { mouse: 4, pen: 10, touch: 18 };
const MAX_PICK_SLACK_M = 0.6;
/** On-screen height of the pitch dimension labels at the default framing, CSS pixels. */
const DIM_LABEL_PX = 26;

export function createStage(container: HTMLElement, store: Store): Stage {
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap; // softened by the light's shadow.radius

  const canvas = renderer.domElement;
  Object.assign(canvas.style, {
    position: 'absolute',
    inset: '0',
    width: '100%',
    height: '100%',
    display: 'block',
    touchAction: 'none',
  });
  // The canvas fills the container; it must not take part in sizing it.
  if (getComputedStyle(container).position === 'static') container.style.position = 'relative';
  container.appendChild(canvas);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(INITIAL_FOV, 1, 0.1, 1200);
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.12;
  const rig = createCameraRig(camera, controls);
  const environment = createEnvironment(scene);
  const siteView = createSiteView(Math.min(8, renderer.capabilities.getMaxAnisotropy()));
  const items = createItemLayer();
  scene.add(siteView.group, items.group);

  let check: CheckResult = { status: 'ok', issues: [], byItem: new Map() };
  let pitchKey = '';
  /**
   * The user has turned, zoomed or panned the camera since it was last framed. Until then every
   * resize re-frames: the first layout passes (top bar, bottom sheet, phone rotation) change the
   * view's size after the stage starts.
   */
  let cameraMoved = false;
  let cameraGesture = false;
  const view = { width: 1, height: 1 }; // CSS pixels
  let frame = 0;
  let contextLost = false;

  function draw() {
    if (contextLost) return;
    items.updateScreenSize(camera, view.width, view.height);
    renderer.render(scene, camera);
  }

  function requestRender() {
    if (!frame && !contextLost) frame = requestAnimationFrame(renderFrame);
  }

  function renderFrame(now: number) {
    frame = 0;
    const transitioning = rig.tick(now);
    controls.update(); // advances damping; fires 'change' (→ another frame) while still gliding
    draw();
    if (transitioning) requestRender();
  }

  function applyPlan(plan: Plan, change: ChangeKind) {
    if (change !== 'selection') check = checkPlan(plan);
    if (change === 'site' || change === 'all') applySite(plan.site);
    items.sync(plan, store.selectedId(), check.byItem);
    requestRender();
  }

  function applySite(site: Site) {
    if (!siteView.update(site)) return;
    environment.update(site);
    const key = `${site.l}|${site.w}|${site.roofH ?? ''}`;
    if (key === pitchKey) return; // surface only: keep the user's camera
    const first = pitchKey === '';
    pitchKey = key;
    rig.setSite(site);
    fitLabels();
    if (!first) {
      rig.frame(true);
      cameraMoved = false;
    }
  }

  /** Sizes the dimension labels for the framed pitch, and makes the framing leave room for them. */
  function fitLabels() {
    rig.setLabels(siteView.setLabelHeight(DIM_LABEL_PX * rig.metresPerPixel(view.height)));
  }

  /** Strips of the view covered by overlays (status card, selection bar), from CSS custom properties. */
  function insets(): [top: number, bottom: number] {
    const style = getComputedStyle(container);
    const px = (name: string) => parseFloat(style.getPropertyValue(name)) || 0;
    return [px('--frame-inset-top'), px('--frame-inset-bottom')];
  }

  function resize() {
    const width = container.clientWidth;
    const height = container.clientHeight;
    if (!width || !height) return;
    renderer.setSize(width, height, false);
    rig.setViewport(width, height, ...insets());
    view.width = width;
    view.height = height;
    fitLabels();
    if (!cameraMoved) rig.refit();
    draw(); // setSize cleared the canvas; redraw before it is shown
  }

  // Pointer → world
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const hit = new THREE.Vector3();

  function groundAt(clientX: number, clientY: number): Pt | null {
    const rect = canvas.getBoundingClientRect();
    ndc.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    raycaster.setFromCamera(ndc, camera);
    return raycaster.ray.intersectPlane(groundPlane, hit) ? [hit.x, hit.z] : null;
  }

  function pickAt(clientX: number, clientY: number, pointerType: string): number | null {
    const ground = groundAt(clientX, clientY); // also aims the raycaster
    let slack = 0;
    if (ground) {
      const metresPerPx =
        (hit.distanceTo(camera.position) * 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2)) / view.height;
      slack = Math.min(MAX_PICK_SLACK_M, (PICK_SLACK_PX[pointerType] ?? PICK_SLACK_PX.touch) * metresPerPx);
    }
    return items.pick(raycaster, ground, slack, store.selectedId());
  }

  // A change between the controls' start and end is the user moving the camera (a plain tap on
  // the ground starts and ends without one).
  const onStart = () => (cameraGesture = true);
  const onEnd = () => (cameraGesture = false);
  const onChange = () => {
    if (cameraGesture) cameraMoved = true;
    requestRender();
  };
  controls.addEventListener('start', onStart);
  controls.addEventListener('end', onEnd);
  controls.addEventListener('change', onChange);

  // Render on demand means nothing redraws a restored context by itself. three.js rebuilds its GPU
  // state on restore (its own listeners run first); we only need a frame.
  const onContextLost = (e: Event) => {
    e.preventDefault(); // allows the browser to restore the context
    contextLost = true;
    cancelAnimationFrame(frame);
    frame = 0;
  };
  const onContextRestored = () => {
    contextLost = false;
    requestRender();
  };
  canvas.addEventListener('webglcontextlost', onContextLost);
  canvas.addEventListener('webglcontextrestored', onContextRestored);

  const detachInput = attachPointerInput(container, canvas, controls, store, { pickAt, groundAt });
  const unsubscribe = store.subscribe(applyPlan);
  const observer = new ResizeObserver(resize);
  observer.observe(container);
  applyPlan(store.get(), 'all');
  resize();

  let disposed = false;
  return {
    setView(view) {
      rig.setView(view, true);
      cameraMoved = false; // framed again: follow size changes again
      requestRender();
    },
    resize,
    toImage() {
      // Without a context the canvas is blank; don't hand that out as a picture.
      if (contextLost || renderer.getContext().isContextLost()) {
        return Promise.reject(new Error('WebGL context lost'));
      }
      // The drawing buffer is only guaranteed until the browser composites; capture in the same task.
      draw();
      return new Promise((resolve, reject) =>
        canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('canvas export failed'))), 'image/png'),
      );
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      detachInput(); // may still finish a drag in the store, so before we stop listening
      unsubscribe();
      observer.disconnect();
      cancelAnimationFrame(frame);
      controls.removeEventListener('start', onStart);
      controls.removeEventListener('end', onEnd);
      controls.removeEventListener('change', onChange);
      canvas.removeEventListener('webglcontextlost', onContextLost);
      canvas.removeEventListener('webglcontextrestored', onContextRestored);
      controls.dispose();
      items.dispose();
      siteView.dispose();
      environment.dispose();
      renderer.dispose();
      canvas.remove();
    },
  };
}
