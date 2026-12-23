import type { BiomeId, Terrain } from './terrain';
import type { Unit } from './unit';
import { clamp, createRandom, distance2d, type Random, type Vec2, type Vec3 } from './vec';

/**
 * Living woods: trees hide whoever stands behind them, stop shots, fall over and burn.
 * A map asks for them with `woods` in its MissionDef; without it trees are only scenery. See docs/zivy-les.md.
 */
export interface WoodsSpec {
  /** Times the usual number of trees of the biome; 0 leaves only the groves. */
  density?: number;
  /** Woods at chosen places, on any biome */
  groves?: readonly Grove[];
  /** Places without trees, besides the start and the middle of each flat */
  clear?: readonly (Vec2 & { radius: number })[];
  /** Direction into which the wind blows, as a heading (0 = north, positive = left), and its strength 0..1 */
  wind?: { heading: number; strength: number };
  /** How easily it burns: 1 is a dry forest, 0 never burns. By default the biome decides. */
  dry?: number;
}

export interface Grove extends Vec2 {
  radius: number;
  /** 1 is as thick as the forest gets, which is the default */
  thick?: number;
  kind?: TreeKind;
}

export type TreeKind = 'spruce' | 'leafy' | 'bare';

/** Shapes at size 1, in metres. They have to fit the models in `gfx/plants.ts`. */
const SHAPES: Record<TreeKind, { height: number; trunk: number; crown: number }> = {
  spruce: { height: 11, trunk: 0.3, crown: 3.1 },
  leafy: { height: 8, trunk: 0.24, crown: 2.8 },
  bare: { height: 9, trunk: 0.28, crown: 0 },
};

export interface Tree extends Vec3 {
  id: number;
  kind: TreeKind;
  /** Factors of its width and of its height */
  size: number;
  tall: number;
  turn: number;
  height: number;
  trunk: number;
  /** Largest radius of the crown */
  crown: number;
  hp: number;
  /** Direction in which it has fallen, as a unit vector; null while it stands */
  fallen: Vec2 | null;
  /** Only a black trunk is left. */
  burnt: boolean;
}

/** A square of the ground that burns as a whole. */
export interface Plot extends Vec3 {
  id: number;
  trees: Tree[];
  /** How much there is to burn, 0..1; below `BARE` fire does not get here. */
  fuel: number;
  /** How far it has been heated up; it catches fire at 1. */
  heat: number;
  state: 'green' | 'burning' | 'burnt';
  /** Seconds since it caught fire, and for how long it burns */
  age: number;
  time: number;
  /** Whoever has set it on fire */
  by: Unit | null;
}

export type WoodsEvent =
  | { type: 'felled'; tree: Tree; by: Unit | null }
  | { type: 'burnt'; tree: Tree }
  | { type: 'ignited' | 'ashes'; plot: Plot };

/** How the woods behave. All numbers to tune are here. */
export const WOODS = {
  /** Metres of foliage along a line of sight that hide whoever is behind them: one large crown, or the edges of two or three */
  hides: 7,
  /** Foliage nearer to either end than this does not count, so that nobody is blinded by the tree in front of the nose. */
  near: 7,
  /** What a metre through a burning plot counts for, and how high its smoke stands */
  smoke: 0.4,
  column: 38,
  /** Hit points of a tree: a base, and more for each unit of its size */
  hp: [5, 5],
  /** Metres around an explosion of a weapon without `blast` in which trees are hit as well */
  splash: 3,
  /** Share of its speed that a machine of one ton loses with a tree of size 1 */
  drag: 4,
  /** Seconds a plot with full fuel burns */
  burning: 32,
  /** Heating of the next plot per second, without wind; and how much the wind adds downwind and takes away upwind */
  spread: 0.055,
  wind: 1.9,
  /** Heat that a plot loses per second when nothing burns next to it */
  fades: 0.03,
  /** Plots that may burn at once, for the sake of the phone; the others catch fire later. */
  most: 80,
  /** Heat per second for machines in the fire; damage per second for those that are not mechs */
  scorch: 11,
  damage: 1.6,
  /** How far from a burning plot it is still hot */
  glow: 11,
  /** Share of the burnt trees that fall over in the end */
  falls: 0.3,
} as const;

