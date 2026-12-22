import {
  Color, Group, IcosahedronGeometry, InstancedMesh, Matrix4, MeshBasicMaterial, MeshStandardMaterial, Quaternion, Vector3,
  type BufferGeometry, type Material,
} from 'three';
import { BUILDINGS, type Arena, type Building, type BuildingKind } from '../sim/arena';
import { createRandom } from '../sim/vec';
import { ShapeBuilder } from './shapes';
import { armorSurface, facadeSurface } from './textures';

type Finish = 'office' | 'flat' | 'metal' | 'glow';
type Parts = Partial<Record<Finish, BufferGeometry>>;

const CONCRETE = 0xa8a49a;
const DARK = 0x45474a;

/** Models stand on y = 0 and reach a little below ground, for slopes. */
const SHAPES: Record<BuildingKind, () => Parts> = {
  towerA() {
    const { w, d, h } = BUILDINGS.towerA;
    return {
      office: new ShapeBuilder(14).box(w, h * 0.72 + 4, d, [0, h * 0.36 - 2, 0], { color: 0x98a4b4, bevel: 1.4 })
        .box(w * 0.74, h * 0.3, d * 0.74, [0, h * 0.84, 0], { color: 0x8c98a8, bevel: 1.2 }).build(),
      metal: new ShapeBuilder(6).box(w + 1, 5.5, d + 1, [0, 1, 0], { color: DARK }).box(w + 0.6, 1.2, d + 0.6, [0, h * 0.72, 0], { color: DARK })
        .box(7, 2.5, 6, [2, h * 0.995, 1], { color: 0x606468 }).cylinder(0.25, 15, [-4, h + 6, -3], { color: 0x808488, sides: 6 }).build(),
      glow: new ShapeBuilder().box(0.8, 0.8, 0.8, [-4, h + 13.6, -3], { color: 0xff2010 }).box(8, 1.1, 0.3, [0, 6, d / 2 + 0.7], { color: 0x30b0ff }).build(),
    };
  },
  towerB() {
    const { w, d, h } = BUILDINGS.towerB;
    return {
      office: new ShapeBuilder(14).box(w * 0.98, h + 3, d * 0.62, [0, h / 2 - 1.5, d * 0.18], { color: 0xb0a898, bevel: 0.6 })
        .box(w * 0.7, h * 0.74 + 3, d * 0.4, [0, h * 0.37 - 1.5, -d * 0.29], { color: 0x9a9488, bevel: 0.6 }).build(),
      metal: new ShapeBuilder(6).box(w + 0.6, 4, d + 0.4, [0, 0.8, 0], { color: DARK }).box(5, 3, 5, [-3, h + 1, 5], { color: 0x606468 }).box(3, 2, 7, [5, h + 0.8, 6], { color: 0x707478 }).build(),
      glow: new ShapeBuilder().box(0.35, 12, 1.6, [w / 2 + 0.2, h * 0.6, 4], { color: 0xff4a80 }).build(),
    };
  },
  blockA() {
    const { w, d, h } = BUILDINGS.blockA;
    const metal = new ShapeBuilder(6).box(w + 0.5, 1.2, d + 0.5, [0, h, 0], { color: CONCRETE }).box(6, 2.6, 5, [-8, h + 1.6, 0], { color: 0x606468 }).cylinder(1.6, 3.6, [8, h + 2, 3], { color: 0x7a5a42 });
    for (let i = 0; i < 4; i++) metal.box(w * 0.86, 0.35, 1.5, [0, 7 + i * 5, d / 2 + 0.6], { color: 0x6c6a64 });
    return { flat: new ShapeBuilder(14).box(w, h + 3, d, [0, h / 2 - 1.5, 0], { color: 0xb8a48c, bevel: 0.4 }).build(), metal: metal.build() };
  },
  blockB() {
    const { w, d, h } = BUILDINGS.blockB;
    return {
      flat: new ShapeBuilder(14).box(w, h + 3, d, [0, h / 2 - 1.5, 0], { color: 0xa8b0a8, bevel: 0.5 }).build(),
      metal: new ShapeBuilder(6).box(w + 0.8, 1, d + 0.8, [0, h, 0], { color: CONCRETE }).box(9, 2.2, 4, [3, h + 1.5, -4], { color: 0x60686c }).box(3, 1.6, 3, [-7, h + 1.2, 6], { color: 0x707478 }).build(),
      glow: new ShapeBuilder().box(9, 1.6, 0.3, [0, 6.6, d / 2 + 0.25], { color: 0xffb040 }).build(),
    };
  },
  factory() {
    const { w, d, h } = BUILDINGS.factory;
    const metal = new ShapeBuilder(6).box(w, h * 0.76 + 3, d, [0, h * 0.38 - 1.5, 0], { color: 0x8a7c6c, bevel: 0.3 });
    for (let i = 0; i < 4; i++) metal.box(w / 4 - 0.2, 4, d, [(i - 1.5) * (w / 4), h * 0.76 + 1.6, 0], { color: 0x7a7470, top: [0.14, 1], bevel: 0.2 });
    metal.cylinder(1.4, 14, [w * 0.36, h * 0.9 + 4, d * 0.3], { color: 0x6a5a50, cone: 0.8 }).cylinder(1.2, 11, [w * 0.24, h * 0.9 + 3, d * 0.3], { color: 0x6a5a50, cone: 0.8 })
      .box(8, 7, 0.6, [-6, 3.2, d / 2 + 0.1], { color: 0x3c4246 });
    const glow = new ShapeBuilder();
    for (let i = 0; i < 5; i++) glow.box(4, 1.2, 0.2, [(i - 2) * 7, h * 0.58, d / 2 + 0.05], { color: 0xd89040 }).box(4, 1.2, 0.2, [(i - 2) * 7, h * 0.58, -d / 2 - 0.05], { color: 0xd89040 });
    return { metal: metal.build(), glow: glow.build() };
  },
  hangar() {
    const { w, d, h } = BUILDINGS.hangar;
    const metal = new ShapeBuilder(6).box(w, h * 0.6 + 3, d, [0, h * 0.3 - 1.5, 0], { color: 0x8c8f88, bevel: 0.3 })
      .box(w, h * 0.42, d, [0, h * 0.79, 0], { color: 0x7c8078, top: [0.52, 1], bevel: 0.3 }).box(w * 0.66, h * 0.62, 0.8, [0, h * 0.3, -d / 2], { color: 0x4c5256 });
    for (let i = 0; i < 6; i++) metal.box(0.7, h * 0.66, 0.9, [(i % 2 ? 1 : -1) * (w / 2 + 0.2), h * 0.3, (Math.floor(i / 2) - 1) * d * 0.36], { color: 0x5c6060 });
    return { metal: metal.build(), glow: new ShapeBuilder().box(w * 0.6, 0.4, 0.3, [0, h * 0.65, -d / 2 - 0.3], { color: 0xffd890 }).build() };
  },
  barracks() {
    const { w, d, h } = BUILDINGS.barracks;
    const glow = new ShapeBuilder();
    for (let i = 0; i < 6; i++) glow.box(1.6, 1.0, 0.15, [(i - 2.5) * 3.7, 3.4, d / 2], { color: 0xe8b060 }).box(1.6, 1.0, 0.15, [(i - 2.5) * 3.7, 3.4, -d / 2], { color: 0xe8b060 });
    return {
      metal: new ShapeBuilder(6).box(w, h * 0.7 + 3, d, [0, h * 0.35 - 1.5, 0], { color: 0x9a9280, bevel: 0.2 }).box(w + 0.8, h * 0.34, d + 0.8, [0, h * 0.84, 0], { color: 0x5c5a54, top: [0.96, 0.3], bevel: 0.15 }).build(),
      glow: glow.build(),
    };
  },
  fuel() {
    const { w, h } = BUILDINGS.fuel;
    const r = w / 2 - 0.3;
    const b = new ShapeBuilder(6).cylinder(r, h * 0.86 + 2, [0, h * 0.43 - 1, 0], { color: 0xc8c4b8, sides: 22 }).cylinder(r, h * 0.12, [0, h * 0.92, 0], { color: 0xb0aca0, sides: 22, cone: 0.3 })
      .cylinder(r + 0.12, 0.9, [0, h * 0.58, 0], { color: 0xb84a2a, sides: 22 }).cylinder(r + 0.25, 0.4, [0, h * 0.86, 0], { color: DARK, sides: 22 }).box(1.4, h * 0.95, 0.5, [0, h * 0.45, r + 0.2], { color: DARK })
      .cylinder(0.4, 7, [r + 0.5, 1.2, 0], { color: 0x9a6a40, rot: [Math.PI / 2, 0, 0] });
    return { metal: b.build() };
  },
  comms() {
    const { h } = BUILDINGS.comms;
    const b = new ShapeBuilder(6).box(8.4, 4.4, 8.4, [0, 1, 0], { color: CONCRETE, bevel: 0.3 });
    for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) b.cylinder(0.28, h * 0.92, [x * 1.7, h * 0.48, z * 1.7], { color: 0xb04030, sides: 6, rot: [-z * 0.045, 0, x * 0.045] });
    for (let i = 0; i < 6; i++) {
      const s = 3.6 - i * 0.42;
      const y = 5 + i * 5;
      b.box(s, 0.25, 0.25, [0, y, s / 2], { color: 0xd8d4c8 }).box(s, 0.25, 0.25, [0, y, -s / 2], { color: 0xd8d4c8 }).box(0.25, 0.25, s, [s / 2, y, 0], { color: 0xd8d4c8 }).box(0.25, 0.25, s, [-s / 2, y, 0], { color: 0xd8d4c8 });
    }
    b.cylinder(2.5, 0.8, [0, h * 0.7, 1.9], { color: 0xd0d0cc, sides: 18, rot: [1.25, 0, 0], cone: 0.55 }).cylinder(1.8, 0.7, [-1.7, h * 0.86, 0], { color: 0xd0d0cc, sides: 18, rot: [0, 0, 1.3], cone: 0.55 }).cylinder(0.14, 6, [0, h, 0], { color: 0x909498, sides: 6 });
    return { metal: b.build(), glow: new ShapeBuilder().box(0.7, 0.7, 0.7, [0, h + 3, 0], { color: 0xff2010 }).build() };
  },
  generator() {
    const { w, d, h } = BUILDINGS.generator;
    const b = new ShapeBuilder(6).box(w, h * 0.55 + 3, d, [0, h * 0.27 - 1.5, 0], { color: 0x707a80, bevel: 0.4 });
    for (const x of [-1, 0, 1]) b.cylinder(1.9, h * 0.6, [x * 5, h * 0.72, 0], { color: 0x9aa0a4, sides: 16 }).cylinder(2.05, 0.6, [x * 5, h * 0.86, 0], { color: 0xc08a30, sides: 16 });
    b.box(w * 0.9, 1.6, 1, [0, h * 0.34, d / 2 + 0.3], { color: DARK });
    const g = new ShapeBuilder();
    for (const x of [-1, 0, 1]) g.cylinder(1.5, 0.3, [x * 5, h * 1.03, 0], { color: 0x50c8ff, sides: 16 });
    return { metal: b.build(), glow: g.box(w * 0.7, 0.4, 0.2, [0, h * 0.34, d / 2 + 0.85], { color: 0x50c8ff }).build() };
  },
  reactor() {
    const { w, d, h } = BUILDINGS.reactor;
    const b = new ShapeBuilder(6).box(w, 8, d, [0, 1, 0], { color: 0x8a9096, bevel: 1.5 }).cylinder(9.5, h * 0.62, [0, h * 0.42, 0], { color: 0xc4c8cc, sides: 24, cone: 0.9 }).cylinder(8.5, h * 0.22, [0, h * 0.84, 0], { color: 0xa8b0b8, sides: 24, cone: 0.45 });
    for (let i = 0; i < 6; i++) b.box(1.4, h * 0.7, 3, [Math.sin(i * 1.047) * 9.6, h * 0.36, Math.cos(i * 1.047) * 9.6], { color: 0x60686e, rot: [0, i * 1.047, 0], top: [1, 0.3] });
    return { metal: b.build(), glow: new ShapeBuilder().cylinder(9.42, 0.9, [0, h * 0.48, 0], { color: 0x40d0ff, sides: 24 }).cylinder(3, 0.4, [0, h * 0.95, 0], { color: 0x90e8ff, sides: 20 }).build() };
  },
  crates() {
    return {
      metal: new ShapeBuilder(6).box(12, 2.9, 2.7, [0, 1.3, -1.4], { color: 0xa8482c, bevel: 0.1 }).box(12, 2.9, 2.7, [0.4, 1.3, 1.5], { color: 0x3c6a8a, bevel: 0.1 })
        .box(12, 2.9, 2.7, [-0.3, 4.2, -0.2], { color: 0x6a7a44, bevel: 0.1 }).build(),
    };
  },
};

