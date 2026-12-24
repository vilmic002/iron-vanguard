import { CanvasTexture, DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, SRGBColorSpace, type Texture } from 'three';
import type { BiomeId } from '../sim/terrain';
import { createRandom } from '../sim/vec';

/** All textures are drawn by code when the game starts, so there is nothing to download or license. */

function lattice(x: number, y: number, period: number, seed: number): number {
  const a = ((x % period) + period) % period;
  const b = ((y % period) + period) % period;
  let h = Math.imul(a + 1, 374761393) ^ Math.imul(b + 1, 668265263) ^ Math.imul(seed + 1, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function tileNoise(x: number, y: number, period: number, seed: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const u = (x - xi) ** 2 * (3 - 2 * (x - xi));
  const v = (y - yi) ** 2 * (3 - 2 * (y - yi));
  return (lattice(xi, yi, period, seed) * (1 - u) + lattice(xi + 1, yi, period, seed) * u) * (1 - v)
    + (lattice(xi, yi + 1, period, seed) * (1 - u) + lattice(xi + 1, yi + 1, period, seed) * u) * v;
}

/** Fractal noise that repeats seamlessly; u and v run from 0 to 1. */
export function tileFbm(u: number, v: number, period: number, seed: number, octaves = 5): number {
  let sum = 0;
  let weight = 0.5;
  let total = 0;
  for (let i = 0; i < octaves; i++) {
    sum += tileNoise(u * period, v * period, period, seed + i * 31) * weight;
    total += weight;
    weight *= 0.55;
    period *= 2;
  }
  return sum / total;
}

function canvas(size: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  return [c, c.getContext('2d', { willReadFrequently: true })!];
}

function finish<T extends Texture>(t: T, srgb: boolean): T {
  t.wrapS = t.wrapT = RepeatWrapping;
  t.minFilter = LinearMipmapLinearFilter;
  t.magFilter = LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  if (srgb) t.colorSpace = SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}

/** Tangent space normals from a height field; `alpha` stores the height itself. */
function normals(height: Float32Array, size: number, strength: number): DataTexture {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const at = (a: number, b: number) => height[((b + size) % size) * size + ((a + size) % size)]!;
      const dx = (at(x - 1, y) - at(x + 1, y)) * strength;
      const dy = (at(x, y - 1) - at(x, y + 1)) * strength;
      const l = Math.hypot(dx, dy, 1);
      data.set([(dx / l) * 127 + 128, (dy / l) * 127 + 128, (1 / l) * 127 + 128, at(x, y) * 255], (y * size + x) * 4);
    }
  }
  return finish(new DataTexture(data, size, size), false);
}

function heightOf(ctx: CanvasRenderingContext2D, size: number): Float32Array {
  const { data } = ctx.getImageData(0, 0, size, size);
  const h = new Float32Array(size * size);
  for (let i = 0; i < h.length; i++) h[i] = data[i * 4]! / 255;
  return h;
}

export interface Surface {
  map: Texture;
  normal: Texture;
}

/** Armor plates: panel lines, rivets, vents, two-tone camouflage, scratches and grime. */
const plates: { camo?: Surface; plain?: Surface } = {};
export const armorSurface = (style: 'camo' | 'plain' = 'camo'): Surface => (plates[style] ??= drawArmor(style === 'camo'));

