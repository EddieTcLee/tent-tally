/**
 * Procedural ground textures, one seamless 2 m × 2 m tile per surface type, drawn on a canvas.
 * Kept low-contrast: the surface should read at a glance and stay out of the way of the overlays.
 */
import * as THREE from 'three';
import type { SurfaceType } from '../api';

/** Metres covered by one texture tile. */
export const TILE_METRES = 2;
const SIZE = 512;
const PX_PER_M = SIZE / TILE_METRES;

type Ctx = CanvasRenderingContext2D;

export function surfaceTexture(surface: SurfaceType, anisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIZE;
  const ctx = canvas.getContext('2d')!;
  const rand = mulberry32(0x5eed);
  PAINTERS[surface](ctx, rand);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = anisotropy;
  return texture;
}

const PAINTERS: Record<SurfaceType, (ctx: Ctx, rand: () => number) => void> = {
  grass: paintGrass,
  gravel: paintGravel,
  deck: paintDeck,
  concrete: (ctx, rand) => {
    fill(ctx, '#bdb9b1');
    blotches(ctx, rand, 24, 60, 'rgba(120,115,105,0.06)', 'rgba(255,255,250,0.06)');
    speckle(ctx, rand, 9000, 0.6, 1.4, () => `rgba(${rand() < 0.5 ? '90,88,82' : '240,238,232'},${0.12 + rand() * 0.1})`);
  },
  mixed: (ctx, rand) => {
    paintGrass(ctx, rand);
    // Gravel shows through in a few irregular patches.
    ctx.save();
    ctx.beginPath();
    for (let k = 0; k < 6; k++) {
      const cx = rand() * SIZE;
      const cy = rand() * SIZE;
      const radii = Array.from({ length: 10 }, () => (0.12 + rand() * 0.14) * PX_PER_M * (0.75 + rand() * 0.5));
      wrapped(cx, cy, Math.max(...radii), (x, y) => blobPath(ctx, x, y, radii));
    }
    ctx.clip();
    paintGravel(ctx, rand);
    ctx.restore();
  },
  other: (ctx, rand) => {
    fill(ctx, '#a48f72');
    blotches(ctx, rand, 28, 70, 'rgba(90,70,50,0.07)', 'rgba(230,215,190,0.07)');
    speckle(ctx, rand, 6000, 0.6, 1.6, () => `rgba(${rand() < 0.5 ? '80,64,48' : '220,205,180'},${0.15 + rand() * 0.15})`);
  },
};

function paintGrass(ctx: Ctx, rand: () => number): void {
  fill(ctx, '#6c8f4e');
  blotches(ctx, rand, 30, 80, 'rgba(60,85,40,0.10)', 'rgba(150,175,95,0.10)');
  ctx.lineWidth = 1.2;
  ctx.lineCap = 'round';
  for (let k = 0; k < 9000; k++) {
    const x = rand() * SIZE;
    const y = rand() * SIZE;
    const len = 3 + rand() * 5;
    const a = -Math.PI / 2 + (rand() - 0.5) * 1.1;
    const light = 28 + rand() * 16;
    ctx.strokeStyle = `hsla(${88 + rand() * 18}, ${30 + rand() * 15}%, ${light}%, 0.55)`;
    wrapped(x, y, len, (px, py) => {
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(px + Math.cos(a) * len, py + Math.sin(a) * len);
      ctx.stroke();
    });
  }
}

function paintGravel(ctx: Ctx, rand: () => number): void {
  fill(ctx, '#a09b90');
  for (let k = 0; k < 6000; k++) {
    const x = rand() * SIZE;
    const y = rand() * SIZE;
    const rx = 1.5 + rand() * 2.5;
    const ry = rx * (0.6 + rand() * 0.4);
    const rot = rand() * Math.PI;
    const light = 50 + rand() * 20;
    const fillStyle = `hsl(${30 + rand() * 20}, ${6 + rand() * 8}%, ${light}%)`;
    wrapped(x, y, rx + 1, (px, py) => {
      ctx.fillStyle = 'rgba(60,55,48,0.25)';
      ctx.beginPath();
      ctx.ellipse(px + 0.8, py + 0.8, rx, ry, rot, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = fillStyle;
      ctx.beginPath();
      ctx.ellipse(px, py, rx, ry, rot, 0, Math.PI * 2);
      ctx.fill();
    });
  }
}

/** Planks along X (the texture's u), 12.5 cm wide, with staggered butt joints. */
function paintDeck(ctx: Ctx, rand: () => number): void {
  const planks = 16;
  const ph = SIZE / planks;
  for (let p = 0; p < planks; p++) {
    const y = p * ph;
    ctx.fillStyle = `hsl(${26 + rand() * 8}, ${32 + rand() * 10}%, ${44 + rand() * 9}%)`;
    ctx.fillRect(0, y, SIZE, ph);
    for (let g = 0; g < 7; g++) {
      ctx.fillStyle = `rgba(${rand() < 0.5 ? '70,45,25' : '235,205,170'},0.07)`;
      ctx.fillRect(0, y + 2 + rand() * (ph - 4), SIZE, 0.8 + rand());
    }
    ctx.fillStyle = 'rgba(55,38,25,0.75)';
    ctx.fillRect(0, y, SIZE, 2);
    const joint = rand() * SIZE;
    ctx.fillRect(joint, y, 2, ph);
  }
}

function fill(ctx: Ctx, color: string): void {
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, SIZE, SIZE);
}

/** Large soft patches of light and shade, for a little low-frequency variation. */
function blotches(ctx: Ctx, rand: () => number, count: number, radius: number, dark: string, light: string): void {
  for (let k = 0; k < count; k++) {
    const x = rand() * SIZE;
    const y = rand() * SIZE;
    const r = radius * (0.6 + rand() * 0.8);
    const colour = rand() < 0.5 ? dark : light;
    wrapped(x, y, r, (px, py) => {
      const g = ctx.createRadialGradient(px, py, 0, px, py, r);
      g.addColorStop(0, colour);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(px - r, py - r, 2 * r, 2 * r);
    });
  }
}

function speckle(ctx: Ctx, rand: () => number, count: number, rMin: number, rMax: number, colour: () => string): void {
  for (let k = 0; k < count; k++) {
    ctx.fillStyle = colour();
    const r = rMin + rand() * (rMax - rMin);
    ctx.fillRect(rand() * SIZE, rand() * SIZE, r, r);
  }
}

/** Adds a closed blob (one radius per evenly spaced direction) to the current path. */
function blobPath(ctx: Ctx, cx: number, cy: number, radii: number[]): void {
  radii.forEach((r, k) => {
    const a = (k / radii.length) * Math.PI * 2;
    const [x, y] = [cx + Math.cos(a) * r, cy + Math.sin(a) * r];
    if (k === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.closePath();
}

/** Calls draw at (x, y) and at its wrapped copies when it lies within `reach` of an edge. */
function wrapped(x: number, y: number, reach: number, draw: (x: number, y: number) => void): void {
  const xs = [x, ...(x < reach ? [x + SIZE] : []), ...(x > SIZE - reach ? [x - SIZE] : [])];
  const ys = [y, ...(y < reach ? [y + SIZE] : []), ...(y > SIZE - reach ? [y - SIZE] : [])];
  for (const px of xs) for (const py of ys) draw(px, py);
}

/** Small deterministic PRNG so every pitch of a kind looks the same. */
function mulberry32(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