/** Side of a plot in metres */
export const PLOT = 16;
/** Less fuel than this does not burn: roads and clearings stop a fire. */
const BARE = 0.18;
/** Trees per model kind on a map of 1728 m, as in `gfx/Scenery.ts` */
const PLANTS: Partial<Record<BiomeId, readonly [kind: TreeKind, count: number, size: (r: Random) => number, slope: number, grows: (wood: number, r: Random) => boolean][]>> = {
  forest: [
    ['spruce', 2280, (r) => 1.1 + r() ** 1.4 * 1.15, 0.75, (wood, r) => r() < wood],
    ['leafy', 420, (r) => 0.9 + r() * 0.9, 0.5, (wood) => wood < 0.8],
    ['bare', 60, (r) => 0.7 + r() * 0.7, 0.5, () => true],
  ],
  arctic: [
    ['spruce', 1560, (r) => 0.85 + r() ** 1.5 * 1.25, 0.6, (wood, r) => r() < wood],
    ['bare', 110, (r) => 0.6 + r() * 0.7, 0.5, () => true],
  ],
};
const DRY: Partial<Record<BiomeId, number>> = { forest: 1, arctic: 0.45, desert: 1.3, mesa: 1.3 };
/** Square metres for each tree of a grove that is as thick as possible */
const ROOM = 85;
const AROUND = [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]] as const;
const NONE: readonly Tree[] = [];

export class Woods {
  readonly trees: Tree[] = [];
  /** Plots on fire at the moment */
  burning: Plot[] = [];
  readonly wind: { heading: number; strength: number };
  /** Unit vector of the direction into which it blows */
  readonly blows: Vec2;
  readonly dry: number;
  /** All of them, row after row from the north-west, `n` in a row */
  readonly plots: Plot[] = [];
  readonly n: number;
  private readonly half: number;
  /** For each plot the trees whose crown reaches into it */
  private readonly over: (Tree[] | undefined)[] = [];
  private readonly seen: Uint32Array;
  private rays = 0;
  private events: WoodsEvent[] = [];
  /** Of its own, so that a fire does not change the luck of the shots */
  private readonly random: Random;
  private clock = 0;
  /** The performance test decides what burns. */
  private held = false;
  /** Plots that are warm but do not burn */
  private readonly warm = new Set<Plot>();

  /** `keepClear` are the start and the flats of the map, `taken` tells where a building stands. */
  constructor(private readonly terrain: Terrain, spec: WoodsSpec, keepClear: readonly Vec2[], taken: (x: number, z: number, y: number) => boolean, edge: number) {
    this.half = terrain.size / 2;
    this.n = Math.ceil(terrain.size / PLOT);
    this.random = createRandom(terrain.seed * 37 + 11);
    this.wind = spec.wind ?? { heading: 0, strength: 0.6 };
    this.blows = { x: -Math.sin(this.wind.heading), z: -Math.cos(this.wind.heading) };
    this.dry = spec.dry ?? DRY[terrain.biome] ?? 1;
    this.plant(spec, keepClear, taken, edge);
    this.seen = new Uint32Array(this.trees.length);
    this.layPlots(spec.groves ?? []);
  }

  // ---- Planting -----------------------------------------------------------------------------