function drawArmor(camouflage: boolean): Surface {
  const size = 1024;
  const [ca, a] = canvas(size);
  const [, h] = canvas(size);
  const random = createRandom(77);
  const image = a.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      const camo = camouflage && tileFbm(u, v, 4, 5, 3) > 0.52 ? 0.68 : 1;
      const grime = 0.78 + tileFbm(u, v, 8, 9, 5) * 0.4;
      const c = Math.min(255, 214 * camo * grime);
      image.data.set([c, c, c, 255], (y * size + x) * 4);
    }
  }
  a.putImageData(image, 0, 0);
  h.fillStyle = '#808080';
  h.fillRect(0, 0, size, size);

  // Plates: split the tile recursively.
  const plate = (x: number, y: number, w: number, d: number, depth: number): void => {
    if (depth > 0 && (w > 150 || d > 150) && random() < 0.96) {
      const t = 0.3 + random() * 0.4;
      if (w > d) {
        plate(x, y, w * t, d, depth - 1);
        plate(x + w * t, y, w * (1 - t), d, depth - 1);
      } else {
        plate(x, y, w, d * t, depth - 1);
        plate(x, y + d * t, w, d * (1 - t), depth - 1);
      }
      return;
    }
    const tone = Math.floor(110 + random() * 45);
    h.fillStyle = `rgb(${tone},${tone},${tone})`;
    h.fillRect(x + 2, y + 2, w - 4, d - 4);
    a.fillStyle = random() < 0.5 ? `rgba(0,0,0,${random() * 0.13})` : `rgba(255,255,255,${random() * 0.1})`;
    a.fillRect(x, y, w, d);
    a.strokeStyle = 'rgba(8,8,8,.62)';
    a.lineWidth = 3;
    a.strokeRect(x, y, w, d);
    a.strokeStyle = 'rgba(255,255,255,.2)';
    a.lineWidth = 1.5;
    a.strokeRect(x + 3, y + 3, w - 6, d - 6);
    h.strokeStyle = '#2a2a2a';
    h.lineWidth = 4;
    h.strokeRect(x, y, w, d);
    if (random() < 0.62) {
      for (const [px, py] of [[10, 10], [w - 10, 10], [10, d - 10], [w - 10, d - 10]] as const) {
        a.fillStyle = 'rgba(0,0,0,.5)';
        a.beginPath();
        a.arc(x + px, y + py, 3.4, 0, 7);
        a.fill();
        h.fillStyle = '#dcdcdc';
        h.beginPath();
        h.arc(x + px, y + py, 3, 0, 7);
        h.fill();
      }
    }
    if (random() < 0.24 && w > 70 && d > 50) {
      for (let i = 0; i < 5; i++) {
        const vy = y + d * 0.28 + i * d * 0.1;
        a.fillStyle = 'rgba(0,0,0,.68)';
        a.fillRect(x + w * 0.22, vy, w * 0.56, d * 0.05);
        h.fillStyle = '#101010';
        h.fillRect(x + w * 0.22, vy, w * 0.56, d * 0.05);
      }
    }
  };
  plate(0, 0, size, size, 7);
  // Bare metal scratches and soot streaks
  for (let i = 0; i < 190; i++) {
    const x = random() * size;
    const y = random() * size;
    a.strokeStyle = random() < 0.55 ? `rgba(235,235,235,${0.1 + random() * 0.32})` : `rgba(0,0,0,${0.1 + random() * 0.26})`;
    a.lineWidth = 0.6 + random() * 1.6;
    a.beginPath();
    a.moveTo(x, y);
    a.lineTo(x + (random() - 0.5) * 46, y + (random() - 0.2) * 60);
    a.stroke();
  }
  return { map: finish(new CanvasTexture(ca), true), normal: normals(heightOf(h, size), size, 2.2) };
}

