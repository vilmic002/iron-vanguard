import { assemble, type Rig, type Spot } from './rigs';
import type { Terrain } from './terrain';
import { clamp, type Vec2, type Vec3 } from './vec';
import { Woods, type Tree, type WoodsSpec } from './woods';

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
  gate: { name: 'Blast door', w: 36, d: 5, h: 27, hp: 240 },
  door: { name: 'Bulkhead', w: 36, d: 4, h: 26, hp: 520 },
  crack: { name: 'Cracked wall', w: 36, d: 5, h: 26, hp: 110 },
  console: { name: 'Control panel', w: 4, d: 2.4, h: 4.4, hp: 60 },
  pillar: { name: 'Pillar', w: 9, d: 9, h: 46, hp: 900 },
  vat: { name: 'Culture tank', w: 8, d: 8, h: 15, hp: 45 },
  deck: { name: 'Viaduct', w: 18, d: 30, h: 2.4, hp: 260 },
  pier: { name: 'Bridge pier', w: 6, d: 3.6, h: 18, hp: 150 },
  block: { name: 'Steel block', w: 11, d: 11, h: 9, hp: 9000 },
  plate: { name: 'Pressure plate', w: 17, d: 17, h: 0.6, hp: 9000 },
  derrick: { name: 'Derrick', w: 13, d: 13, h: 90, hp: 160 },
  valve: { name: 'Sluice valve', w: 7, d: 5, h: 8, hp: 9000 },
  rampart: { name: 'Rampart', w: 48, d: 10, h: 17, hp: 1400 },
  bastion: { name: 'Bastion', w: 22, d: 22, h: 27, hp: 1600 },
  keep: { name: 'Keep', w: 52, d: 40, h: 34, hp: 620 },
  relay: { name: 'Power relay', w: 4, d: 4, h: 13, hp: 9000 },
  lift: { name: 'Platform', w: 22, d: 22, h: 2, hp: 9000 },
  // The giants of Verdigris
  dais: { name: 'Array platform', w: 84, d: 84, h: 6, hp: 9000 },
  transmitter: { name: 'Transmitter', w: 12, d: 12, h: 66, hp: 620 },
  wheel: { name: 'Transmitter wheel', w: 68, d: 68, h: 9, hp: 420 },
  spire: { name: 'Control tower', w: 16, d: 16, h: 74, hp: 420 },
  watch: { name: 'Guard tower', w: 9, d: 9, h: 19, hp: 80 },
  dome: { name: 'Radar dome', w: 40, d: 40, h: 24, hp: 260 },
  cooler: { name: 'Cooling tower', w: 17, d: 17, h: 27, hp: 160 },
  shelter: { name: 'Shelter', w: 44, d: 34, h: 19, hp: 220 },
  sweeper: { name: 'Searchlight tower', w: 7, d: 7, h: 46, hp: 60 },
  pylon: { name: 'Power line', w: 6, d: 6, h: 42, hp: 45 },
  feeder: { name: 'Power feeder', w: 26, d: 20, h: 22, hp: 190 },
  // What moves as a whole; see rigs.ts
  hull: { name: 'Harvester', w: 50, d: 128, h: 11, hp: 90000 },
  tread: { name: 'Ramp', w: 22, d: 3.4, h: 1, hp: 90000 },
  track: { name: 'Track unit', w: 11, d: 38, h: 9, hp: 400 },
  works: { name: 'Refinery', w: 24, d: 30, h: 34, hp: 900 },
  silo: { name: 'Salt silo', w: 13, d: 13, h: 20, hp: 240 },
  helm: { name: 'Harvester bridge', w: 28, d: 12, h: 15, hp: 380 },
  boiler: { name: 'Boiler', w: 20, d: 18, h: 15, hp: 460 },
  siege: { name: 'Siege gun', w: 12, d: 14, h: 8, hp: 230 },
  candle: { name: 'Launch ship', w: 38, d: 38, h: 122, hp: 760 },
  wagon: { name: 'Rail car', w: 9, d: 26, h: 9, hp: 90 },
  engine: { name: 'Locomotive', w: 10, d: 30, h: 12, hp: 420 },
  keel: { name: 'Freighter', w: 40, d: 118, h: 4, hp: 90000 },
  flank: { name: 'Freighter', w: 5, d: 112, h: 27, hp: 90000 },
  roof: { name: 'Freighter', w: 44, d: 112, h: 5, hp: 90000 },
  prow: { name: 'Freighter', w: 44, d: 40, h: 36, hp: 90000 },
  nacelle: { name: 'Engine pod', w: 15, d: 26, h: 15, hp: 90000 },
  span: { name: 'Bridge', w: 72, d: 34, h: 5, hp: 700 },
  trestle: { name: 'Bridge pier', w: 58, d: 9, h: 40, hp: 320 },
  floe: { name: 'Ice', w: 13, d: 13, h: 1.6, hp: 60 },
  // Houses of the plain
  cottage: { name: 'Cottage', w: 13, d: 8, h: 8, hp: 24 },
  barn: { name: 'Barn', w: 22, d: 13, h: 12, hp: 40 },
  rick: { name: 'Hayrick', w: 7, d: 7, h: 6.5, hp: 8 },
  mill: { name: 'Windmill', w: 11, d: 11, h: 21, hp: 70 },
  chapel: { name: 'Chapel', w: 11, d: 20, h: 27, hp: 80 },
} as const;
export type BuildingKind = keyof typeof BUILDINGS;

