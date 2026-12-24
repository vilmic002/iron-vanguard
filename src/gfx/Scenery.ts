import {
  AdditiveBlending, BufferAttribute, BufferGeometry, Color, ConeGeometry, Group, IcosahedronGeometry, InstancedMesh, Matrix4, MeshBasicMaterial,
  MeshStandardMaterial, Object3D, Points, ShaderMaterial, Vector3, type Material,
} from 'three';
import type { Arena } from '../sim/arena';
import { createRandom, distance2d, type Vec2 } from '../sim/vec';
import { PAVEMENT, QUAY, cityPlan, toKerb } from '../sim/streets';
import type { BiomeLook } from './biomes';
import type { Tree as LivingTree, TreeKind } from '../sim/woods';
import { broadleaf, cactus, charred, plantMaterial, shrub, snag, spruce } from './plants';
import { Detail, type DetailOptions, type Item, type Watcher } from './Detail';
import { ShapeBuilder, coarsely } from './shapes';
import type { Surface } from './textures';

/** Rock with an uneven surface; the seed picks the shape. */
function rock(seed: number, detail = 2): BufferGeometry {
  const g = new IcosahedronGeometry(1, detail);
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
    const n = 0.78 + 0.2 * Math.sin(x * 3.1 + seed) * Math.cos(z * 2.7 + seed * 2) + 0.16 * Math.sin(y * 5.3 + x * 4 + seed * 3);
    p.setXYZ(i, x * n, y * n * 0.78, z * n);
  }
  g.computeVertexNormals();
  return g;
}

/** Ribbons of weed that rise from the bottom of the sea */
function kelp(seed: number, simple = false): BufferGeometry {
  const make = () => {
    const random = createRandom(seed * 31 + 5);
    const b = new ShapeBuilder(3);
    for (let i = 0; i < (simple ? 2 : 5); i++) {
      const [x, z, h] = [(random() - 0.5) * 3, (random() - 0.5) * 3, 9 + random() * 11];
      for (let k = 0; k < 4; k++) b.box(0.9 - k * 0.16, h / 4 + 0.3, 0.1, [x + Math.sin(k * 1.3 + i) * 0.8, (h / 4) * (k + 0.5), z + Math.cos(k * 1.1 + i) * 0.7], { color: k % 2 ? 0x4a6a34 : 0x5c7a3a, rot: [0.1, i * 1.3 + k * 0.5, 0.12 * Math.sin(k * 2 + i)], bevel: 0 });
    }
    return b.build();
  };
  return simple ? coarsely(make) : make();
}

function coral(seed: number): BufferGeometry {
  const random = createRandom(seed * 17 + 3);
  const b = new ShapeBuilder(2);
  const color = [0xc8604a, 0xd8a050, 0x8a6ac0][seed % 3]!;
  for (let i = 0; i < 9; i++) {
    const a = random() * 6.28;
    const tilt = 0.2 + random() * 0.6;
    const h = 1 + random() * 1.8;
    b.cylinder(0.2, h, [Math.sin(a) * tilt * h * 0.6, h * 0.45, Math.cos(a) * tilt * h * 0.6], { color, sides: 5, cone: 0.6, rot: [Math.cos(a) * tilt, 0, -Math.sin(a) * tilt] });
  }
  return b.build();
}

/** Something that a mech can walk down. */
interface Tree {
  item: Item;
  /** Null once only a black trunk is left */
  batch: Detail | null;
  x: number;
  z: number;
  /** Place, turn and size of the standing tree */
  stand: Matrix4;
  axis: Vector3;
  angle: number;
  speed: number;
}
/** Models of one kind of thing: some that look different up close, and one for all of them from afar */
interface Kind {
  fine: readonly BufferGeometry[];
  /** Null for small things that are not drawn from afar */
  coarse: BufferGeometry | null;
  material: Material;
  reach: number;
  shade?: number;
  breaks?: boolean;
}
const CELL = 16;
/** Side of the square with shadows is 190 m; what is farther than this from its middle hardly ever throws one into it. */
const SHADE = 105;
/** Up to here trees have all their branches. */
const REACH = 150;
/** Living woods are thicker, so there it is less, and shadows end sooner too. */
const LIVING = { reach: 110, shade: 80 } as const;
const cellOf = (x: number, z: number) => Math.floor(x / CELL) * 1000 + Math.floor(z / CELL);
const turned = new Matrix4();
const moved = new Matrix4();
const gone = new Matrix4();