  private plant({ density = 1, groves = [], clear = [] }: WoodsSpec, keepClear: readonly Vec2[], taken: (x: number, z: number, y: number) => boolean, edge: number): void {
    const { terrain } = this;
    const random = createRandom(terrain.seed * 91 + 5);
    const put = (kind: TreeKind, x: number, z: number, size: number, steepest: number, grows: () => boolean): boolean => {
      if (Math.abs(x) > edge || Math.abs(z) > edge) return false;
      const y = terrain.height(x, z);
      const slope = Math.hypot(terrain.height(x + 3, z) - y, terrain.height(x, z + 3) - y) / 3;
      if (slope > steepest || terrain.works?.closed?.(x, z) || terrain.room(x, z) || !grows() || terrain.track(x, z) > 0.15 || taken(x, z, y)) return false;
      if (keepClear.some((p) => distance2d(p, { x, z }) < 26) || clear.some((p) => distance2d(p, { x, z }) < p.radius)) return false;
      const shape = SHAPES[kind];
      const tall = size * (0.8 + random() * 0.4);
      this.trees.push({
        id: this.trees.length, kind, x, y, z, size, tall, turn: random() * 6.28, height: shape.height * tall, trunk: shape.trunk * size, crown: shape.crown * size,
        hp: WOODS.hp[0] + WOODS.hp[1] * size, fallen: null, burnt: false,
      });
      return true;
    };
    const more = (terrain.size / 1728) ** 2 * density;
    for (const [kind, count, size, steepest, grows] of PLANTS[terrain.biome] ?? []) {
      const goal = Math.round(count * more);
      for (let done = 0, tries = 0; done < goal && tries < goal * 14; tries++) {
        const [x, z] = [(random() - 0.5) * edge * 2, (random() - 0.5) * edge * 2];
        if (put(kind, x, z, size(random), steepest, () => grows(terrain.wood(x, z), random))) done++;
      }
    }
    for (const g of groves) {
      const goal = Math.round((Math.PI * g.radius ** 2 * (g.thick ?? 1)) / ROOM);
      const kind = g.kind ?? (terrain.biome === 'arctic' || terrain.biome === 'forest' ? 'spruce' : 'leafy');
      for (let done = 0, tries = 0; done < goal && tries < goal * 6; tries++) {
        const [r, a] = [g.radius * Math.sqrt(random()), random() * 6.28];
        if (put(kind, g.x + Math.cos(a) * r, g.z + Math.sin(a) * r, 0.95 + random() * 0.95, 0.75, () => true)) done++;
      }
    }
  }

  private layPlots(groves: readonly Grove[]): void {
    const { n, half, terrain } = this;
    for (let k = 0; k < n * n; k++) {
      const [x, z] = [((k % n) + 0.5) * PLOT - half, (Math.floor(k / n) + 0.5) * PLOT - half];
      this.plots.push({ id: k, x, y: 0, z, trees: [], fuel: 0, heat: 0, state: 'green', age: 0, time: 0, by: null });
    }
    for (const t of this.trees) {
      this.plotAt(t.x, t.z)!.trees.push(t);
      const r = Math.max(t.crown, 1);
      for (let j = this.index(t.z - r); j <= this.index(t.z + r); j++) for (let i = this.index(t.x - r); i <= this.index(t.x + r); i++) (this.over[j * n + i] ??= []).push(t);
    }
    for (const p of this.plots) {
      // A little dry grass and undergrowth joins trees that stand apart.
      const under = Math.max(terrain.wood(p.x, p.z), ...groves.map((g) => (distance2d(g, p) < g.radius ? g.thick ?? 1 : 0)));
      if (!p.trees.length && under <= 0) continue;
      p.y = terrain.height(p.x, p.z);
      // Half a plot of open road is enough to stop it, also at the corners.
      p.fuel = terrain.track(p.x, p.z) > 0.04 ? 0 : clamp(under * 0.35 + p.trees.reduce((sum, t) => sum + (t.crown > 0 ? 0.2 : 0.06) * t.size, 0), 0, 1);
    }
  }

  private index(v: number): number {
    return clamp(Math.floor((v + this.half) / PLOT), 0, this.n - 1);
  }

  plotAt(x: number, z: number): Plot | null {
    return Math.abs(x) < this.half && Math.abs(z) < this.half ? this.plots[this.index(z) * this.n + this.index(x)]! : null;
  }

  takeEvents(): WoodsEvent[] {
    const e = this.events;
    this.events = [];
    return e;
  }

  // ---- Sight and shots ------------------------------------------------------------------------

