import type { Terrain } from './terrain';
import { clamp, type Vec2, type Vec3 } from './vec';

/** Footprint and height in metres, and hit points. */
export const BUILDINGS = {
  towerA: { name: 'Skyscraper', w: 26, d: 26, h: 74, hp: 260 },
  towerB: { name: 'High-rise', w: 22, d: 32, h: 48, hp: 200 },
  blockA: { name: 'Apartment block', w: 34, d: 22, h: 26, hp: 130 },
  blockB: { name: 'Offices', w: 26, d: 26, h: 17, hp: 100 },
  factory: { name: 'Factory', w: 38, d: 26, h: 14, hp: 140 },
  hangar: { name: 'Hangar', w: 32, d: 28, h: 14, hp: 130 },
  barracks: { name: 'Barracks', w: 24, d: 11, h: 7, hp: 50 },
  fuel: { name: 'Fuel tank', w: 13, d: 13, h: 11, hp: 45 },
  comms: { name: 'Comms tower', w: 9, d: 9, h: 36, hp: 60 },
  generator: { name: 'Generator', w: 17, d: 12, h: 10, hp: 90 },
  reactor: { name: 'Reactor', w: 26, d: 26, h: 24, hp: 420 },
  crates: { name: 'Containers', w: 13, d: 6, h: 6, hp: 25 },
  shed: { name: 'Shed', w: 8, d: 6, h: 4.5, hp: 14 },
  bunker: { name: 'Bunker', w: 48, d: 17, h: 9, hp: 260 },
  gantry: { name: 'Launch tower', w: 13, d: 13, h: 48, hp: 170 },
  crane: { name: 'Crane', w: 7, d: 7, h: 52, hp: 70 },
  stack: { name: 'Smokestack', w: 9, d: 9, h: 60, hp: 120 },
  ruin: { name: 'Ruin', w: 40, d: 18, h: 30, hp: 300 },
} as const;
export type BuildingKind = keyof typeof BUILDINGS;

export interface BuildingSpec extends Vec2 {
  kind: BuildingKind;
  /** Turned by 90 degrees. */
  turned?: boolean;
  /** Owner: 0 = player's side, 1 = enemy, null = nobody. */
  team?: 0 | 1 | null;
  tag?: string;
  /** Factors of the footprint and of the height, so that no two buildings look the same. */
  wide?: number;
  tall?: number;
}

export interface Building extends Vec3 {
  id: number;
  kind: BuildingKind;
  name: string;
  turned: boolean;
  w: number;
  d: number;
  h: number;
  hp: number;
  maxHp: number;
  team: 0 | 1 | null;
  tag: string;
  dead: boolean;
  wide: number;
  tall: number;
}

export interface RayHit {
  distance: number;
  building: Building | null;
}

/** Steepest climbable slope, height over distance. */
export const MAX_SLOPE = 0.95;
const NAV = 12;
const UNREACHED = 65535;

/** The battlefield: terrain, buildings and path finding. */
export class Arena {
  readonly buildings: Building[];
  /** Distance from the middle to the border of the battlefield. */
  readonly edge: number;
  /** Metres per second squared. */
  readonly gravity: number;
  /** Smoke that nobody sees through, with seconds left. */
  clouds: { x: number; z: number; radius: number; left: number }[] = [];
  private readonly navSize: number;
  private open: Uint8Array | null = null;
  private fields = new Map<string, { at: number; cell: number; dist: Uint16Array }>();

  constructor(readonly terrain: Terrain, specs: readonly BuildingSpec[] = []) {
    this.gravity = terrain.biome === 'moon' ? 5.5 : 14;
    this.edge = terrain.size / 2 - 84;
    this.navSize = terrain.size / NAV;
    this.buildings = specs.map((s, id) => {
      const b = BUILDINGS[s.kind];
      const turned = s.turned ?? false;
      const { wide = 1, tall = 1 } = s;
      const w = (turned ? b.d : b.w) * wide;
      const d = (turned ? b.w : b.d) * wide;
      const hp = Math.round(b.hp * wide * tall);
      const corners = [-1, 1].flatMap((i) => [-1, 1].map((j) => terrain.height(s.x + (i * w) / 2, s.z + (j * d) / 2)));
      return {
        id, kind: s.kind, name: b.name, turned, x: s.x, y: Math.min(...corners), z: s.z, w, d, h: b.h * tall, wide, tall,
        hp, maxHp: hp, team: s.team ?? null, tag: s.tag ?? '', dead: false,
      };
    });
  }

  inside(x: number, z: number): boolean {
    return Math.abs(x) < this.edge && Math.abs(z) < this.edge;
  }