/** Small things without collision: rocks, trees, street lamps, and falling snow or drifting dust. */
export class Scenery {
  readonly group = new Group();
  private readonly trees = new Map<number, Tree[]>();
  private falling: Tree[] = [];
  /** Trees of living woods by their number, and the black trunks of those that have burnt */
  private readonly living: Tree[] = [];
  private burnt: InstancedMesh | null = null;
  private readonly weather: Points<BufferGeometry, ShaderMaterial> | null;

  private readonly batches: Detail[] = [];
  /** What stands around besides the first ones, to measure how many the device can draw */
  private extra: Detail[] = [];
  private readonly kinds: { kind: Kind; items: Item[] }[] = [];

  /** Colours of the street lamps */
  readonly lights: Color[] = [];

  /** Snow and dust do not fall under a roof. */
  set sheltered(on: boolean) {
    if (this.weather) this.weather.visible = !on;
  }

  constructor(private readonly arena: Arena, look: BiomeLook, surface: Surface, keepClear: readonly Vec2[]) {
    const { terrain } = arena;
    const random = createRandom(terrain.seed * 91 + 3);
    const o = new Object3D();
    const scatter = (kind: Kind, count: number, size: () => number, sink: number, clear: number, allowed: (x: number, z: number, slope: number) => boolean) => {
      const list: Matrix4[] = [];
      // `count` is for each of the models.
      const goal = Math.round(count * more * kind.fine.length);
      for (let tries = 0; list.length < goal && tries < goal * 14; tries++) {
        const x = (random() - 0.5) * arena.edge * 2;
        const z = (random() - 0.5) * arena.edge * 2;
        const h = terrain.height(x, z);
        const slope = Math.hypot(terrain.height(x + 3, z) - h, terrain.height(x, z + 3) - h) / 3;
        if (terrain.works?.closed?.(x, z) || terrain.room(x, z) || !allowed(x, z, slope) || keepClear.some((p) => distance2d(p, { x, z }) < clear) || terrain.track(x, z) > 0.15 || arena.obstacle(x, z, h, 3)) continue;
        const s = size();
        o.position.set(x, h - s * sink, z);
        o.rotation.set(0, random() * 6.28, 0);
        o.scale.set(s, s * (0.8 + random() * 0.4), s);
        o.updateMatrix();
        list.push(o.matrix.clone());
      }
      this.place(kind, list);
    };

    const city = terrain.biome === 'city';
    // Bigger battlefields get more of everything.
    const more = (terrain.size / 1728) ** 2;
    const stone = new MeshStandardMaterial({ map: surface.map, normalMap: surface.normal, roughness: 1, color: 0xd8d8d8 });
    const outside = (x: number, z: number) => !city || (x < QUAY - 4 && toKerb(x, z) > 22);
    scatter({ fine: [1, 8, 15].map((i) => rock(i)), coarse: rock(1, 0), material: stone, reach: 110 }, 170, () => 0.5 + random() ** 4 * 3.4, 0.2, 14, (x, z, slope) => slope < 0.7 && outside(x, z));
    const plants = plantMaterial(terrain.biome === 'arctic');
    const spruces: Kind = { fine: [0, 1, 2].map((i) => spruce(i * 5 + 2, i / 2)), coarse: spruce(7, 0.5, true), material: plants, reach: REACH, breaks: true };
    const bare = (seed: number, height: number, color: number): Kind => ({ fine: [snag(seed, height, color)], coarse: snag(seed, height, color, true), material: plants, reach: REACH, breaks: true });
    const leafy = (...seeds: number[]): Kind => ({ fine: seeds.map((i) => broadleaf(i)), coarse: broadleaf(seeds[0]!, true), material: plants, reach: REACH, breaks: true });
    // Shrubs are too small to be seen from farther away.
    const shrubs = (...seeds: number[]): Kind => ({ fine: seeds.map((i) => shrub(i)), coarse: null, material: plants, reach: 330 });
    if (arena.woods) {
      const living = (kind: Kind): Kind => ({ ...kind, ...LIVING });
      this.grow(arena.woods.trees, { spruce: living(spruces), leafy: living(leafy(3, 4)), bare: living(bare(4, 9, 0x6a5c50)) }, plants);
      if (terrain.biome === 'forest') scatter(shrubs(5), 700, () => 0.7 + random() ** 2 * 1.4, 0.05, 6, (_x, _z, slope) => slope < 0.6);
    } else if (terrain.biome === 'arctic') {
      const wood = (x: number, z: number, slope: number) => slope < 0.6 && random() < terrain.wood(x, z);
      scatter(spruces, 520, () => 0.85 + random() ** 1.5 * 1.25, 0.02, 34, wood);
      scatter(bare(4, 9, 0x8a8078), 110, () => 0.6 + random() * 0.7, 0.02, 30, (_x, _z, slope) => slope < 0.5);
    }
    if (terrain.biome === 'forest' && !arena.woods) {
      // Tall trunks close together, with undergrowth at the edges of the clearings
      const wood = (x: number, z: number, slope: number) => slope < 0.75 && random() < terrain.wood(x, z);
      scatter(spruces, 760, () => 1.1 + random() ** 1.4 * 1.15, 0.02, 26, wood);
      scatter(leafy(3, 4), 210, () => 0.9 + random() * 0.9, 0.02, 26, (x, z, slope) => slope < 0.5 && terrain.wood(x, z) < 0.8);
      scatter(shrubs(5), 700, () => 0.7 + random() ** 2 * 1.4, 0.05, 6, (_x, _z, slope) => slope < 0.6);
      scatter(bare(4, 9, 0x6a5c50), 60, () => 0.7 + random() * 0.7, 0.02, 26, (_x, _z, slope) => slope < 0.5);
    }
    if (terrain.biome === 'highland') {
      const wood = (x: number, z: number, slope: number) => slope < 0.75 && random() < terrain.wood(x, z) * 0.8;
      scatter(spruces, 300, () => 0.9 + random() ** 1.4, 0.02, 26, wood);
      scatter(shrubs(5, 3), 700, () => 0.8 + random() ** 2 * 1.5, 0.05, 6, (_x, _z, slope) => slope < 0.6);
    }
    if (terrain.biome === 'plain') {
      // Bare trees in rows between the fields (their strips are 168 m wide, see Ground.ts), a few alone, and weeds
      const lined = (x: number, z: number, slope: number) => slope < 0.3 && ((Math.abs((((z % 168) + 168) % 168) - 84) > 80 && Math.sin(x / 47 + Math.round(z / 168) * 2.1) > -0.1) || random() < 0.03);
      scatter(bare(4, 13, 0x4c443a), 190, () => 0.8 + random() * 0.7, 0.02, 24, lined);
      scatter(bare(9, 10, 0x5a5044), 150, () => 0.7 + random() * 0.6, 0.02, 24, lined);
      scatter(shrubs(5, 3), 460, () => 0.6 + random() ** 2, 0.05, 6, (_x, _z, slope) => slope < 0.4);
    }
    if (terrain.biome === 'volcanic') scatter(bare(4, 8, 0x2a2422), 210, () => 0.6 + random() * 0.8, 0.02, 24, (_x, _z, slope) => slope < 0.5);
    if (terrain.biome === 'abyss') {
      // Forests of weed, and corals
      const low = (x: number, z: number, slope: number) => slope < 0.6 && terrain.height(x, z) < 14;
      const weed: Kind = { fine: [0, 1, 2].map((i) => kelp(i)), coarse: kelp(4, true), material: new MeshStandardMaterial({ vertexColors: true, roughness: 0.8 }), reach: REACH, breaks: true };
      scatter(weed, 620, () => 0.8 + random() * 0.9, 0.02, 20, (x, z, slope) => low(x, z, slope) && random() < terrain.wood(x, z) + 0.08);
      scatter({ fine: [0, 1, 2].map((i) => coral(i)), coarse: null, material: weed.material, reach: 260 }, 420, () => 0.7 + random() ** 2 * 1.8, 0.05, 8, low);
    }
    if (terrain.biome === 'desert' || terrain.biome === 'mesa') {
      scatter(shrubs(3, 4), 520, () => 0.8 + random() ** 2 * 1.7, 0.05, 6, (_x, _z, slope) => slope < 0.4);
      const flat = (x: number, z: number, slope: number) => slope < 0.3 && Math.sin(x / 70 + 1) * Math.cos(z / 60) > 0;
      scatter({ fine: [cactus(1), cactus(4)], coarse: cactus(1, true), material: plants, reach: REACH, breaks: true }, 150, () => 0.75 + random() * 0.7, 0.02, 24, flat);
      scatter(bare(9, 7, 0xb09a80), 130, () => 0.6 + random() * 0.7, 0.02, 24, (_x, _z, slope) => slope < 0.4);
    }
    if (city) {
      this.lamps(arena);
      this.streets(arena, leafy(7), random);
      scatter(leafy(1, 2), 420, () => 0.7 + random() * 0.8, 0.02, 24, (x, z, slope) => slope < 0.5 && outside(x, z));
    }

    this.weather = look.weather === 'none' || look.weather === 'rain' ? null : this.particles(look);
  }

