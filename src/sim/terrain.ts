/** Desert height field. No rendering code here, so the simulation can run headless. */

function hash(x: number, y: number, seed: number): number {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(seed, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function smoothstep(a: number, b: number, v: number): number {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

function noise(x: number, y: number, seed: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const u = smoothstep(0, 1, x - xi);
  const v = smoothstep(0, 1, y - yi);
  const top = hash(xi, yi, seed) * (1 - u) + hash(xi + 1, yi, seed) * u;
  const bottom = hash(xi, yi + 1, seed) * (1 - u) + hash(xi + 1, yi + 1, seed) * u;
  return top * (1 - v) + bottom * v;
}

export class Terrain {
  readonly size = 800;
  readonly cells = 200;
  readonly heights: Float32Array;

  constructor(readonly seed = 7) {
    const n = this.cells + 1;
    this.heights = new Float32Array(n * n);
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        this.heights[j * n + i] = this.generate(this.coord(i), this.coord(j));
      }
    }
  }

  coord(index: number): number {
    return (index / this.cells - 0.5) * this.size;
  }

  private generate(x: number, z: number): number {
    const dunes = noise(x / 90, z / 90, this.seed) * 9 + noise(x / 30, z / 30, this.seed + 1) * 1.6;
    // Keep the start area open; mesas rise further out.
    const open = smoothstep(50, 110, Math.hypot(x, z));
    const field = noise(x / 75, z / 75, this.seed + 2) * open;
    const mesa = smoothstep(0.62, 0.68, field) * 26 + smoothstep(0.76, 0.8, field) * 16;
    const rim = smoothstep(350, 385, Math.max(Math.abs(x), Math.abs(z))) * 45;
    return dunes + mesa + rim;
  }

  /** Bilinear height at world position. */
  height(x: number, z: number): number {
    const n = this.cells + 1;
    const limit = this.cells - 1e-4;
    const fx = Math.max(0, Math.min(limit, (x / this.size + 0.5) * this.cells));
    const fz = Math.max(0, Math.min(limit, (z / this.size + 0.5) * this.cells));
    const i = Math.floor(fx);
    const j = Math.floor(fz);
    const u = fx - i;
    const v = fz - j;
    const at = (a: number, b: number) => this.heights[b * n + a]!;
    return (at(i, j) * (1 - u) + at(i + 1, j) * u) * (1 - v)
      + (at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u) * v;
  }
}