  /** Calls `visit` for each plot under a line, with where the line enters and leaves it, until that returns true. */
  private walk(o: Vec2, dx: number, dz: number, length: number, visit: (k: number, t0: number, t1: number) => boolean): void {
    let i = Math.floor((o.x + this.half) / PLOT);
    let j = Math.floor((o.z + this.half) / PLOT);
    const next = (start: number, dir: number, cell: number) => (dir > 0 ? ((cell + 1) * PLOT - this.half - start) / dir : dir < 0 ? (cell * PLOT - this.half - start) / dir : Infinity);
    for (let t = 0; t < length;) {
      const [tx, tz] = [next(o.x, dx, i), next(o.z, dz, j)];
      const end = Math.min(tx, tz, length);
      if (i >= 0 && j >= 0 && i < this.n && j < this.n && visit(j * this.n + i, t, end)) return;
      if (end >= length) return;
      t = end;
      if (tx <= tz) i += Math.sign(dx);
      else j += Math.sign(dz);
    }
  }

  /** Metres of foliage and smoke between two places; stops counting at `enough`. */
  foliage(from: Vec3, to: Vec3, enough: number = WOODS.hides): number {
    const [x, y, z] = [to.x - from.x, to.y - from.y, to.z - from.z];
    const flat = Math.hypot(x, z);
    if (flat < WOODS.near * 2) return 0;
    const [dx, dz, rise] = [x / flat, z / flat, y / flat];
    const ray = ++this.rays;
    let sum = 0;
    this.walk(from, dx, dz, flat, (k, t0, t1) => {
      const p = this.plots[k]!;
      if (p.state === 'burning') {
        const h = from.y + rise * (t0 + t1) * 0.5 - p.y;
        if (h < WOODS.column) sum += (t1 - t0) * WOODS.smoke * strength(p);
      }
      for (const t of this.over[k] ?? NONE) {
        if (t.fallen || t.burnt || t.crown === 0 || this.seen[t.id] === ray) continue;
        this.seen[t.id] = ray;
        const along = (t.x - from.x) * dx + (t.z - from.z) * dz;
        if (along < WOODS.near || along > flat - WOODS.near) continue;
        const r = crownAt(t, from.y + rise * along - t.y);
        const miss = (t.x - from.x) * dz - (t.z - from.z) * dx;
        if (Math.abs(miss) < r) sum += 2 * Math.sqrt(r * r - miss * miss);
      }
      return sum >= enough;
    });
    return sum;
  }

  hides(from: Vec3, to: Vec3): boolean {
    return this.foliage(from, to) >= WOODS.hides;
  }

  /** First trunk that a shot meets. `d` must be a unit vector. */
  trunk(o: Vec3, d: Vec3, max: number): { tree: Tree; distance: number } | null {
    const flat = Math.hypot(d.x, d.z);
    if (flat < 1e-3) return null;
    const [dx, dz] = [d.x / flat, d.z / flat];
    const found: { tree: Tree | null } = { tree: null };
    let nearest = max * flat;
    this.walk(o, dx, dz, nearest, (k, _t0, t1) => {
      for (const t of this.over[k] ?? NONE) {
        if (t.fallen) continue;
        const along = (t.x - o.x) * dx + (t.z - o.z) * dz;
        const miss = (t.x - o.x) * dz - (t.z - o.z) * dx;
        if (Math.abs(miss) >= t.trunk) continue;
        const at = along - Math.sqrt(t.trunk ** 2 - miss * miss);
        if (at < 0 || at > nearest) continue;
        const h = o.y + (d.y / flat) * at - t.y;
        // Above this the trunk is too thin to stop anything.
        if (h < -1 || h > t.height * 0.7) continue;
        nearest = at;
        found.tree = t;
      }
      return found.tree !== null && nearest <= t1;
    });
    return found.tree && { tree: found.tree, distance: nearest / flat };
  }

  // ---- Falling --------------------------------------------------------------------------------

  private *near(x: number, z: number, radius: number): Generator<Tree> {
    for (let j = this.index(z - radius); j <= this.index(z + radius); j++) {
      for (let i = this.index(x - radius); i <= this.index(x + radius); i++) {
        for (const t of this.plots[j * this.n + i]!.trees) if (Math.hypot(t.x - x, t.z - z) < radius) yield t;
      }
    }
  }