  /** The trees of living woods stand where the simulation says. */
  private grow(trees: readonly LivingTree[], kinds: Record<TreeKind, Kind>, material: Material): void {
    const o = new Object3D();
    for (const name of Object.keys(kinds) as TreeKind[]) {
      const list = trees.filter((t) => t.kind === name);
      if (!list.length) continue;
      const grown = this.place(kinds[name], list.map((t) => {
        o.position.set(t.x, t.y - t.size * 0.02, t.z);
        o.rotation.set(0, t.turn, 0);
        o.scale.set(t.size, t.tall, t.size);
        o.updateMatrix();
        return o.matrix.clone();
      }));
      list.forEach((t, i) => (this.living[t.id] = grown[i]!));
    }
    // Nobody but the simulation knocks these over.
    this.trees.clear();
    this.burnt = new InstancedMesh(charred(3), material, Math.max(1, trees.length));
    this.burnt.count = 0;
    this.burnt.frustumCulled = false;
    this.group.add(this.burnt);
  }

  /** A tree of the living woods falls. */
  fell({ id, fallen }: LivingTree): void {
    const tree = this.living[id]!;
    tree.axis.set(fallen!.z, 0, -fallen!.x);
    tree.speed = 0.5;
    this.falling.push(tree);
  }

  /** Its crown has burnt away; a black trunk takes its place, whether it stands or lies. */
  char({ id }: LivingTree): void {
    const tree = this.living[id]!;
    const mesh = this.burnt!;
    const { x, z } = tree;
    const matrix = tree.item.matrix.clone();
    tree.batch!.move(tree.item, gone.makeScale(0, 0, 0).setPosition(x, 0, z));
    tree.item = { matrix, x, z, variant: 0, mesh, index: mesh.count++ };
    tree.batch = null;
    this.set(tree, matrix);
  }