  /** Building whose footprint, grown by `pad`, covers the point and whose roof is above `y`. */
  obstacle(x: number, z: number, y: number, pad: number): Building | null {
    for (const b of this.buildings) {
      if (b.dead || Math.abs(x - b.x) > b.w / 2 + pad || Math.abs(z - b.z) > b.d / 2 + pad) continue;
      if (b.y + b.h > y + 1) return b;
    }
    return null;
  }

  /** Height of the surface under a mech at height `y`: the terrain, or a roof it stands on. */
  ground(x: number, z: number, y: number): number {
    let h = this.terrain.height(x, z);
    for (const b of this.buildings) {
      const top = b.y + b.h;
      if (b.dead || top > y + 1 || top <= h) continue;
      if (Math.abs(x - b.x) <= b.w / 2 && Math.abs(z - b.z) <= b.d / 2) h = top;
    }
    return h;
  }

  /** First thing a ray meets: ground or a building. `d` must be a unit vector. */
  ray(o: Vec3, d: Vec3, max: number): RayHit | null {
    let best = this.rayTerrain(o, d, max);
    let building: Building | null = null;
    for (const b of this.buildings) {
      if (b.dead) continue;
      const t = rayBox(o, d, b, best ?? max);
      if (t !== null) {
        best = t;
        building = b;
      }
    }
    return best === null ? null : { distance: best, building };
  }

  /** Whether one place can be seen from another. */
  clear(from: Vec3, to: Vec3): boolean {
    if (this.clouds.length && this.smoked(from, to)) return false;
    const x = to.x - from.x;
    const y = to.y - from.y;
    const z = to.z - from.z;
    const l = Math.hypot(x, y, z);
    return l < 1 || this.ray(from, { x: x / l, y: y / l, z: z / l }, l) === null;
  }

  private smoked(from: Vec2, to: Vec2): boolean {
    const [dx, dz] = [to.x - from.x, to.z - from.z];
    const l = dx * dx + dz * dz || 1;
    return this.clouds.some((c) => {
      const t = clamp(((c.x - from.x) * dx + (c.z - from.z) * dz) / l, 0, 1);
      return Math.hypot(from.x + dx * t - c.x, from.z + dz * t - c.z) < c.radius;
    });
  }

  private rayTerrain(o: Vec3, d: Vec3, max: number): number | null {
    const { terrain } = this;
    const above = (t: number) => o.y + d.y * t - terrain.height(o.x + d.x * t, o.z + d.z * t);
    const step = 3;
    for (let t = Math.min(step, max); ; t = Math.min(t + step, max)) {
      if (d.y >= 0 && o.y + d.y * t > terrain.highest) return null;
      if (above(t) < 0) {
        let lo = Math.max(0, t - step);
        let hi = t;
        for (let i = 0; i < 7; i++) {
          const mid = (lo + hi) / 2;
          if (above(mid) < 0) hi = mid;
          else lo = mid;
        }
        return hi;
      }
      if (t >= max) return null;
    }
  }

  /** Buildings changed, so paths have to be found again. */
  invalidatePaths(): void {
    this.open = null;
    this.fields.clear();
  }

  private cellOf(v: number): number {
    return clamp(Math.floor((v / this.terrain.size + 0.5) * this.navSize), 0, this.navSize - 1);
  }

  private centre(i: number): number {
    return ((i + 0.5) / this.navSize - 0.5) * this.terrain.size;
  }

