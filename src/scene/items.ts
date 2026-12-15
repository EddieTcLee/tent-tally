/**
 * The items on the pitch: their models, their footprints on the ground (coloured by the fit
 * check), the selection highlight and size label, and picking.
 */
import * as THREE from 'three';
import type { Item, Plan, Pt, Status } from '../api';
import { worldFootprint } from '../core/geometry2d';
import { disposeMaterial, disposeObject } from './dispose';
import { dashedRibbon, distanceToPolygon, outlineRibbon, polygonArea, polygonFill } from './footprints';
import { createLabel, screenLabelHeight, setLabelText, sizeLabel } from './labels';
import { buildModel, modelKey, placeItem } from './models';
import { choosePick, type FootprintHit, type ModelHit } from './picking';

const STATUS_COLOR: Record<Status, number> = { ok: 0xffffff, warn: 0xf5a524, error: 0xe5484d };
const FILL_OPACITY: Record<Status, number> = { ok: 0.1, warn: 0.3, error: 0.32 };
const LINE_OPACITY: Record<Status, number> = { ok: 0.45, warn: 1, error: 1 };
const SELECT_COLOR = 0x3ea6ff;
/** The selection ring runs this far outside the footprint. */
const SELECT_GAP = 0.08;
/** On-screen height of the size label, CSS pixels. */
const LABEL_PX = 24;
const STATUSES: Status[] = ['ok', 'warn', 'error'];

// Overlays float a few millimetres above the pitch.
const FILL_Y = 0.008;
const LINE_Y = 0.012;

interface ItemView {
  item: Item;
  /** Placed at the item; holds the model. */
  root: THREE.Group;
  modelKey: string;
  /** World-space footprint pieces. */
  fill: THREE.Mesh;
  outline: THREE.Mesh;
  rope: THREE.Mesh;
  footKey: string;
  footprint: Pt[];
  status: Status;
}

export interface ItemLayer {
  readonly group: THREE.Group;
  sync(plan: Plan, selectedId: number | null, statuses: Map<number, Status>): void;
  /**
   * The item under a pointer: the nearest model hit, then footprints within `tolerance` metres of
   * the ground point, preferring ground items over the tarps above them. `preferId` (the selected
   * item) wins only when it is the nearest model hit, or among footprints when no model was hit.
   * See `choosePick`.
   */
  pick(raycaster: THREE.Raycaster, ground: Pt | null, tolerance: number, preferId: number | null): number | null;
  /** Keeps the size label at a constant on-screen size and inside the view. Call before rendering. */
  updateScreenSize(camera: THREE.PerspectiveCamera, widthPx: number, heightPx: number): void;
  dispose(): void;
}