  private set(tree: Tree, matrix: Matrix4): void {
    if (tree.batch) return tree.batch.move(tree.item, matrix);
    tree.item.matrix.copy(matrix);
    this.burnt!.setMatrixAt(tree.item.index, matrix);
    this.burnt!.instanceMatrix.addUpdateRange(tree.item.index * 16, 16);
    this.burnt!.instanceMatrix.needsUpdate = true;
  }

  private place(kind: Kind, list: readonly Matrix4[], colors?: readonly number[]): Tree[] {
    const items = list.map((matrix, i): Item => ({
      matrix: matrix.clone(), x: matrix.elements[12]!, z: matrix.elements[14]!, variant: i % kind.fine.length, mesh: null, index: 0, ...(colors && { color: new Color(colors[i]!) }),
    }));
    const batch = this.draw(kind, items);
    this.batches.push(batch);
    this.kinds.push({ kind, items });
    if (!kind.breaks) return [];
    return items.map((item, i) => {
      const cell = cellOf(item.x, item.z);
      const tree: Tree = { item, batch, x: item.x, z: item.z, stand: list[i]!, axis: new Vector3(), angle: 0, speed: 0 };
      this.trees.set(cell, [...(this.trees.get(cell) ?? []), tree]);
      return tree;
    });
  }