const FALL_TIME = 2.2;

/** All buildings of a map, drawn in a few instanced batches. Destroyed ones sink into rubble. */
export class Buildings {
  readonly group = new Group();
  private readonly slots = new Map<number, { meshes: InstancedMesh[]; index: number }>();
  private readonly falling: { b: Building; age: number }[] = [];
  private readonly rubble: InstancedMesh;
  private rubbleCount = 0;

  constructor(arena: Arena, night: boolean) {
    const office = facadeSurface('office');
    const flat = facadeSurface('flat');
    const metal = armorSurface('plain');
    const lit = night ? 1.5 : 0.12;
    const facade = (s: typeof office) => new MeshStandardMaterial({
      map: s.map, normalMap: s.normal, emissiveMap: s.glow, emissive: new Color(lit, lit, lit), vertexColors: true, roughness: 0.75, metalness: 0.05,
    });
    const materials: Record<Finish, Material> = {
      office: facade(office), flat: facade(flat),
      metal: new MeshStandardMaterial({ map: metal.map, normalMap: metal.normal, vertexColors: true, roughness: 0.78, metalness: 0.15 }),
      glow: new MeshBasicMaterial({ vertexColors: true, color: night ? new Color(1.6, 1.6, 1.6) : new Color(0.8, 0.8, 0.8) }),
    };
    const byKind = new Map<BuildingKind, Building[]>();
    for (const b of arena.buildings) byKind.set(b.kind, [...(byKind.get(b.kind) ?? []), b]);
    for (const [kind, list] of byKind) {
      const meshes = Object.entries(SHAPES[kind]()).map(([finish, g]) => {
        const mesh = new InstancedMesh(g, materials[finish as Finish], list.length);
        mesh.castShadow = mesh.receiveShadow = finish !== 'glow';
        this.group.add(mesh);
        return mesh;
      });
      list.forEach((b, index) => {
        this.slots.set(b.id, { meshes, index });
        this.place(b, 1);
      });
      meshes.forEach((m) => m.computeBoundingSphere());
    }
    this.rubble = new InstancedMesh(
      new IcosahedronGeometry(1, 0),
      new MeshStandardMaterial({ map: metal.map, color: 0x6e675e, roughness: 1, flatShading: true }),
      Math.max(1, arena.buildings.length * 14),
    );
    this.rubble.count = 0;
    this.rubble.castShadow = this.rubble.receiveShadow = true;
    this.rubble.frustumCulled = false;
    this.group.add(this.rubble);
  }