  /** The tree falls away from a place. */
  fell(t: Tree, from: Vec2, by: Unit | null): void {
    if (t.fallen) return;
    const [x, z] = [t.x - from.x, t.z - from.z];
    const l = Math.hypot(x, z);
    t.fallen = l > 0.01 ? { x: x / l, z: z / l } : { x: 1, z: 0 };
    this.events.push({ type: 'felled', tree: t, by });
  }

  /** A shot hits a trunk. */
  damage(t: Tree, amount: number, from: Vec2, by: Unit | null): void {
    t.hp -= amount * (t.burnt ? 2 : 1);
    if (t.hp <= 0) this.fell(t, from, by);
  }

  /** An explosion hits every tree around it, less with distance. */
  blast(at: Vec3, radius: number, amount: number, by: Unit | null, struck: Tree | null = null): void {
    for (const t of this.near(at.x, at.z, radius)) {
      if (t.fallen || t === struck || at.y > t.y + t.height) continue;
      this.damage(t, amount * (1 - Math.hypot(t.x - at.x, t.z - at.z) / radius), at, by);
    }
  }

  /** A machine walks through; it knocks over whatever it touches. Returns the size of all these trees together. */
  trample(u: Unit): number {
    const { x, z } = u.mech;
    let sum = 0;
    for (const t of this.near(x, z, u.chassis.radius + 0.4)) {
      if (t.fallen) continue;
      sum += t.size;
      this.fell(t, { x, z }, u);
    }
    return sum;
  }

  // ---- Fire -----------------------------------------------------------------------------------

  /** Bring heat to a place; at 1 it catches fire. */
  heat(x: number, z: number, amount: number, by: Unit | null = null): void {
    const p = this.plotAt(x, z);
    if (!p || this.held || p.state !== 'green' || p.fuel < BARE) return;
    p.heat += amount * this.dry;
    p.by = by ?? p.by;
    this.warm.add(p);
  }

  /** A flame passes along a line and warms what is below it. */
  lick(from: Vec3, to: Vec3, amount: number, by: Unit | null): void {
    const l = distance2d(from, to);
    if (l < 1) return;
    this.walk(from, (to.x - from.x) / l, (to.z - from.z) / l, l, (k, t0, t1) => {
      const p = this.plots[k]!;
      const y = from.y + ((to.y - from.y) * (t0 + t1)) / 2 / l;
      // Not right at the nozzle, or whoever shoots would stand in the fire
      if (t1 > 12 && y - p.y < 14) this.heat(p.x, p.z, amount, by);
      return false;
    });
  }

  private ignite(p: Plot): void {
    p.state = 'burning';
    p.heat = 1;
    p.age = 0;
    p.time = WOODS.burning * (0.55 + 0.45 * p.fuel);
    this.warm.delete(p);
    this.burning.push(p);
    this.events.push({ type: 'ignited', plot: p });
  }

  /** How hot it is at a place because of the fire: 1 in the middle of it, 0 out of its reach. */
  hot(x: number, z: number): number {
    if (!this.burning.length) return 0;
    let most = 0;
    const [ci, cj] = [this.index(x), this.index(z)];
    for (let j = Math.max(0, cj - 1); j <= Math.min(this.n - 1, cj + 1); j++) {
      for (let i = Math.max(0, ci - 1); i <= Math.min(this.n - 1, ci + 1); i++) {
        const p = this.plots[j * this.n + i]!;
        if (p.state !== 'burning') continue;
        const gap = Math.hypot(Math.max(0, Math.abs(x - p.x) - PLOT / 2), Math.max(0, Math.abs(z - p.z) - PLOT / 2));
        most = Math.max(most, strength(p) * (gap === 0 ? 1 : 0.45 * (1 - gap / WOODS.glow)));
      }
    }
    return most;
  }

  /** Whether flames stand between a place and another a few metres ahead of it. */
  flames(x: number, z: number): boolean {
    const p = this.burning.length ? this.plotAt(x, z) : null;
    return p !== null && p.state === 'burning' && strength(p) > 0.25;
  }