type Rgb = readonly [number, number, number];
interface GroundLook {
  soil: readonly [Rgb, Rgb];
  rock: readonly [Rgb, Rgb];
  /** Strength of ripples (sand, snow drifts). */
  ripple: number;
  layers: number;
}
const GROUND: Record<BiomeId, GroundLook> = {
  desert: { soil: [[150, 96, 58], [206, 152, 100]], rock: [[92, 47, 31], [178, 104, 68]], ripple: 0.5, layers: 1 },
  mesa: { soil: [[150, 96, 58], [206, 152, 100]], rock: [[92, 47, 31], [178, 104, 68]], ripple: 0.5, layers: 1 },
  highland: { soil: [[66, 80, 44], [120, 128, 76]], rock: [[58, 62, 66], [128, 130, 130]], ripple: 0, layers: 0.8 },
  volcanic: { soil: [[58, 50, 48], [112, 96, 86]], rock: [[48, 40, 40], [112, 82, 70]], ripple: 0.15, layers: 0.7 },
  abyss: { soil: [[92, 100, 88], [150, 152, 126]], rock: [[44, 58, 62], [104, 112, 104]], ripple: 0.8, layers: 0.3 },
  forest: { soil: [[58, 66, 34], [112, 116, 62]], rock: [[62, 60, 56], [138, 134, 124]], ripple: 0, layers: 0.6 },
  arctic: { soil: [[186, 202, 220], [246, 250, 255]], rock: [[52, 58, 68], [128, 136, 148]], ripple: 0.4, layers: 0.4 },
  city: { soil: [[70, 70, 68], [118, 116, 110]], rock: [[58, 54, 48], [112, 104, 92]], ripple: 0, layers: 0.3 },
  verdigris: { soil: [[60, 66, 78], [132, 136, 142]], rock: [[40, 46, 56], [104, 110, 118]], ripple: 0.12, layers: 0.35 },
  plain: { soil: [[104, 98, 72], [160, 150, 112]], rock: [[70, 64, 54], [122, 112, 94]], ripple: 0.1, layers: 0.3 },
  moon: { soil: [[92, 92, 96], [150, 149, 150]], rock: [[66, 66, 70], [138, 138, 142]], ripple: 0, layers: 0.15 },
};

function groundLayer(size: number, colors: readonly [Rgb, Rgb], seed: number, height: (u: number, v: number) => number, strength: number): Surface {
  const [c, ctx] = canvas(size);
  const image = ctx.createImageData(size, size);
  const h = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      const value = height(u, v);
      h[y * size + x] = value;
      const grain = (lattice(x, y, size, seed) - 0.5) * 0.14;
      const t = Math.max(0, Math.min(1, value * 1.25 - 0.12 + grain));
      const [a, b] = colors;
      image.data.set([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t, 255], (y * size + x) * 4);
    }
  }
  ctx.putImageData(image, 0, 0);
  return { map: finish(new CanvasTexture(c), true), normal: normals(h, size, strength) };
}

const grounds = new Map<BiomeId, { soil: Surface; rock: Surface }>();
export function groundSurfaces(biome: BiomeId): { soil: Surface; rock: Surface } {
  const known = grounds.get(biome);
  if (known) return known;
  const look = GROUND[biome];
  const soil = groundLayer(512, look.soil, 3, (u, v) => {
    const base = tileFbm(u, v, 6, 11, 5);
    const wave = Math.sin((v * 13 + tileFbm(u, v, 3, 21, 3) * 2.4) * Math.PI * 2) * 0.5 + 0.5;
    const pebbles = Math.max(0, tileNoise(u * 48, v * 48, 48, 8) - 0.8) * 1.6;
    return base * (1 - look.ripple * 0.35) + wave * look.ripple * 0.3 + pebbles;
  }, 5);
  const rock = groundLayer(512, look.rock, 4, (u, v) => {
    const warp = tileFbm(u, v, 4, 14, 4);
    const strata = Math.abs(((v * 9 + warp * 1.6) % 1) - 0.5) * 2;
    const crack = Math.abs(tileFbm(u, v, 7, 25, 4) * 2 - 1);
    return tileFbm(u, v, 8, 41, 5) * 0.55 + strata * 0.35 * look.layers + Math.min(1, crack * 5) * 0.35;
  }, 7);
  const surfaces = { soil, rock };
  grounds.set(biome, surfaces);
  return surfaces;
}

export interface Facade extends Surface {
  glow: Texture;
}

/** Four by four windows of an office building; some are lit. */
const facades: { office?: Facade; flat?: Facade } = {};
export const facadeSurface = (style: 'office' | 'flat'): Facade => (facades[style] ??= drawFacade(style));

