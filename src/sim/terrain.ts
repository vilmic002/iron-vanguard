import { clamp, type Vec2 } from './vec';

export type BiomeId = 'desert' | 'arctic' | 'city' | 'moon' | 'mesa';

export interface Flat extends Vec2 {
  radius: number;
  /** Height; otherwise the average of the land around, but never very high. */
  level?: number;
}
/** A passage cut through the terrain, given by the indices of two flats. */
export type Road = readonly [from: number, to: number];
const ROAD_WIDTH = 24;

function hash(x: number, y: number, seed: number): number {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(seed, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export function smoothstep(a: number, b: number, v: number): number {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}

export function noise(x: number, y: number, seed: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const u = smoothstep(0, 1, x - xi);
  const v = smoothstep(0, 1, y - yi);
  const top = hash(xi, yi, seed) * (1 - u) + hash(xi + 1, yi, seed) * u;
  const bottom = hash(xi, yi + 1, seed) * (1 - u) + hash(xi + 1, yi + 1, seed) * u;
  return top * (1 - v) + bottom * v;
}

export function fbm(x: number, y: number, seed: number, octaves = 4): number {
  let sum = 0;
  let weight = 0.5;
  let total = 0;
  for (let i = 0; i < octaves; i++) {
    sum += noise(x, y, seed + i * 17) * weight;
    total += weight;
    weight *= 0.5;
    x *= 2.03;
    y *= 2.03;
  }
  return sum / total;
}

type Shape = (x: number, z: number, seed: number) => number;

const SHAPES: Record<BiomeId, Shape> = {
  desert: (x, z, s) => {
    const dunes = fbm(x / 150, z / 150, s, 3) * 16 + noise(x / 34, z / 34, s + 1) * 1.8;
    const field = fbm(x / 170 + 5, z / 170, s + 2, 3) + (noise(x / 26, z / 26, s + 9) - 0.5) * 0.05;
    return dunes + smoothstep(0.575, 0.612, field) * 30 + smoothstep(0.66, 0.69, field) * 24;
  },
  // A maze of flat-topped hills with winding valleys between them
  mesa: (x, z, s) => {
    const dunes = fbm(x / 150, z / 150, s, 3) * 12 + noise(x / 34, z / 34, s + 1) * 1.6;
    const field = fbm(x / 155 + 5, z / 155, s + 2, 3) + (noise(x / 26, z / 26, s + 9) - 0.5) * 0.05;
    return dunes + smoothstep(0.5, 0.54, field) * 26 + smoothstep(0.6, 0.63, field) * 24;
  },
  arctic: (x, z, s) => {
    const hills = fbm(x / 260, z / 260, s, 4);
    const ridge = 1 - Math.abs(fbm(x / 340 + 9, z / 340, s + 3, 4) * 2 - 1);
    return Math.max(8, hills * 44 - 6) + smoothstep(0.86, 1, ridge) * 46 + noise(x / 30, z / 30, s + 1) * 1.4;
  },
  city: (x, z, s) => {
    const edge = smoothstep(430, 760, Math.max(Math.abs(x), Math.abs(z)));
    return 4 + edge * fbm(x / 150, z / 150, s, 4) * 95;
  },
  moon: (x, z, s) => {
    let h = fbm(x / 210, z / 210, s, 4) * 30;
    // One crater may sit in each cell of a coarse grid.
    const size = 190;
    const cx = Math.floor(x / size);
    const cz = Math.floor(z / size);
    for (let j = cz - 1; j <= cz + 1; j++) {
      for (let i = cx - 1; i <= cx + 1; i++) {
        const r = 25 + hash(i, j, s + 5) * 58;
        const px = (i + 0.2 + hash(i, j, s + 6) * 0.6) * size;
        const pz = (j + 0.2 + hash(i, j, s + 7) * 0.6) * size;
        const d = Math.hypot(x - px, z - pz) / r;
        if (d < 1.6) h += d < 1 ? (d * d - 0.62) * r * 0.3 : 0.114 * r * (1 - smoothstep(1, 1.6, d));
      }
    }
    return h + noise(x / 22, z / 22, s + 1) * 1.2;
  },
};

export class Terrain {
  readonly cells: number;
  readonly heights: Float32Array;
  readonly highest: number;

  constructor(readonly biome: BiomeId, readonly seed: number, flats: readonly Flat[] = [], roads: readonly Road[] = [], readonly size = 1728) {
    this.cells = size / 6;
    const n = this.cells + 1;
    const shape = SHAPES[biome];
    this.heights = new Float32Array(n * n);
    const levels = flats.map((f) => {
      if (f.level !== undefined) return f.level;
      let sum = 0;
      for (let i = 0; i < 8; i++) sum += shape(f.x + Math.cos(i * 0.785) * f.radius * 0.6, f.z + Math.sin(i * 0.785) * f.radius * 0.6, seed);
      return Math.min(sum / 8, 20);
    });
    let highest = 0;
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const x = this.coord(i);
        const z = this.coord(j);
        let h = shape(x, z, seed);
        for (const [a, b] of roads) {
          const p = flats[a]!;
          const q = flats[b]!;
          const dx = q.x - p.x;
          const dz = q.z - p.z;
          const t = clamp(((x - p.x) * dx + (z - p.z) * dz) / (dx * dx + dz * dz), 0, 1);
          // Let the passage wind a little.
          const bend = Math.sin(t * Math.PI) * (noise(t * 5, a + b * 7, seed) - 0.5) * 70;
          const l = Math.hypot(dx, dz);
          const d = Math.hypot(x - p.x - dx * t + (dz / l) * bend, z - p.z - dz * t - (dx / l) * bend);
          const w = 1 - smoothstep(ROAD_WIDTH, ROAD_WIDTH * 2.6, d);
          if (w > 0) h += (levels[a]! + (levels[b]! - levels[a]!) * t + noise(x / 30, z / 30, seed) * 1.5 - h) * w;
        }
        flats.forEach((f, k) => {
          const w = 1 - smoothstep(f.radius, f.radius * 1.9, Math.hypot(x - f.x, z - f.z));
          h += (levels[k]! - h) * w;
        });
        h += smoothstep(size / 2 - 94, size / 2 - 14, Math.max(Math.abs(x), Math.abs(z))) * 60;
        this.heights[j * n + i] = h;
        highest = Math.max(highest, h);
      }
    }
    this.highest = highest;
  }

  coord(index: number): number {
    return (index / this.cells - 0.5) * this.size;
  }

  /** Bilinear height at world position. */
  height(x: number, z: number): number {
    const n = this.cells + 1;
    const limit = this.cells - 1e-4;
    const fx = clamp((x / this.size + 0.5) * this.cells, 0, limit);
    const fz = clamp((z / this.size + 0.5) * this.cells, 0, limit);
    const i = Math.floor(fx);
    const j = Math.floor(fz);
    const u = fx - i;
    const v = fz - j;
    const k = j * n + i;
    const h = this.heights;
    return (h[k]! * (1 - u) + h[k + 1]! * u) * (1 - v) + (h[k + n]! * (1 - u) + h[k + n + 1]! * u) * v;
  }
}