export function createItemLayer(): ItemLayer {
  const group = new THREE.Group();
  const models = new THREE.Group();
  const overlays = new THREE.Group();
  group.add(models, overlays);
  const views = new Map<number, ItemView>();

  const fillMats = byStatus((s) => overlayMaterial(s, FILL_OPACITY[s], true, true));
  // Problems are drawn over everything so they can't hide under a tent; fine outlines stay subtle.
  const lineMats = byStatus((s) => overlayMaterial(s, LINE_OPACITY[s], s === 'ok', false));
  const ropeMats = byStatus((s) => overlayMaterial(s, LINE_OPACITY[s] * 0.75, s === 'ok', false));
  const selectMat = new THREE.MeshBasicMaterial({
    color: SELECT_COLOR,
    depthTest: false,
    depthWrite: false,
    transparent: true,
    toneMapped: false,
    side: THREE.DoubleSide,
  });

  const ring = new THREE.Mesh(new THREE.BufferGeometry(), selectMat);
  ring.renderOrder = 4;
  const label = createLabel(' ', true);
  label.center.set(0.5, -0.4); // sits a little above the item's top
  overlays.add(ring, label);
  let selection: { id: number; key: string } | null = null;

  function createView(item: Item): ItemView {
    const root = new THREE.Group();
    root.userData.itemId = item.id;
    models.add(root);
    const piece = (material: THREE.Material, order: number) => {
      const mesh = new THREE.Mesh(new THREE.BufferGeometry(), material);
      mesh.renderOrder = order;
      overlays.add(mesh);
      return mesh;
    };
    return {
      item,
      root,
      modelKey: '',
      fill: piece(fillMats.ok, 1),
      outline: piece(lineMats.ok, 3),
      rope: piece(ropeMats.ok, 3),
      footKey: '',
      footprint: [],
      status: 'ok',
    };
  }

  function removeView(view: ItemView) {
    models.remove(view.root);
    disposeObject(view.root);
    for (const mesh of [view.fill, view.outline, view.rope]) {
      overlays.remove(mesh);
      mesh.geometry.dispose();
    }
  }

  function updateFootprint(view: ItemView, item: Item, ropeMargin: number, lineWidth: number) {
    const margin = item.kind === 'tent' ? ropeMargin : 0;
    const key = `${item.x}|${item.z}|${item.rot}|${item.l}|${item.w}|${item.shape}|${margin}|${lineWidth}`;
    if (key === view.footKey) return;
    view.footKey = key;
    view.footprint = worldFootprint(item);
    replaceGeometry(view.fill, polygonFill(view.footprint, FILL_Y));
    replaceGeometry(view.outline, outlineRibbon(view.footprint, lineWidth, LINE_Y));
    view.rope.visible = margin > 0;
    if (margin > 0) {
      const dash = Math.max(0.12, lineWidth * 4);
      replaceGeometry(view.rope, dashedRibbon(worldFootprint(item, margin), lineWidth * 0.6, dash, dash * 0.6, LINE_Y));
    }
  }

  function updateSelection(selectedId: number | null, lineWidth: number) {
    const view = selectedId === null ? undefined : views.get(selectedId);
    ring.visible = label.visible = view !== undefined;
    if (!view) {
      selection = null;
      return;
    }
    const { item } = view;
    label.position.set(item.x, item.h, item.z);
    setLabelText(label, `${cm(item.l)} × ${cm(item.w)} × ${cm(item.h)} cm`);
    const key = view.footKey;
    if (selection?.id === item.id && selection.key === key) return;
    selection = { id: item.id, key };
    replaceGeometry(ring, outlineRibbon(worldFootprint(item, SELECT_GAP), lineWidth * 1.4, LINE_Y));
  }

  return {
    group,

    sync(plan, selectedId, statuses) {
      const lineWidth = THREE.MathUtils.clamp(0.005 * Math.max(plan.site.l, plan.site.w), 0.03, 0.1);
      const present = new Set<number>();
      for (const item of plan.items) {
        present.add(item.id);
        const view = views.get(item.id) ?? createView(item);
        views.set(item.id, view);
        view.item = item;

        const key = modelKey(item);
        if (key !== view.modelKey) {
          for (const old of [...view.root.children]) {
            view.root.remove(old);
            disposeObject(old);
          }
          view.root.add(buildModel(item));
          view.modelKey = key;
        }
        placeItem(view.root, item);
        updateFootprint(view, item, plan.ropeMargin, lineWidth);

        const status = statuses.get(item.id) ?? 'ok';
        if (status !== view.status) {
          view.status = status;
          view.fill.material = fillMats[status];
          view.outline.material = lineMats[status];
          view.rope.material = ropeMats[status];
        }
      }
      for (const [id, view] of views) {
        if (!present.has(id)) {
          removeView(view);
          views.delete(id);
        }
      }
      updateSelection(selectedId, lineWidth);
    },

    pick(raycaster, ground, tolerance, preferId) {
      const overhead = (id: number) => views.get(id)?.item.kind === 'tarp';
      const models: ModelHit[] = [];
      const roots = [...views.values()].map((v) => v.root);
      for (const hit of raycaster.intersectObjects(roots, true)) {
        const id = itemIdOf(hit.object); // hits come nearest first
        if (id !== null && !models.some((m) => m.id === id)) models.push({ id, overhead: overhead(id) });
      }
      const footprints: FootprintHit[] = [];
      if (ground) {
        for (const v of views.values()) {
          const distance = distanceToPolygon(ground, v.footprint);
          if (distance <= tolerance) {
            footprints.push({ id: v.item.id, overhead: overhead(v.item.id), distance, area: polygonArea(v.footprint) });
          }
        }
      }
      return choosePick(models, footprints, preferId);
    },

    updateScreenSize(camera, widthPx, heightPx) {
      if (!label.visible) return;
      sizeLabel(label, screenLabelHeight(LABEL_PX, heightPx, camera));
      // Slide the label sideways rather than let it run off the edge of the view.
      camera.updateMatrixWorld();
      const x = label.position.clone().project(camera).x;
      // Widths in NDC, where the view spans 2.
      const width = (2 * LABEL_PX * (label.userData.aspect as number)) / widthPx;
      const margin = (2 * 8) / widthPx;
      label.center.x = THREE.MathUtils.clamp(0.5, 1 - (1 - margin - x) / width, (x + 1 - margin) / width);
    },

    dispose() {
      for (const view of views.values()) removeView(view);
      views.clear();
      ring.geometry.dispose();
      disposeObject(label);
      for (const m of [...Object.values(fillMats), ...Object.values(lineMats), ...Object.values(ropeMats), selectMat]) {
        disposeMaterial(m);
      }
    },
  };
}

function overlayMaterial(status: Status, opacity: number, depthTest: boolean, offset: boolean): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({
    color: STATUS_COLOR[status],
    transparent: true,
    opacity,
    depthTest,
    depthWrite: false,
    toneMapped: false,
    side: THREE.DoubleSide,
    // Fills are coplanar-ish with the pitch; pull them towards the camera.
    polygonOffset: offset,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
}

function byStatus<T>(make: (s: Status) => T): Record<Status, T> {
  return Object.fromEntries(STATUSES.map((s) => [s, make(s)])) as Record<Status, T>;
}

function replaceGeometry(mesh: THREE.Mesh, geometry: THREE.BufferGeometry): void {
  mesh.geometry.dispose();
  mesh.geometry = geometry;
}

function itemIdOf(object: THREE.Object3D | null): number | null {
  for (let o = object; o; o = o.parent) {
    if (typeof o.userData.itemId === 'number') return o.userData.itemId;
  }
  return null;
}

function cm(metres: number): number {
  return Math.round(metres * 100);
}