function drawFacade(style: 'office' | 'flat'): Facade {
  const size = 512;
  const [ca, a] = canvas(size);
  const [ce, e] = canvas(size);
  const [, h] = canvas(size);
  const random = createRandom(style === 'office' ? 5 : 8);
  const wall = a.createImageData(size, size);
  for (let i = 0; i < size * size; i++) {
    const n = 120 + tileFbm((i % size) / size, Math.floor(i / size) / size, 8, 60, 5) * 95;
    wall.data.set([n, n * 0.97, n * 0.92, 255], i * 4);
  }
  a.putImageData(wall, 0, 0);
  e.fillStyle = '#000';
  e.fillRect(0, 0, size, size);
  h.fillStyle = '#a0a0a0';
  h.fillRect(0, 0, size, size);
  const n = 4;
  const cell = size / n;
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const [mx, my] = style === 'office' ? [6, 22] : [30, 28];
      const x = i * cell + mx;
      const y = j * cell + my;
      const w = cell - mx * 2;
      const d = cell - my * 2;
      a.fillStyle = `rgb(${18 + random() * 16},${24 + random() * 18},${32 + random() * 22})`;
      a.fillRect(x, y, w, d);
      a.strokeStyle = 'rgba(15,15,15,.8)';
      a.lineWidth = 4;
      a.strokeRect(x, y, w, d);
      a.fillStyle = 'rgba(0,0,0,.16)';
      a.fillRect(x, y + d, w, 16);
      h.fillStyle = '#202020';
      h.fillRect(x, y, w, d);
      if (random() < 0.36) {
        const warm = random() < 0.72;
        e.fillStyle = warm ? `rgb(255,${180 + random() * 40},${95 + random() * 50})` : 'rgb(170,210,255)';
        e.globalAlpha = 0.35 + random() * 0.65;
        e.fillRect(x + 3, y + 3, w - 6, d - 6);
        e.globalAlpha = 1;
        e.fillStyle = 'rgba(0,0,0,.55)';
        if (random() < 0.6) e.fillRect(x, y + d * (0.45 + random() * 0.3), w, d * 0.5);
      }
      a.fillStyle = 'rgba(10,10,10,.75)';
      a.fillRect(x + w / 2 - 2, y, 4, d);
      e.fillStyle = '#000';
      e.fillRect(x + w / 2 - 2, y, 4, d);
    }
    a.fillStyle = 'rgba(0,0,0,.25)';
    a.fillRect(0, j * cell, size, 3);
  }
  return {
    map: finish(new CanvasTexture(ca), true), glow: finish(new CanvasTexture(ce), true), normal: normals(heightOf(h, size), size, 1.6),
  };
}

/** Sprite sheet of two: a smoke puff on the left, a soft glow on the right. White, shape in alpha. */
export function spriteTexture(): Texture {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size * 2;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const image = ctx.createImageData(size * 2, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (x + 0.5) / size;
      const v = (y + 0.5) / size;
      const r = Math.hypot(u - 0.5, v - 0.5) * 2;
      const n = tileFbm(u, v, 5, 90, 5);
      const puff = Math.max(0, Math.min(1, (1 - r) * 2.1 - (1 - n) * 1.15 + 0.12));
      const shade = 150 + 105 * Math.min(1, n * 0.9 + (1 - v) * 0.4);
      image.data.set([shade, shade, shade, puff * 255], (y * size * 2 + x) * 4);
      const glow = Math.max(0, 1 - r) ** 2.4;
      image.data.set([255, 255, 255, glow * 255], (y * size * 2 + x + size) * 4);
    }
  }
  ctx.putImageData(image, 0, 0);
  const t = finish(new CanvasTexture(c), false);
  return t;
}

/** Grayscale clouds for the sky dome. */
export function cloudTexture(): Texture {
  const size = 512;
  const [c, ctx] = canvas(size);
  const image = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const n = tileFbm(x / size, y / size, 4, 120, 6) * 255;
      image.data.set([n, n, n, 255], (y * size + x) * 4);
    }
  }
  ctx.putImageData(image, 0, 0);
  return finish(new CanvasTexture(c), false);
}