  private draw(kind: Kind, items: readonly Item[]): Detail {
    // Room for trees that fall over
    const o: DetailOptions = { reach: kind.reach, shade: kind.shade ?? SHADE, margin: kind.breaks ? 12 : 0 };
    const batch = new Detail(kind.fine, kind.coarse, kind.material, items, o);
    this.group.add(...batch.meshes);
    return batch;
  }

  /** Put more trees next to those around a place, `times` as many altogether. Only for measuring; nobody can knock these over. */
  thicken(times: number, at: Vec2): void {
    for (const batch of this.extra) batch.dispose();
    this.extra = [];
    const random = createRandom(7);
    const { terrain } = this.arena;
    for (const { kind, items } of this.kinds) {
      if (times <= 1 || !kind.breaks) continue;
      const more = Array.from({ length: times - 1 }, () => items.filter((i) => distance2d(i, at) < 900)).flat().map((item): Item => {
        const [x, z] = [item.x + (random() - 0.5) * 36, item.z + (random() - 0.5) * 36];
        const { elements: e } = item.matrix;
        const matrix = item.matrix.clone().setPosition(x, e[13]! + terrain.height(x, z) - terrain.height(item.x, item.z), z);
        return { matrix, x, z, variant: item.variant, mesh: null, index: 0 };
      });
      this.extra.push(this.draw(kind, more));
    }
  }

  /** Whoever walks into a tree knocks it over. Returns the places where one has just been hit. */
  trample(walkers: readonly { x: number; z: number; radius: number }[], dt: number): Vec2[] {
    const hit: Vec2[] = [];
    for (const w of walkers) {
      for (let i = -1; i <= 1; i++) {
        for (let j = -1; j <= 1; j++) {
          const cell = cellOf(w.x + i * CELL, w.z + j * CELL);
          const list = this.trees.get(cell);
          if (!list) continue;
          const left = list.filter((tree) => {
            const [dx, dz] = [tree.x - w.x, tree.z - w.z];
            const d = Math.hypot(dx, dz);
            if (d > w.radius + 0.4) return true;
            // Falls away from the one who hit it
            tree.axis.set(dz, 0, -dx).normalize();
            if (d < 0.01) tree.axis.set(1, 0, 0);
            tree.speed = 0.7;
            this.falling.push(tree);
            hit.push(tree);
            return false;
          });
          if (left.length < list.length) this.trees.set(cell, left);
        }
      }
    }
    for (const tree of this.falling) {
      tree.speed += Math.sin(tree.angle + 0.15) * 3.2 * dt;
      tree.angle = Math.min(1.5, tree.angle + tree.speed * dt);
      const { elements: e } = tree.stand;
      // Turn around the foot of the tree
      turned.makeRotationAxis(tree.axis, tree.angle);
      moved.copy(tree.stand).setPosition(0, 0, 0).premultiply(turned).setPosition(e[12]!, e[13]!, e[14]!);
      this.set(tree, moved);
    }
    this.falling = this.falling.filter((tree) => tree.angle < 1.5);
    return hit;
  }