export interface BuildingSpec extends Vec2 {
  kind: BuildingKind;
  /** Turned by 90 degrees. */
  turned?: boolean;
  /** Turned by any angle, in radians to the left. */
  yaw?: number;
  /** A door that stands open at the beginning */
  open?: boolean;
  /** Hit points, if other than those of its kind and size */
  hp?: number;
  /** Height of the roof, for what hangs in the air. */
  top?: number;
  /** Owner: 0 = player's side, 1 = enemy, null = nobody. */
  team?: 0 | 1 | null;
  tag?: string;
  /** Factors of the footprint and of the height, so that no two buildings look the same. */
  wide?: number;
  tall?: number;
  /** Factor of the depth alone; the same as `wide` when left out. */
  deep?: number;
  /** Direction in which it always falls and stays lying as a bridge */
  falls?: number;
  /** Part of a road: mechs walk over it as if it were land. */
  bridge?: boolean;
  /** Part of something that moves as a whole */
  rig?: Spot;
}

export interface Building extends Vec3 {
  id: number;
  kind: BuildingKind;
  name: string;
  turned: boolean;
  /** Pulled at its top it leans that way */
  lean?: { x: number; z: number; angle: number };
  yaw: number;
  cos: number;
  sin: number;
  /** One can walk below it. */
  hangs: boolean;
  w: number;
  d: number;
  h: number;
  hp: number;
  maxHp: number;
  team: 0 | 1 | null;
  tag: string;
  dead: boolean;
  /** A door that has been raised; nothing is in the way any more. */
  open: boolean;
  wide: number;
  tall: number;
  deep: number;
  /** Direction in which it falls to become a bridge; null for everything else */
  falls: number | null;
  /** It lies on its side: where its foot is and in which direction it fell */
  lying: (Vec3 & { yaw: number }) | null;
  /** Mechs walk over it as if it were land. */
  bridge: boolean;
  /** Without power: whatever turns or shines on it runs down. */
  idle: boolean;
  /** It belongs to something that moves; paths are found as if it were not there. */
  rig?: string;
}

/** Water or molten rock in a part of the map. Its level can change during a battle. */
export interface Pool {
  id: string;
  west: number;
  east: number;
  north: number;
  south: number;
  kind: 'water' | 'lava';
  level: number;
  /** Where the level is going, and how fast in metres per second */
  goal: number;
  rate: number;
  /** The sea: mechs walk on the bottom however deep it is. Rooms below it stay dry. */
  dive?: boolean;
  /** It fills rooms under the ground, which otherwise stay dry below a sea. */
  flood?: boolean;
}

/** Deepest water through which a mech finds its way by itself */
export const WADE = 6;

export interface RayHit {
  distance: number;
  building: Building | null;
  /** Trunk that stopped it; only for `shot` */
  tree?: Tree | null;
}