  private buildNav(): Uint8Array {
    const n = this.navSize;
    const open = new Uint8Array(n * n);
    const { terrain } = this;
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const x = this.centre(i);
        const z = this.centre(j);
        if (!this.inside(x, z)) continue;
        let steep = 0;
        for (let k = -6; k <= 6; k += 6) {
          steep = Math.max(
            steep,
            Math.abs(terrain.height(x + 6, z + k) - terrain.height(x, z + k)), Math.abs(terrain.height(x, z + k) - terrain.height(x - 6, z + k)),
            Math.abs(terrain.height(x + k, z + 6) - terrain.height(x + k, z)), Math.abs(terrain.height(x + k, z) - terrain.height(x + k, z - 6)),
          );
        }
        if (steep / 6 < MAX_SLOPE * 0.85) open[j * n + i] = 1;
      }
    }
    for (const b of this.buildings) {
      if (b.dead) continue;
      const pad = 5;
      for (let j = this.cellOf(b.z - b.d / 2 - pad); j <= this.cellOf(b.z + b.d / 2 + pad); j++) {
        for (let i = this.cellOf(b.x - b.w / 2 - pad); i <= this.cellOf(b.x + b.w / 2 + pad); i++) {
          if (Math.abs(this.centre(i) - b.x) < b.w / 2 + pad && Math.abs(this.centre(j) - b.z) < b.d / 2 + pad) open[j * n + i] = 0;
        }
      }
    }
    return open;
  }

  /** Path distance in cells from everywhere to the goal. Recomputed at most every 0.7 s per key. */
  private field(key: string, goal: Vec2, now: number): Uint16Array {
    const n = this.navSize;
    const cell = this.cellOf(goal.z) * n + this.cellOf(goal.x);
    const known = this.fields.get(key);
    if (known && (known.cell === cell || now - known.at < 0.7)) return known.dist;

    const open = (this.open ??= this.buildNav());
    const dist = known?.dist ?? new Uint16Array(n * n);
    dist.fill(UNREACHED);
    const queue = new Int32Array(n * n);
    let head = 0;
    let tail = 0;
    dist[cell] = 0;
    queue[tail++] = cell;
    // A goal next to a wall or on a roof still has to spread to open ground around it.
    if (!open[cell]) {
      const gi = cell % n;
      const gj = Math.floor(cell / n);
      for (let j = Math.max(0, gj - 3); j <= Math.min(n - 1, gj + 3); j++) {
        for (let i = Math.max(0, gi - 3); i <= Math.min(n - 1, gi + 3); i++) {
          const k = j * n + i;
          if (open[k] && dist[k] === UNREACHED) {
            dist[k] = 1;
            queue[tail++] = k;
          }
        }
      }
    }
    while (head < tail) {
      const k = queue[head++]!;
      const next = dist[k]! + 1;
      const i = k % n;
      const visit = (to: number) => {
        if (open[to] && dist[to] === UNREACHED) {
          dist[to] = next;
          queue[tail++] = to;
        }
      };
      if (i > 0) visit(k - 1);
      if (i < n - 1) visit(k + 1);
      if (k >= n) visit(k - n);
      if (k < n * (n - 1)) visit(k + n);
    }
    this.fields.set(key, { at: now, cell, dist });
    return dist;
  }

  /** Length of the walk in metres, or null when the goal cannot be reached. */
  pathLength(key: string, from: Vec2, goal: Vec2, now: number): number | null {
    const d = this.field(key, goal, now)[this.cellOf(from.z) * this.navSize + this.cellOf(from.x)]!;
    return d === UNREACHED ? null : d * NAV;
  }

  /** Heading of the next stretch of the way to the goal, or null when there is no way. */
  pathHeading(key: string, from: Vec2, goal: Vec2, now: number): number | null {
    const n = this.navSize;
    const dist = this.field(key, goal, now);
    let i = this.cellOf(from.x);
    let j = this.cellOf(from.z);
    // Look a few cells ahead to smooth out the grid.
    for (let hop = 0; hop < 3; hop++) {
      let best = dist[j * n + i]!;
      let bi = i;
      let bj = j;
      for (let b = Math.max(0, j - 1); b <= Math.min(n - 1, j + 1); b++) {
        for (let a = Math.max(0, i - 1); a <= Math.min(n - 1, i + 1); a++) {
          const d = dist[b * n + a]!;
          if (d >= best) continue;
          // Do not cut corners.
          if (hop > 0 || best !== UNREACHED) {
            if (a !== i && b !== j && (dist[j * n + a] === UNREACHED || dist[b * n + i] === UNREACHED)) continue;
          }
          best = d;
          bi = a;
          bj = b;
        }
      }
      if (bi === i && bj === j) break;
      i = bi;
      j = bj;
    }
    const x = this.centre(i);
    const z = this.centre(j);
    if (Math.hypot(x - from.x, z - from.z) < 1 || dist[j * n + i] === UNREACHED) return null;
    return Math.atan2(from.x - x, from.z - z);
  }

  /** Whether a mech can walk straight for the given distance. */
  walkable(from: Vec2, heading: number, length: number, radius: number): boolean {
    let h = this.terrain.height(from.x, from.z);
    for (let d = 4; d <= length; d += 4) {
      const x = from.x - Math.sin(heading) * d;
      const z = from.z - Math.cos(heading) * d;
      if (!this.inside(x, z)) return false;
      const next = this.terrain.height(x, z);
      if (Math.abs(next - h) / 4 > MAX_SLOPE * 0.8 || this.obstacle(x, z, h, radius + 0.5)) return false;
      h = next;
    }
    return true;
  }
}

function rayBox(o: Vec3, d: Vec3, b: Building, max: number): number | null {
  let near = 0;
  let far = max;
  const slab = (origin: number, dir: number, lo: number, hi: number): boolean => {
    if (Math.abs(dir) < 1e-9) return origin >= lo && origin <= hi;
    const a = (lo - origin) / dir;
    const c = (hi - origin) / dir;
    near = Math.max(near, Math.min(a, c));
    far = Math.min(far, Math.max(a, c));
    return near <= far;
  };
  return slab(o.x, d.x, b.x - b.w / 2, b.x + b.w / 2)
    && slab(o.z, d.z, b.z - b.d / 2, b.z + b.d / 2)
    && slab(o.y, d.y, b.y, b.y + b.h) ? near : null;
}