  /** Parked cars and trees along the pavements. */
  private streets(arena: Arena, leafy: Kind, random: () => number): void {
    const car = () => {
      const b = new ShapeBuilder(3).box(1.9, 0.75, 4.5, [0, 0.75, 0], { color: 0xffffff, bevel: 0.16, front: [0.94, 0.86] }).box(1.65, 0.68, 2.4, [0, 1.42, 0.25], { color: 0x20262c, top: [0.84, 0.66], bevel: 0.1 })
        .box(1.42, 0.08, 1.5, [0, 1.78, 0.25], { color: 0xffffff }).box(1.95, 0.24, 0.2, [0, 0.55, -2.2], { color: 0x303234 }).box(1.95, 0.24, 0.2, [0, 0.55, 2.2], { color: 0x303234 });
      for (const x of [-0.88, 0.88]) for (const z of [-1.4, 1.4]) b.axle(0.36, 0.26, [x, 0.36, z], { color: 0x101112, sides: 10 });
      for (const x of [-0.65, 0.65]) b.box(0.36, 0.16, 0.08, [x, 0.86, -2.24], { color: 0xe8e4d0 }).box(0.36, 0.16, 0.08, [x, 0.86, 2.24], { color: 0x90180c });
      return b.build();
    };
    const PAINTS = [0x7a2a22, 0x2a4058, 0x8a8c8e, 0x34383a, 0x8c7a4a, 0x3e5a46, 0xb4b0a6];
    const cars: Matrix4[] = [];
    const colors: number[] = [];
    const trees: Matrix4[] = [];
    const o = new Object3D();
    for (const { half, line } of cityPlan().streets) {
      for (let k = 2; k < line.length; k += 2) {
        const [a, b] = [line[k - 1]!, line[k]!];
        const l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
        const [tx, tz] = [(b.x - a.x) / l, (b.z - a.z) / l];
        const put = (off: number, turn: number, size: number, sink: number, kerb: number) => {
          const [x, z] = [b.x - tz * off, b.z + tx * off];
          const h = arena.terrain.height(x, z);
          if (toKerb(x, z) < kerb || arena.obstacle(x, z, h, 1)) return null;
          o.position.set(x, h - sink, z);
          o.rotation.set(0, Math.atan2(-tx, -tz) + turn, 0);
          o.scale.setScalar(size);
          o.updateMatrix();
          return o.matrix.clone();
        };
        const side = random() < 0.5 ? 1 : -1;
        const roll = random();
        if (roll < 0.26) {
          // Parked at the kerb; what stands farther in lies on another street
          const m = put((half - 1.6) * side, (random() < 0.5 ? Math.PI : 0) + (random() - 0.5) * 0.12, 1, 0, -2.4);
          if (!m) continue;
          cars.push(m);
          colors.push(PAINTS[Math.floor(random() * PAINTS.length)]!);
        } else if (roll < 0.42) {
          const m = put((half + 1.6) * side, random() * 6, 0.7 + random() * 0.3, 0.05, 0.8);
          if (m) trees.push(m);
        }
      }
    }
    this.place({ fine: [car()], coarse: coarsely(car), material: new MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.25 }), reach: 90 }, cars, colors);
    this.place(leafy, trees);
  }

  private lamps(arena: Arena): void {
    const post = new ShapeBuilder().cylinder(0.14, 9, [0, 4.5, 0], { color: 0x3c4044, sides: 6 }).box(0.18, 0.18, 2.6, [0, 9, -1.2], { color: 0x3c4044 }).build();
    const bulb = new ShapeBuilder().box(0.5, 0.16, 1.1, [0, 8.86, -2.3], { color: 0xffc888 }).build();
    const pool = new ConeGeometry(4.6, 8.8, 14, 1, true).translate(0, 4.4, -2.3);
    const spots: [number, number, number][] = [];
    for (const { half, line } of cityPlan().streets) {
      for (let k = 4, side = 1; k < line.length; k += 7, side = -side) {
        const [a, b] = [line[k - 1]!, line[k]!];
        const l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
        const [nx, nz] = [(-(b.z - a.z) / l) * side, ((b.x - a.x) / l) * side];
        const [x, z] = [b.x + nx * (half + 0.9), b.z + nz * (half + 0.9)];
        const kerb = toKerb(x, z);
        // The arm of the lamp points at the street.
        if (kerb > 0.4 && kerb < PAVEMENT && !arena.obstacle(x, z, arena.terrain.height(x, z), 0.4)) spots.push([x, z, Math.atan2(nx, nz)]);
      }
    }
    const meshes = [
      new InstancedMesh(post, new MeshStandardMaterial({ vertexColors: true, roughness: 0.7 }), spots.length),
      new InstancedMesh(bulb, new MeshBasicMaterial({ vertexColors: true, color: new Color(2.4, 2.4, 2.4) }), spots.length),
      new InstancedMesh(pool, new MeshBasicMaterial({ color: 0xffb060, transparent: true, opacity: 0.045, blending: AdditiveBlending, depthWrite: false, side: 2 }), spots.length),
    ];
    const o = new Object3D();
    spots.forEach(([x, z, r], i) => {
      o.position.set(x, arena.terrain.height(x, z), z);
      o.rotation.y = r;
      o.updateMatrix();
      for (const m of meshes) m.setMatrixAt(i, o.matrix);
    });
    for (const m of meshes) m.computeBoundingSphere();
    this.lights.push(...meshes.slice(1).map((m) => (m.material as MeshBasicMaterial).color));
    this.group.add(...meshes);
  }

  private particles(look: BiomeLook): Points<BufferGeometry, ShaderMaterial> {
    const snow = look.weather === 'snow';
    const count = snow ? 1500 : 500;
    const g = new BufferGeometry();
    const data = new Float32Array(count * 3);
    for (let i = 0; i < data.length; i++) data[i] = Math.random();
    g.setAttribute('position', new BufferAttribute(data, 3));
    const points = new Points(g, new ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { time: { value: 0 }, eye: { value: [0, 0, 0] }, color: { value: new Color(look.dust) }, scale: { value: 400 } },
      vertexShader: /* glsl */ `
        uniform float time, scale; uniform vec3 eye; varying float vAlpha;
        void main() {
          vec3 box = vec3(${snow ? '70.0, 40.0, 70.0' : '90.0, 26.0, 90.0'});
          vec3 drift = vec3(${snow ? '3.0, -5.5, 1.5' : '9.0, 0.3, 3.0'}) * time;
          drift.x += sin(time * 0.7 + position.y * 40.0) * 0.8;
          vec3 p = mod(position * box + drift - eye, box) - box * 0.5;
          vec4 v = viewMatrix * vec4(p + eye, 1.0);
          float d = -v.z;
          vAlpha = smoothstep(1.0, 5.0, d) * (1.0 - smoothstep(20.0, 38.0, length(p)));
          gl_PointSize = ${snow ? '0.13' : '0.09'} * scale / max(d, 1.0);
          gl_Position = projectionMatrix * v;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 color; varying float vAlpha;
        void main() {
          float r = length(gl_PointCoord - 0.5) * 2.0;
          gl_FragColor = vec4(color, vAlpha * smoothstep(1.0, 0.3, r) * ${snow ? '0.85' : '0.4'});
          #include <colorspace_fragment>
        }`,
    }));
    points.frustumCulled = false;
    points.renderOrder = 8;
    this.group.add(points);
    return points;
  }

  update(time: number, eye: { x: number; y: number; z: number }, pixels: number, watcher: Watcher): void {
    for (const batch of this.batches) batch.update(watcher);
    for (const batch of this.extra) batch.update(watcher);
    if (!this.weather) return;
    const u = this.weather.material.uniforms;
    u.time!.value = time;
    u.eye!.value = [eye.x, eye.y, eye.z];
    u.scale!.value = pixels;
  }
}