/** Steepest climbable slope, height over distance. */
export const MAX_SLOPE = 0.95;
/** Path distances from here on belong to places without an ordinary way to the goal. */
const DETOUR = 30_000;
/** Squares into which the buildings are sorted, and how far outside of its walls a building still counts for a square. */
const SQUARE = 48;
const MARGIN = 10;
const NONE: readonly Building[] = [];
/** Room for what is put up during a battle */
const SPARE = 2000;
const SIDES = Array.from({ length: 8 }, (_, i) => [Math.cos(i * 0.785), Math.sin(i * 0.785)] as const);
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
  /** Farther than this nobody sees anything, because of a storm. */
  haze = Infinity;
  readonly pools: Pool[];
  /** What moves as a whole: a harvester, a ship */
  readonly rigs: Rig[];
  /** Trees that hide, fall and burn; null where they are only scenery */
  readonly woods: Woods | null;
  private readonly squares = new Map<number, Building[]>();
  private readonly homes = new Map<number, number[]>();
  /** For each building the last ray that looked at it */
  private readonly seen: Uint32Array;
  private rays = 0;
  private readonly navSize: number;
  /** Side of a square of the path finding: smaller in the narrow streets of a city */
  readonly nav: number;
  private open: Uint8Array | null = null;
  private fields = new Map<string, { at: number; cell: number; dist: Uint16Array; queue: Int32Array | null }>();

  /** `keepClear` are places where no living trees grow: the start and the flats of a mission. */
  constructor(readonly terrain: Terrain, specs: readonly BuildingSpec[] = [], woods: WoodsSpec | null = null, keepClear: readonly Vec2[] = [], pools: readonly Pool[] = []) {
    this.pools = pools.map((p) => ({ ...p }));
    this.gravity = terrain.biome === 'moon' ? 5.5 : terrain.biome === 'verdigris' ? 7.5 : 14;
    this.edge = terrain.size / 2 - 84;
    this.nav = terrain.biome === 'city' || terrain.works ? 8 : 12;
    this.navSize = terrain.size / this.nav;
    this.buildings = specs.map((s, id) => {
      const b = BUILDINGS[s.kind];
      const turned = s.turned ?? false;
      const { wide = 1, tall = 1, deep = wide, yaw = 0 } = s;
      const [cos, sin] = [Math.cos(yaw), Math.sin(yaw)];
      const w = turned ? b.d * deep : b.w * wide;
      const d = turned ? b.w * wide : b.d * deep;
      const hp = s.hp ?? Math.round(b.hp * Math.sqrt(wide * deep) * tall);
      const corners = [-1, 1].flatMap((i) => [-1, 1].map((j) => terrain.height(s.x + (i * w * cos + j * d * sin) / 2, s.z + (j * d * cos - i * w * sin) / 2)));
      const h = b.h * tall;
      return {
        id, kind: s.kind, name: b.name, turned, yaw, cos, sin, hangs: s.kind === 'deck' || s.kind === 'wheel' || s.kind === 'span' || s.kind === 'roof', x: s.x, y: s.top === undefined ? Math.min(...corners) : s.top - h, z: s.z, w, d, h, wide, tall, deep,
        hp, maxHp: hp, team: s.team ?? null, tag: s.tag ?? '', dead: false, open: s.open ?? false, falls: s.falls ?? null, lying: null, bridge: s.bridge ?? false, idle: false, ...(s.rig && { rig: s.rig.of.id }),
      };
    });
    this.rigs = assemble(this.buildings, specs);
    this.seen = new Uint32Array(this.buildings.length + SPARE);
    for (const b of this.buildings) this.sort(b);
    this.woods = woods && new Woods(terrain, woods, keepClear, (x, z, y) => this.obstacle(x, z, y, 3) !== null || this.depth(x, z) > 0.5, this.edge);
  }

  /** Note in which squares a building stands; again after it has moved. */
  sort(b: Building): void {
    for (const key of this.homes.get(b.id) ?? []) this.squares.set(key, this.squares.get(key)!.filter((o) => o !== b));
    const [w, d] = [b.w * Math.abs(b.cos) + b.d * Math.abs(b.sin), b.w * Math.abs(b.sin) + b.d * Math.abs(b.cos)];
    const [x0, x1] = [b.x - w / 2 - MARGIN, b.x + w / 2 + MARGIN].map((v) => Math.floor(v / SQUARE)) as [number, number];
    const [z0, z1] = [b.z - d / 2 - MARGIN, b.z + d / 2 + MARGIN].map((v) => Math.floor(v / SQUARE)) as [number, number];
    const keys: number[] = [];
    for (let i = x0; i <= x1; i++) for (let j = z0; j <= z1; j++) keys.push(i * 4096 + j);
    for (const key of keys) this.squares.set(key, [...(this.squares.get(key) ?? []), b]);
    this.homes.set(b.id, keys);
  }

  /** Put up something during a battle. */
  add(kind: BuildingKind, x: number, z: number, y: number, tag = ''): Building {
    const { w, d, h, hp } = BUILDINGS[kind];
    const b: Building = {
      kind, name: BUILDINGS[kind].name, x, z, team: null, id: this.buildings.length, w, d, h, y, hp, maxHp: hp, dead: false, open: false, falls: null, lying: null, bridge: kind === 'floe' || kind === 'lift',
      yaw: 0, cos: 1, sin: 0, turned: false, hangs: false, wide: 1, tall: 1, deep: 1, tag, idle: false,
    };
    (this.buildings as Building[]).push(b);
    this.sort(b);
    return b;
  }

  /** Height one walks on without looking at who walks: the land, or a bridge above it. */
  footing(x: number, z: number): number {
    let h = this.terrain.height(x, z);
    for (const b of this.around(x, z)) if (b.bridge && !b.dead && b.y + b.h > h && covers(b, x, z, 0)) h = b.y + b.h;
    return h;
  }

  /** Whether a floe floats there. */
  floe(x: number, z: number): boolean {
    return this.around(x, z).some((b) => b.kind === 'floe' && !b.dead && covers(b, x, z, 0));
  }

  /** How deep the water or the molten rock is at a place, and what it is. */
  depth(x: number, z: number): number {
    const p = this.pool(x, z);
    return p ? Math.max(0, p.level - this.terrain.height(x, z)) : 0;
  }

  pool(x: number, z: number): Pool | null {
    for (const p of this.pools) if (x >= p.west && x <= p.east && z >= p.north && z <= p.south && !(p.dive && !p.flood && this.terrain.room(x, z)) && !(p.flood && !this.terrain.room(x, z))) return p;
    return null;
  }

  /** Whether something else than land keeps a block from standing at a place. */
  jammed(b: Building, x: number, z: number): boolean {
    const r = Math.min(b.w, b.d) / 2;
    return this.around(x, z).some((o) => o !== b && !o.dead && !o.open && !o.bridge && o.h > 1 && o.y + o.h > b.y + 1 && o.y < b.y + b.h && covers(o, x, z, r));
  }

  /** Buildings that stand not farther than ten metres from a place. */
  private around(x: number, z: number): readonly Building[] {
    return this.squares.get(Math.floor(x / SQUARE) * 4096 + Math.floor(z / SQUARE)) ?? NONE;
  }

  inside(x: number, z: number): boolean {
    return Math.abs(x) < this.edge && Math.abs(z) < this.edge;
  }

  /** Building whose footprint, grown by `pad`, covers the point and whose roof is above `y`. */
  obstacle(x: number, z: number, y: number, pad: number): Building | null {
    for (const b of this.around(x, z)) {
      if (b.dead || b.open || b.y + b.h <= y + 1 || (b.hangs && y + HEADROOM < b.y) || !covers(b, x, z, pad)) continue;
      return b;
    }
    return null;
  }

  /** Height of the surface under a mech at height `y`: the terrain, or a roof it stands on. */
  ground(x: number, z: number, y: number): number {
    const inside = this.terrain.indoors(x, z, y);
    let h = inside || !this.terrain.works ? this.terrain.height(x, z) : this.terrain.surface(x, z);
    for (const b of this.around(x, z)) {
      const top = b.y + b.h;
      if (b.dead || b.open || top > y + 1 || top <= h) continue;
      if (covers(b, x, z, 0)) h = top;
    }
    return h;
  }

  /** Whether a body would touch the walls or the ceiling of a room under the ground, or stand on land that is closed. */
  cramped(x: number, z: number, y: number, radius: number, height: number): boolean {
    const { terrain } = this;
    if (!terrain.works) return false;
    if (terrain.works.closed?.(x, z)) return true;
    const ceiling = terrain.ceiling(x, z, y);
    if (y + height > ceiling) return true;
    return SIDES.some(([i, j]) => terrain.solid(x + i * radius, z + j * radius) && y < terrain.surface(x + i * radius, z + j * radius));
  }

  /** First thing a ray meets: ground or a building. `d` must be a unit vector. */
  ray(o: Vec3, d: Vec3, max: number): RayHit | null {
    let best = this.rayTerrain(o, d, max);
    let building: Building | null = null;
    const ray = ++this.rays;
    // Go through the squares under the ray one after another.
    let i = Math.floor(o.x / SQUARE);
    let j = Math.floor(o.z / SQUARE);
    const next = (start: number, dir: number, cell: number) => (dir > 0 ? ((cell + 1) * SQUARE - start) / dir : dir < 0 ? (cell * SQUARE - start) / dir : Infinity);
    for (let t = 0; t <= (best ?? max);) {
      for (const b of this.squares.get(i * 4096 + j) ?? NONE) {
        if (b.dead || b.open || this.seen[b.id] === ray) continue;
        this.seen[b.id] = ray;
        const hit = rayBox(o, d, b, best ?? max);
        if (hit === null) continue;
        best = hit;
        building = b;
      }
      const [tx, tz] = [next(o.x, d.x, i), next(o.z, d.z, j)];
      t = Math.min(tx, tz);
      if (tx <= tz) i += Math.sign(d.x);
      else j += Math.sign(d.z);
      if (t === Infinity) break;
    }
    return best === null ? null : { distance: best, building };
  }

  /** First thing a shot meets: like `ray`, but trunks stop it as well. */
  shot(o: Vec3, d: Vec3, max: number): RayHit | null {
    const hit = this.ray(o, d, max);
    const trunk = this.woods?.trunk(o, d, hit?.distance ?? max);
    return trunk ? { distance: trunk.distance, building: null, tree: trunk.tree } : hit;
  }

  /** Whether one place can be seen from another. */
  clear(from: Vec3, to: Vec3): boolean {
    if (this.clouds.length && this.smoked(from, to)) return false;
    const x = to.x - from.x;
    const y = to.y - from.y;
    const z = to.z - from.z;
    const l = Math.hypot(x, y, z);
    if (l > this.haze) return false;
    return l < 1 || (this.ray(from, { x: x / l, y: y / l, z: z / l }, l) === null && !this.woods?.hides(from, to));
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
    const above = terrain.works
      ? (t: number) => terrain.clearance(o.x + d.x * t, o.y + d.y * t, o.z + d.z * t)
      : (t: number) => o.y + d.y * t - terrain.height(o.x + d.x * t, o.z + d.z * t);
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
    this.pits = null;
  }

  private cellOf(v: number): number {
    return clamp(Math.floor((v / this.terrain.size + 0.5) * this.navSize), 0, this.navSize - 1);
  }

  private centre(i: number): number {
    return ((i + 0.5) / this.navSize - 0.5) * this.terrain.size;
  }

  /** One bit for each side to which a mech can walk from a cell; falling down a wall counts, climbing it does not. */
  private links: Uint8Array | null = null;
  /** Cells from which there is no way back to the rest of the battlefield. */
  private pits: Uint8Array | null = null;

  private findPits(): void {
    const n = this.navSize;
    const links = (this.links = new Uint8Array(n * n));
    const STEPS = 4;
    const climb = (MAX_SLOPE * 0.97 * this.nav) / STEPS;
    const walk = (x: number, z: number, dx: number, dz: number) => {
      // Both ways at once
      let h = this.footing(x, z);
      let ways = 3;
      for (let s = 1; s <= STEPS && ways; s++) {
        const y = this.footing(x + (dx * s) / STEPS, z + (dz * s) / STEPS);
        if (y - h > climb) ways &= ~1;
        if (h - y > climb) ways &= ~2;
        h = y;
      }
      return ways;
    };
    for (let k = 0; k < n * n; k++) {
      const [i, j] = [k % n, Math.floor(k / n)];
      const [x, z] = [this.centre(i), this.centre(j)];
      if (i < n - 1) {
        const w = walk(x, z, this.nav, 0);
        if (w & 1) links[k]! |= 1;
        if (w & 2) links[k + 1]! |= 2;
      }
      if (j < n - 1) {
        const w = walk(x, z, 0, this.nav);
        if (w & 1) links[k]! |= 4;
        if (w & 2) links[k + n]! |= 8;
      }
    }
    // The largest region in which one can walk everywhere, then all places from which it can be reached
    const open = (this.open ??= this.buildNav());
    const region = new Uint8Array(n * n);
    let main: number[] = [];
    for (let k = 0; k < n * n; k++) {
      if (open[k] !== 1 || region[k]) continue;
      const list = [k];
      region[k] = 1;
      for (let head = 0; head < list.length; head++) {
        const c = list[head]!;
        for (const to of [c - 1, c + 1, c - n, c + n]) {
          if (to < 0 || to >= n * n || region[to] || open[to] !== 1 || Math.abs((to % n) - (c % n)) > 1) continue;
          region[to] = 1;
          list.push(to);
        }
      }
      if (list.length > main.length) main = list;
    }
    const pits = new Uint8Array(n * n).fill(1);
    for (const k of main) pits[k] = 0;
    for (let head = 0; head < main.length; head++) this.arrivals(main[head]!, (to) => {
      if (!pits[to]) return;
      pits[to] = 0;
      main.push(to);
    });
    this.pits = pits;
  }

  /** Cells next to `k` from which one can walk or fall into it. */
  private arrivals(k: number, visit: (from: number) => void): void {
    const n = this.navSize;
    const links = this.links!;
    const i = k % n;
    if (i > 0 && links[k - 1]! & 1) visit(k - 1);
    if (i < n - 1 && links[k + 1]! & 2) visit(k + 1);
    if (k >= n && links[k - n]! & 4) visit(k - n);
    if (k < n * (n - 1) && links[k + n]! & 8) visit(k + n);
  }

  /** Steepest slope that can be climbed here. Whoever fell into a hole may haul itself up its walls. */
  climb(x: number, z: number): number {
    if (!this.pits) this.findPits();
    return this.pits![this.cellOf(z) * this.navSize + this.cellOf(x)] ? 6 : MAX_SLOPE;
  }

  private buildNav(): Uint8Array {
    const n = this.navSize;
    const open = new Uint8Array(n * n);
    const { terrain } = this;
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const x = this.centre(i);
        const z = this.centre(j);
        if (!this.inside(x, z) || terrain.works?.closed?.(x, z)) continue;
        if (this.pools.length && this.drowned(x, z)) continue;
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
      if (b.dead || b.open || b.bridge || b.rig || b.h < 1) continue;
      if (b.hangs && b.y > terrain.height(b.x, b.z) + HEADROOM) continue;
      const pad = 5;
      const reach = Math.hypot(b.w, b.d) / 2 + pad;
      for (let j = this.cellOf(b.z - reach); j <= this.cellOf(b.z + reach); j++) {
        for (let i = this.cellOf(b.x - reach); i <= this.cellOf(b.x + reach); i++) {
          if (covers(b, this.centre(i), this.centre(j), pad)) open[j * n + i] = 2;
        }
      }
    }
    for (const b of this.buildings) {
      if (!b.bridge || b.dead || b.rig) continue;
      const reach = Math.hypot(b.w, b.d) / 2 + 2;
      for (let j = this.cellOf(b.z - reach); j <= this.cellOf(b.z + reach); j++) {
        for (let i = this.cellOf(b.x - reach); i <= this.cellOf(b.x + reach); i++) if (covers(b, this.centre(i), this.centre(j), 2)) open[j * n + i] = 1;
      }
    }
    return open;
  }

  /** Too deep to walk through, or molten rock */
  drowned(x: number, z: number): boolean {
    const p = this.pool(x, z);
    return p !== null && !p.dive && p.level - this.terrain.height(x, z) > (p.kind === 'lava' ? 0.3 : WADE);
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
    if (open[cell] !== 1) {
      const gi = cell % n;
      const gj = Math.floor(cell / n);
      for (let j = Math.max(0, gj - 3); j <= Math.min(n - 1, gj + 3); j++) {
        for (let i = Math.max(0, gi - 3); i <= Math.min(n - 1, gi + 3); i++) {
          const k = j * n + i;
          if (open[k] === 1 && dist[k] === UNREACHED) {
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
        if (open[to] === 1 && dist[to] === UNREACHED) {
          dist[to] = next;
          queue[tail++] = to;
        }
      };
      if (i > 0) visit(k - 1);
      if (i < n - 1) visit(k + 1);
      if (k >= n) visit(k - n);
      if (k < n * (n - 1)) visit(k + n);
    }
    this.fields.set(key, { at: now, cell, dist, queue: queue.subarray(0, tail) });
    return dist;
  }

  /** Add the places from which one has to drop down a wall first, or climb out of a hole. */
  private widen(key: string): void {
    const f = this.fields.get(key)!;
    if (!f.queue) return;
    const n = this.navSize;
    const { dist } = f;
    const queue = new Int32Array(n * n);
    queue.set(f.queue);
    let tail = f.queue.length;
    f.queue = null;
    const open = (this.open ??= this.buildNav());
    if (!this.pits) this.findPits();
    const pits = this.pits!;
    const reached = tail;
    for (let head = 0; head < tail; head++) {
      const k = queue[head]!;
      const next = head < reached ? DETOUR : Math.min(UNREACHED - 1, dist[k]! + 1);
      const visit = (from: number) => {
        if (open[from] === 2 || dist[from] !== UNREACHED) return;
        dist[from] = next;
        queue[tail++] = from;
      };
      this.arrivals(k, visit);
      const i = k % n;
      if (i > 0 && pits[k - 1]) visit(k - 1);
      if (i < n - 1 && pits[k + 1]) visit(k + 1);
      if (k >= n && pits[k - n]) visit(k - n);
      if (k < n * (n - 1) && pits[k + n]) visit(k + n);
    }
  }

  /** The goal of this key has changed for good; without this the old way stays in use for a moment. */
  forgetPath(key: string): void {
    const f = this.fields.get(key);
    if (f) f.at = -Infinity;
  }

  /** Length of the walk in metres, or null when the goal cannot be reached. */
  pathLength(key: string, from: Vec2, goal: Vec2, now: number): number | null {
    const d = this.field(key, goal, now)[this.cellOf(from.z) * this.navSize + this.cellOf(from.x)]!;
    return d >= DETOUR ? null : d * this.nav;
  }

  /** Heading of the next stretch of the way to the goal, or null when there is no way. */
  pathHeading(key: string, from: Vec2, goal: Vec2, now: number): number | null {
    const n = this.navSize;
    const dist = this.field(key, goal, now);
    let i = this.cellOf(from.x);
    let j = this.cellOf(from.z);
    if (dist[j * n + i] === UNREACHED) this.widen(key);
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
    let h = this.footing(from.x, from.z);
    for (let d = 4; d <= length; d += 4) {
      const x = from.x - Math.sin(heading) * d;
      const z = from.z - Math.cos(heading) * d;
      if (!this.inside(x, z)) return false;
      const next = this.footing(x, z);
      if (this.pools.length && next <= this.terrain.height(x, z) && this.drowned(x, z)) return false;
      if (Math.abs(next - h) / 4 > MAX_SLOPE * 0.8 || this.obstacle(x, z, h, radius + 0.5)) return false;
      h = next;
    }
    return true;
  }
}

/** Height that a mech needs below a bridge */
const HEADROOM = 13;

/** Whether a place lies in the footprint of a building, grown by `pad`. */
export function covers(b: Building, x: number, z: number, pad: number): boolean {
  const [dx, dz] = [x - b.x, z - b.z];
  return Math.abs(dx * b.cos - dz * b.sin) <= b.w / 2 + pad && Math.abs(dx * b.sin + dz * b.cos) <= b.d / 2 + pad;
}

/** How deep a place lies in a building: 0.5 at a wall, 0 in the middle; and the direction of the wall that is nearest. */
export function depth(b: Building, x: number, z: number): { depth: number; along: Vec2 } {
  const [dx, dz] = [x - b.x, z - b.z];
  const [u, v] = [Math.abs(dx * b.cos - dz * b.sin), Math.abs(dx * b.sin + dz * b.cos)];
  // The wall that sticks out least is the one that was walked into.
  return { depth: Math.max(u / b.w, v / b.d), along: u - b.w / 2 > v - b.d / 2 ? { x: b.sin, z: b.cos } : { x: b.cos, z: -b.sin } };
}

function rayBox(o: Vec3, d: Vec3, b: Building, max: number): number | null {
  const [ox, oz] = [(o.x - b.x) * b.cos - (o.z - b.z) * b.sin, (o.x - b.x) * b.sin + (o.z - b.z) * b.cos];
  const [vx, vz] = [d.x * b.cos - d.z * b.sin, d.x * b.sin + d.z * b.cos];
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
  return slab(ox, vx, -b.w / 2, b.w / 2)
    && slab(oz, vz, -b.d / 2, b.d / 2)
    && slab(o.y, d.y, b.y, b.y + b.h) ? near : null;
}