  step(dt: number): void {
    this.clock += dt;
    if (!this.burning.length && !this.warm.size) return;
    for (const p of this.burning) this.burn(p, dt);
    // Spreading is slow, so it is enough to work it out four times a second.
    if (this.clock < 0.25) return;
    const time = this.clock;
    this.clock = 0;
    for (const p of this.burning) if (p.state === 'burning') this.spread(p, time);
    this.burning = this.burning.filter((p) => p.state === 'burning');
    for (const p of [...this.warm]) {
      if (p.heat >= 1 && this.burning.length < WOODS.most) this.ignite(p);
      else if ((p.heat = Math.min(p.heat, 1.2) - WOODS.fades * time) <= 0) {
        p.heat = 0;
        this.warm.delete(p);
      }
    }
  }

  private burn(p: Plot, dt: number): void {
    p.age += dt;
    // The crowns go up one after another.
    for (const t of p.trees) if (!t.burnt && p.age > p.time * (0.25 + ((t.id * 0.618) % 1) * 0.5)) {
      t.burnt = true;
      this.events.push({ type: 'burnt', tree: t });
    }
    if (p.age < p.time) return;
    p.state = 'burnt';
    p.fuel = 0;
    this.events.push({ type: 'ashes', plot: p });
    for (const t of p.trees) if (!t.fallen && this.random() < WOODS.falls) this.fell(t, { x: t.x - this.blows.x + (this.random() - 0.5) * 1.5, z: t.z - this.blows.z + (this.random() - 0.5) * 1.5 }, null);
  }

  private spread(p: Plot, time: number): void {
    const i = p.id % this.n;
    const j = (p.id - i) / this.n;
    const power = strength(p);
    for (const [a, b] of AROUND) {
      if (i + a < 0 || j + b < 0 || i + a >= this.n || j + b >= this.n) continue;
      const q = this.plots[(j + b) * this.n + i + a]!;
      if (q.state !== 'green' || q.fuel < BARE) continue;
      const l = Math.hypot(a, b);
      const down = ((a * this.blows.x + b * this.blows.z) / l) * this.wind.strength * WOODS.wind;
      const up = clamp((q.y - p.y) / 12, -0.4, 0.8);
      // Fire runs uphill and with the wind, and dies out slowly against it.
      const push = (down > 0 ? 1 + down : 1 / (1 - down * 1.6)) * (1 + up);
      this.heat(q.x, q.z, (WOODS.spread * power * push * (0.5 + q.fuel) * (0.6 + this.random() * 0.8) * time) / l, p.by);
    }
  }

  /** Only for measuring: keep the plots nearest to a place on fire, and no others. Whoever stands there stays out of the heat. */
  hold(count: number, at: Vec2): void {
    this.held = true;
    if (this.burning.length !== count) {
      const near = this.plots.filter((p) => p.fuel >= BARE && distance2d(p, at) > 24).sort((p, q) => distance2d(p, at) - distance2d(q, at)).slice(0, count);
      for (const p of this.burning) if (!near.includes(p)) p.state = 'green';
      this.burning = this.burning.filter((p) => p.state === 'burning');
      for (const p of near) if (p.state !== 'burning') this.ignite(p);
      this.warm.clear();
    }
    for (const p of this.burning) p.age = Math.min(p.age, p.time * 0.24);
  }
}

/** How fiercely a plot burns: it grows for some seconds and dies down in the end. */
export const strength = (p: Plot): number => (p.state === 'burning' ? Math.min(1, 0.25 + p.age / 5, (p.time - p.age) / 9) : 0);

/** Radius of the crown at a height above the foot of the tree. */
function crownAt(t: Tree, h: number): number {
  const k = h / t.height;
  if (t.kind === 'leafy') {
    const up = (k - 0.68) / 0.34;
    return Math.abs(up) < 1 ? t.crown * Math.sqrt(1 - up * up) : 0;
  }
  // A cone that begins a little above the ground
  return k < 0.1 || k > 1 ? 0 : t.crown * (1 - (k - 0.1) / 0.9);
}