  private place(b: Building, scale: number): void {
    const { meshes, index } = this.slots.get(b.id)!;
    const tilt = (1 - scale) * 0.12;
    const m = new Matrix4().compose(
      new Vector3(b.x, b.y - (1 - scale) * b.h * 0.25, b.z),
      new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), b.turned ? Math.PI / 2 : 0)
        .premultiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0.6).normalize(), tilt)),
      new Vector3(1, Math.max(0.0001, scale), 1),
    );
    for (const mesh of meshes) {
      mesh.setMatrixAt(index, m);
      mesh.instanceMatrix.needsUpdate = true;
    }
  }

  collapse(b: Building): void {
    this.falling.push({ b, age: 0 });
    const random = createRandom(b.id + 1);
    const o = new Matrix4();
    const q = new Quaternion();
    for (let i = 0; i < 14; i++) {
      const s = (0.12 + random() * 0.2) * Math.min(b.w, b.d);
      q.set(random(), random(), random(), random()).normalize();
      o.compose(
        new Vector3(b.x + (random() - 0.5) * b.w * 0.85, b.y + s * 0.15, b.z + (random() - 0.5) * b.d * 0.85), q,
        new Vector3(s, s * (0.35 + random() * 0.5), s * 0.8),
      );
      this.rubble.setMatrixAt(this.rubbleCount++, o);
    }
    this.rubble.count = this.rubbleCount;
    this.rubble.instanceMatrix.needsUpdate = true;
  }

  update(dt: number): void {
    for (let i = this.falling.length - 1; i >= 0; i--) {
      const f = this.falling[i]!;
      f.age += dt;
      this.place(f.b, Math.max(0, 1 - (f.age / FALL_TIME) ** 2));
      if (f.age > FALL_TIME) this.falling.splice(i, 1);
    }
  }
}
