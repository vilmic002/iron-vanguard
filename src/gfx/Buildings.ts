import {
  Color, Group, IcosahedronGeometry, InstancedMesh, Matrix4, MeshBasicMaterial, MeshStandardMaterial, Quaternion, Vector3,
  type BufferGeometry, type Material,
} from 'three';
import { BUILDINGS, type Arena, type Building, type BuildingKind } from '../sim/arena';
import { FALL } from '../sim/hook';
import { createRandom } from '../sim/vec';
import { Detail, type Item, type Watcher } from './Detail';
import { COLOSSI } from './colossi';
import { GIANTS } from './giants';
import { ShapeBuilder, coarsely } from './shapes';
import { armorSurface, facadeSurface } from './textures';

export type Finish = 'office' | 'flat' | 'metal' | 'glow';
export type Parts = Partial<Record<Finish, BufferGeometry>>;

const CONCRETE = 0xa8a49a;
const DARK = 0x45474a;

/** Models stand on y = 0 and reach a little below ground, for slopes. */
export const SHAPES: Record<BuildingKind, () => Parts> = {
  ...GIANTS,
  ...COLOSSI,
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
  deck() {
    const { w, d, h } = BUILDINGS.deck;
    const b = new ShapeBuilder(6).box(w, h * 0.45, d, [0, h * 0.78, 0], { color: 0x4a4c50 }).box(w * 0.62, h * 0.8, d, [0, h * 0.3, 0], { color: CONCRETE });
    for (const s of [-1, 1]) b.box(0.5, 1.1, d, [s * (w / 2 - 0.3), h + 0.5, 0], { color: 0x8a867c }).box(0.14, 0.05, d * 0.94, [s * 0.3, h + 0.02, 0], { color: 0xc0a860 });
    const glow = new ShapeBuilder();
    for (const s of [-1, 1]) glow.box(0.1, 0.16, 3.4, [s * (w / 2 + 0.02), h * 0.4, 0], { color: 0xffa040 });
    return { metal: b.build(), glow: glow.build() };
  },
  pier() {
    const { w, d, h } = BUILDINGS.pier;
    return { metal: new ShapeBuilder(6).box(w, h + 4, d * 0.8, [0, h / 2 - 2, 0], { color: CONCRETE, bevel: 0.5 }).box(w * 2.5, 2.2, d, [0, h - 1.1, 0], { color: 0x98948a, bevel: 0.4 }).box(w * 1.2, 1.6, d * 1.2, [0, 0.4, 0], { color: 0x86827a, bevel: 0.3 }).build() };
  },
  gate() {
    const { w, d, h } = BUILDINGS.gate;
    const b = new ShapeBuilder(8).box(w, h, d * 0.6, [0, h / 2, 0], { color: 0x5c646a, bevel: 0.3 });
    // Two leaves with heavy ribs, and warning stripes along the seam
    for (const s of [-1, 1]) for (let i = 0; i < 4; i++) b.box(w * 0.44, 2.2, d, [s * w * 0.25, 4 + i * 6.2, 0], { color: i % 2 ? 0x4a5258 : 0x6c757b, bevel: 0.4 });
    for (let i = 0; i < 9; i++) b.box(3, 1.5, d + 0.3, [0, 1.5 + i * 3, 0], { color: i % 2 ? 0xc89a28 : 0x26282a, bevel: 0.1 });
    const glow = new ShapeBuilder();
    for (const s of [-1, 1]) for (const f of [-1, 1]) glow.box(0.7, 5, 0.2, [s * w * 0.44, 14, f * (d / 2 + 0.1)], { color: 0xff5a20 });
    return { metal: b.build(), glow: glow.build() };
  },
  door() {
    const { w, d, h } = BUILDINGS.door;
    const b = new ShapeBuilder(8).box(w, h, d * 0.6, [0, h / 2, 0], { color: 0x747e84, bevel: 0.3 });
    for (let i = -2; i <= 2; i++) b.box(1.6, h * 0.94, d, [i * w * 0.19, h / 2, 0], { color: 0x525a60, bevel: 0.3 });
    for (let i = 0; i < 12; i++) b.box(w / 12, 1.6, d * 0.8, [(i - 5.5) * (w / 12), 0.9, 0], { color: i % 2 ? 0xc89a28 : 0x26282a, bevel: 0.05 });
    const glow = new ShapeBuilder();
    for (const f of [-1, 1]) glow.box(w * 0.5, 0.6, 0.2, [0, h * 0.62, f * (d / 2 + 0.1)], { color: 0xffa030 });
    return { metal: b.build(), glow: glow.build() };
  },
  crack() {
    // Bare concrete that has burst; light comes through from behind.
    const { w, d, h } = BUILDINGS.crack;
    const b = new ShapeBuilder(9);
    const glow = new ShapeBuilder();
    const random = createRandom(9);
    const seam = Array.from({ length: 8 }, () => (random() - 0.5) * 9);
    for (let i = 0; i < 7; i++) {
      const [y, s] = [(i + 0.5) * (h / 7), h / 7];
      const [left, right] = [seam[i]! - 0.4 - random(), seam[i]! + 0.4 + random()];
      b.box(left + w / 2, s, d * (0.5 + random() * 0.4), [(left - w / 2) / 2, y, 0], { color: i % 2 ? 0x8a8378 : 0x7c766c, bevel: 0.25 });
      b.box(w / 2 - right, s, d * (0.5 + random() * 0.4), [(right + w / 2) / 2, y, 0], { color: i % 2 ? 0x7c766c : 0x8a8378, bevel: 0.25 });
      glow.box(right - left, s, 0.3, [(left + right) / 2, y, 0], { color: 0xd8a860 });
    }
    for (const f of [-1, 1]) for (let i = 0; i < 6; i++) b.box(1 + random() * 2.4, 0.8 + random() * 1.4, 1 + random() * 1.6, [seam[0]! + (random() - 0.5) * 14, 0.4, f * (d / 2 + 0.6)], { color: 0x6e685e, rot: [random(), random() * 3, 0] });
    return { metal: b.build(), glow: glow.build() };
  },
  console() {
    const b = new ShapeBuilder(3).box(4, 2.6, 2, [0, 1.3, 0], { color: 0x4c545a, top: [0.9, 0.7], bevel: 0.15 }).box(3.4, 1.8, 0.5, [0, 3.5, 0], { color: 0x33393e, bevel: 0.1 });
    return { metal: b.build(), glow: new ShapeBuilder().box(2.9, 1.3, 0.62, [0, 3.5, 0], { color: 0x38ff9a }).box(0.25, 5, 0.25, [1.9, 6, 0], { color: 0x38ff9a }).build() };
  },
  bay() {
    // A gate of steel with a green cross over it that is seen from far away, and arms with welding torches
    const b = new ShapeBuilder(3);
    const g = new ShapeBuilder();
    for (const s of [-1, 1]) {
      b.box(1.8, 9, 3.4, [s * 3.5, 4.5, 0], { color: 0x59636a, top: [0.8, 0.8], bevel: 0.25 }).box(2.4, 1.2, 5, [s * 3.3, 0.6, 0], { color: 0x33393e, bevel: 0.2 });
      b.box(0.7, 0.7, 3.6, [s * 2.2, 6.4, s * 1.6], { color: 0xb88c28, rot: [0.35 * s, 0, 0], bevel: 0.1 });
      for (const f of [-1, 1]) g.box(0.5, 6.4, 0.2, [s * 3.5, 4.8, f * 1.75], { color: 0x38ff9a });
    }
    b.box(9, 1.6, 3, [0, 9, 0], { color: 0x4c545a, bevel: 0.25 }).box(5.2, 4.4, 0.9, [0, 11, 0], { color: 0x26302c, bevel: 0.15 });
    for (const f of [-1, 1]) g.box(3.6, 1.1, 0.2, [0, 11, f * 0.5], { color: 0x38ff9a }).box(1.1, 3.6, 0.2, [0, 11, f * 0.5], { color: 0x38ff9a });
    return { metal: b.build(), glow: g.build() };
  },
  pillar() {
    const { w, d, h } = BUILDINGS.pillar;
    const b = new ShapeBuilder(8).box(w * 0.72, h, d * 0.72, [0, h / 2, 0], { color: 0x868c90, bevel: 0.8 }).box(w, 4, d, [0, 2, 0], { color: 0x6a7074, bevel: 0.5 }).box(w * 1.1, 3, d * 1.1, [0, h - 1.5, 0], { color: 0x5a6064, bevel: 0.4 });
    for (let i = 0; i < 4; i++) b.box(w * 0.76, 0.8, d * 0.76, [0, 5 + i * 0.9 * 2, 0], { color: i % 2 ? 0x26282a : 0xb88c28, bevel: 0.05 });
    const glow = new ShapeBuilder();
    for (const s of [-1, 1]) glow.box(0.3, 14, 1.2, [s * w * 0.37, 20, 0], { color: 0xbfe6ff }).box(1.2, 14, 0.3, [0, 20, s * d * 0.37], { color: 0xbfe6ff });
    return { metal: b.build(), glow: glow.build() };
  },
  vat() {
    const { w, h } = BUILDINGS.vat;
    const r = w / 2 - 0.4;
    const b = new ShapeBuilder(5).cylinder(r + 0.3, 2.4, [0, 1.2, 0], { color: 0x5a6268, sides: 18 }).cylinder(r + 0.3, 2, [0, h - 1, 0], { color: 0x5a6268, sides: 18 });
    for (let i = 0; i < 6; i++) b.box(0.4, h - 3, 0.4, [Math.cos(i * 1.047) * r, h / 2, Math.sin(i * 1.047) * r], { color: 0x3c4348 });
    // Something is floating in there.
    b.box(1.8, 5, 1.4, [0, h * 0.52, 0], { color: 0x1c2a22, top: [0.6, 0.7], bevel: 0.4 });
    return { metal: b.build(), glow: new ShapeBuilder().cylinder(r - 0.5, h - 4.4, [0, h / 2, 0], { color: 0x2c9c5c, sides: 18 }).build() };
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
  rampart() {
    const { w, d, h } = BUILDINGS.rampart;
    const b = new ShapeBuilder(9).box(w, h + 7, d, [0, h / 2 - 3.5, 0], { color: 0xa09e98, bevel: 0.3 }).box(w, 1, d + 1.4, [0, h - 0.6, 0], { color: 0x807e78 });
    for (let i = 0; i < 4; i++) for (const s of [-1, 1]) b.box(3, h + 5, 1.6, [(i - 1.5) * 12, h / 2 - 3, s * (d / 2 + 0.4)], { color: 0x8e8c86, top: [0.8, 0.3] });
    const g = new ShapeBuilder();
    for (const x of [-12, 12]) for (const s of [-1, 1]) g.box(1.2, 0.5, 0.2, [x, h * 0.72, s * (d / 2 + 0.7)], { color: 0xffd090 });
    return { metal: b.build(), glow: g.build() };
  },
  bastion() {
    const { w, d, h } = BUILDINGS.bastion;
    const b = new ShapeBuilder(9).box(w, h + 7, d, [0, h / 2 - 3.5, 0], { color: 0x969490, top: [0.92, 0.92], bevel: 0.8 }).box(w * 0.98, 1.6, d * 0.98, [0, h - 0.8, 0], { color: 0x74726c });
    for (const s of [-1, 1]) b.box(w * 0.5, 2.4, 0.6, [0, h * 0.7, s * d * 0.48], { color: DARK }).box(0.6, 2.4, d * 0.5, [s * w * 0.48, h * 0.7, 0], { color: DARK });
    const g = new ShapeBuilder();
    for (const s of [-1, 1]) g.box(w * 0.4, 0.4, 0.2, [0, h * 0.7, s * d * 0.495], { color: 0xffb060 }).box(0.2, 0.4, d * 0.4, [s * w * 0.495, h * 0.7, 0], { color: 0xffb060 });
    return { metal: b.build(), glow: g.build() };
  },
  keep() {
    const { w, d, h } = BUILDINGS.keep;
    const b = new ShapeBuilder(9).box(w, h * 0.55 + 6, d, [0, h * 0.27 - 3, 0], { color: 0x7c7468, bevel: 0.8 }).box(w * 0.74, h * 0.45, d * 0.8, [0, h * 0.76, 0], { color: 0x6c665c, bevel: 0.6 })
      .cylinder(0.3, 16, [w * 0.2, h + 6, 0], { color: DARK, sides: 6 }).axle(3.4, 0.5, [-w * 0.14, h + 3.4, 0], { color: 0xb0b4b0, sides: 18 });
    const g = new ShapeBuilder().box(0.8, 0.8, 0.8, [w * 0.2, h + 14, 0], { color: 0xff2010 });
    for (let i = -3; i <= 3; i++) {
      b.box(1.8, h * 0.6, d + 1.4, [i * w * 0.15, h * 0.28, 0], { color: 0x6a6258, top: [1, 0.94] });
      for (const s of [-1, 1]) g.box(3.4, 0.7, 0.3, [i * w * 0.095, h * 0.8, s * d * 0.405], { color: 0xffc070 });
    }
    return { metal: b.build(), glow: g.build() };
  },
  block() {
    const { w, d, h } = BUILDINGS.block;
    const b = new ShapeBuilder(6).box(w, h, d, [0, h / 2, 0], { color: 0x7a8288, bevel: 0.5 });
    for (const s of [-1, 1]) {
      b.box(w + 0.3, 1.2, 1.2, [0, h * 0.84, s * d * 0.42], { color: 0xd89a30, bevel: 0.1 }).box(1.2, h * 0.8, d + 0.3, [s * w * 0.4, h * 0.42, 0], { color: 0x555c62, bevel: 0.1 });
      b.axle(1.3, 0.6, [0, h * 0.55, s * (d / 2 + 0.2)], { color: 0xd89a30, sides: 14, rot: [0, Math.PI / 2, 0] }).axle(1.3, 0.6, [s * (w / 2 + 0.2), h * 0.55, 0], { color: 0xd89a30, sides: 14 });
    }
    return { metal: b.build(), glow: new ShapeBuilder().box(w * 0.5, 0.25, 0.1, [0, h * 0.3, d / 2 + 0.06], { color: 0xffb040 }).box(w * 0.5, 0.25, 0.1, [0, h * 0.3, -d / 2 - 0.06], { color: 0xffb040 }).build() };
  },
  plate() {
    const { w, d } = BUILDINGS.plate;
    const g = new ShapeBuilder();
    for (const s of [-1, 1]) g.box(w * 0.9, 0.1, 0.5, [0, 0.62, s * d * 0.43], { color: 0xffa030 }).box(0.5, 0.1, d * 0.9, [s * w * 0.43, 0.62, 0], { color: 0xffa030 });
    return { metal: new ShapeBuilder(6).box(w, 1.6, d, [0, -0.2, 0], { color: 0x5a6268, bevel: 0.2 }).box(w * 0.7, 0.2, d * 0.7, [0, 0.6, 0], { color: 0x8a7430, bevel: 0.05 }).build(), glow: g.build() };
  },
  derrick() {
    const { w, h } = BUILDINGS.derrick;
    const b = new ShapeBuilder(6);
    const RUST = [0x8a4a34, 0x6a5a50];
    // Wide enough to walk on when it lies on its side
    for (const x of [-1, 1]) for (const z of [-1, 1]) b.box(1.4, h, 1.4, [(x * w) / 2.3, h / 2, (z * w) / 2.3], { color: RUST[0]! });
    for (let y = 3; y < h; y += 6) {
      for (const s of [-1, 1]) {
        b.box(w * 0.9, 0.9, 1.1, [0, y, (s * w) / 2.3], { color: RUST[1]! }).box(1.1, 0.9, w * 0.9, [(s * w) / 2.3, y, 0], { color: RUST[1]! });
        b.box(0.7, 8.4, 0.7, [0, y + 3, (s * w) / 2.3], { color: RUST[0]!, rot: [0, 0, (y / 6) % 2 < 1 ? 0.95 : -0.95] }).box(0.7, 8.4, 0.7, [(s * w) / 2.3, y + 3, 0], { color: RUST[0]!, rot: [(y / 6) % 2 < 1 ? 0.95 : -0.95, 0, 0] });
      }
    }
    b.box(w * 0.86, h * 0.98, 0.5, [0, h / 2, w / 2.25], { color: 0x54504c }).box(w * 0.86, h * 0.98, 0.5, [0, h / 2, -w / 2.25], { color: 0x54504c });
    return { metal: b.build(), glow: new ShapeBuilder().box(1.2, 1.2, 1.2, [0, h + 1, 0], { color: 0xff2010 }).build() };
  },
  valve() {
    const { w, d, h } = BUILDINGS.valve;
    const b = new ShapeBuilder(6).box(w, 3, d, [0, 1, 0], { color: CONCRETE, bevel: 0.3 }).cylinder(0.9, h, [0, h / 2, 0], { color: 0x5a6268 });
    for (let i = 0; i < 12; i++) b.box(1.8, 0.5, 0.5, [Math.sin(i * 0.524) * 3, h - 0.4, Math.cos(i * 0.524) * 3], { color: 0xc0402a, rot: [0, i * 0.524, 0] });
    for (let i = 0; i < 3; i++) b.box(6, 0.4, 0.5, [0, h - 0.4, 0], { color: 0xc0402a, rot: [0, i * 1.047, 0] });
    return { metal: b.build() };
  },
  relay() {
    const { h } = BUILDINGS.relay;
    const b = new ShapeBuilder(6).box(4, 2, 4, [0, 0.6, 0], { color: 0x5a6268, bevel: 0.2 }).cylinder(0.8, h, [0, h / 2, 0], { color: 0x8a9096, sides: 10, cone: 0.7 });
    for (let i = 0; i < 4; i++) b.cylinder(1.7, 0.4, [0, 5 + i * 1.6, 0], { color: 0xb08040, sides: 14 });
    return { metal: b.build(), glow: new ShapeBuilder().box(2.6, 2.6, 2.6, [0, h - 0.6, 0], { color: 0x50c8ff, rot: [0.78, 0.78, 0] }).build() };
  },
  lift() {
    const { w, d, h } = BUILDINGS.lift;
    const b = new ShapeBuilder(6).box(w, h, d, [0, h / 2, 0], { color: 0x6a7278, bevel: 0.2 }).box(w * 0.8, 0.1, d * 0.8, [0, h + 0.02, 0], { color: 0x4c5358, bevel: 0 });
    const g = new ShapeBuilder();
    for (const x of [-1, 1]) for (const z of [-1, 1]) g.box(1, 0.3, 1, [x * w * 0.46, h + 0.1, z * d * 0.46], { color: 0xffc040 });
    for (const x of [-1, 1]) b.cylinder(1.4, d * 0.96, [x * w * 0.4, -0.7, 0], { color: 0xb04a30, sides: 10, rot: [Math.PI / 2, 0, 0] });
    return { metal: b.build(), glow: g.build() };
  },
  floe() {
    return { metal: new ShapeBuilder(6).box(6, 1, 6, [0, 0.5, 0], { color: 0xd0e8f0 }).build() };
  },
  crates() {
    return {
      metal: new ShapeBuilder(6).box(12, 2.9, 2.7, [0, 1.3, -1.4], { color: 0xa8482c, bevel: 0.1 }).box(12, 2.9, 2.7, [0.4, 1.3, 1.5], { color: 0x3c6a8a, bevel: 0.1 })
        .box(12, 2.9, 2.7, [-0.3, 4.2, -0.2], { color: 0x6a7a44, bevel: 0.1 }).build(),
    };
  },
  shed() {
    const { w, d, h } = BUILDINGS.shed;
    return {
      metal: new ShapeBuilder(6).box(w, h * 0.74 + 2, d, [0, h * 0.37 - 1, 0], { color: 0x7d8078, bevel: 0.1 }).box(w + 0.7, h * 0.3, d + 0.7, [0, h * 0.86, 0], { color: 0x5a4436, top: [0.98, 0.35], bevel: 0.08 })
        .box(2.4, 2.8, 0.2, [-1, 1.4, d / 2 + 0.05], { color: DARK }).cylinder(0.25, 2, [w * 0.3, h, 1], { color: DARK, sides: 6 }).build(),
    };
  },
  bunker() {
    const { w, d, h } = BUILDINGS.bunker;
    const b = new ShapeBuilder(9).box(w, h * 0.7 + 3, d, [0, h * 0.35 - 1.5, 0], { color: 0x8e8b82, top: [0.95, 0.76], bevel: 0.5 }).box(w * 0.4, h * 0.34, d * 0.6, [w * 0.2, h * 0.84, 0], { color: 0x76746c, top: [0.9, 0.8], bevel: 0.3 });
    for (let i = -3; i <= 3; i++) b.box(1.5, h * 0.72, d + 1.2, [i * w * 0.15, h * 0.32, 0], { color: 0x6c6a63, top: [1, 0.8], bevel: 0.2 });
    b.box(5, 2.4, 5, [-w * 0.28, h * 0.8, 0], { color: DARK }).cylinder(0.18, 9, [-w * 0.4, h, 2], { color: DARK, sides: 6 });
    const glow = new ShapeBuilder();
    for (let i = 0; i < 6; i++) for (const s of [-1, 1]) glow.box(3.4, 0.45, 0.3, [(i - 2.5) * w * 0.15, h * 0.46, s * d * 0.455], { color: 0xe0b060 });
    return { metal: b.build(), glow: glow.build() };
  },
  gantry() {
    const { h } = BUILDINGS.gantry;
    const RUST = 0x4c3f3a;
    const b = new ShapeBuilder(5).box(13, 5, 13, [0, 0, 0], { color: 0x77746c, top: [0.86, 0.86], bevel: 0.4 });
    // Service tower: corner posts with platforms and braces
    for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) b.box(0.9, h * 0.96, 0.9, [2.6 + x * 3, h * 0.48, z * 3], { color: RUST });
    for (let i = 0; i < 9; i++) {
      const y = 5 + i * 4.9;
      b.box(7.2, 0.6, 7.2, [2.6, y, 0], { color: i % 2 ? 0x5a4a42 : 0x3a3432 });
      if (i < 8) for (const s of [-1, 1]) b.box(0.4, 6.8, 0.4, [2.6, y + 2.45, s * 3.1], { color: RUST, rot: [0, 0, i % 2 ? 0.85 : -0.85] }).box(0.4, 6.8, 0.4, [2.6 + s * 3.1, y + 2.45, 0], { color: RUST, rot: [i % 2 ? 0.85 : -0.85, 0, 0] });
      if (i % 3 === 1) b.box(5, 0.7, 1.2, [-2.2, y + 1, 0], { color: 0x8a7030 });
    }
    b.box(4, 26, 4, [3.2, 16, 0], { color: 0x34302e }).box(1.2, 1.2, 10, [2.6, h * 0.97, -2], { color: RUST }).cylinder(0.16, 8, [4, h + 2, 2], { color: DARK, sides: 6 });
    // The rocket beside it
    b.cylinder(1.9, 25, [-3.9, 16, 0], { color: 0xb4b2aa, sides: 16 }).cylinder(1.9, 7, [-3.9, 32, 0], { color: 0x9a3a28, sides: 16, cone: 0.08 }).cylinder(1.95, 1.2, [-3.9, 21, 0], { color: DARK, sides: 16 });
    for (const [x, z] of [[-1, 0], [0, 1], [0, -1]] as const) b.box(x ? 1.8 : 0.25, 5, z ? 1.8 : 0.25, [-3.9 + x * 2.4, 6, z * 2.4], { color: 0x9a3a28, top: [0.4, 0.4] });
    return { metal: b.build(), glow: new ShapeBuilder().box(0.8, 0.8, 0.8, [4, h + 6, 2], { color: 0xff2010 }).box(0.5, 0.5, 0.5, [-0.4, h * 0.5, 3.4], { color: 0xffc060 }).build() };
  },
  crane() {
    const { h } = BUILDINGS.crane;
    const colors = [0xb03a28, 0xd8d4c8];
    const b = new ShapeBuilder(5).box(7, 3.4, 7, [0, 0.6, 0], { color: CONCRETE, bevel: 0.2 });
    for (let i = 0; i < 10; i++) {
      const [y, s] = [4.6 + i * (h * 0.084), h * 0.084];
      for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) b.box(0.34, s, 0.34, [x * 1.2, y, z * 1.2], { color: colors[i % 2]! });
      for (const z of [-1.2, 1.2]) b.box(0.2, s * 1.12, 0.2, [0, y, z], { color: colors[i % 2]!, rot: [0, 0, i % 2 ? 0.55 : -0.55] });
      for (const x of [-1.2, 1.2]) b.box(0.2, s * 1.12, 0.2, [x, y, 0], { color: colors[i % 2]!, rot: [i % 2 ? 0.55 : -0.55, 0, 0] });
    }
    const top = h * 0.9;
    b.box(3, 2.6, 3.4, [0, top, 0], { color: 0xd0b040 }).box(1.6, 1.8, 1.8, [1.9, top - 0.5, -1.4], { color: 0x5a6a70 }).box(0.6, h * 0.1, 0.6, [0, h * 0.95, 0], { color: colors[0]! });
    for (let i = 0; i < 12; i++) {
      const z = -3 - i * 3;
      b.box(0.24, 0.24, 3.1, [-0.7, top + 0.2, z], { color: colors[(i >> 1) % 2]! }).box(0.24, 0.24, 3.1, [0.7, top + 0.2, z], { color: colors[(i >> 1) % 2]! }).box(0.24, 0.24, 3.1, [0, top + 1.6, z], { color: colors[(i >> 1) % 2]! })
        .box(0.16, 0.16, 3.4, [0, top + 0.9, z], { color: colors[(i >> 1) % 2]!, rot: [i % 2 ? 0.44 : -0.44, 0, 0] });
    }
    b.box(1.6, 0.4, 12, [0, top + 0.2, 7], { color: colors[0]! }).box(3, 3, 2.6, [0, top - 1.2, 12], { color: 0x6a6860 }).box(0.12, 0.12, 36, [0, top + 3.2, -18], { color: DARK, rot: [0.1, 0, 0] })
      .box(0.1, 18, 0.1, [0, top - 9, -26], { color: DARK }).box(1.4, 1.2, 1.4, [0, top - 18, -26], { color: 0xd0b040 });
    return { metal: b.build(), glow: new ShapeBuilder().box(0.7, 0.7, 0.7, [0, h, 0], { color: 0xff2010 }).box(0.5, 0.5, 0.5, [0, top + 2, -38], { color: 0xff2010 }).build() };
  },
  stack() {
    const { h } = BUILDINGS.stack;
    const b = new ShapeBuilder(6).box(9, 6, 9, [0, 0.6, 0], { color: 0x7a736a, bevel: 0.3 });
    for (let i = 0; i < 8; i++) {
      const [r, s] = [3.6 - i * 0.2, h / 8];
      b.cylinder(r, s + 0.05, [0, s * (i + 0.5), 0], { color: i === 7 || i === 5 ? 0xa23c2a : i === 6 ? 0xcac5b8 : 0x8c8378, sides: 18, cone: 1 - 0.2 / r });
      if (i % 2) b.cylinder(r + 0.25, 0.4, [0, s * (i + 0.5), 0], { color: DARK, sides: 18 });
    }
    b.box(0.7, h * 0.95, 0.3, [0, h * 0.48, 3.5], { color: DARK, rot: [-0.026, 0, 0] });
    return { metal: b.build(), glow: new ShapeBuilder().box(0.7, 0.7, 0.7, [2.2, h + 0.4, 0], { color: 0xff2010 }).build() };
  },
  ruin() {
    const { w, d, h } = BUILDINGS.ruin;
    const random = createRandom(5);
    const [SOOT, ASH] = [0x37312d, 0x4b443e];
    const b = new ShapeBuilder(7).box(9, h + 3, d, [-w / 2 + 4.5, h / 2 - 1.5, 0], { color: SOOT, top: [0.92, 0.96], bevel: 0.5 }).box(8, h * 0.86 + 3, d * 0.9, [w / 2 - 4, h * 0.43 - 1.5, 0], { color: ASH, top: [0.7, 0.96], bevel: 0.5 });
    // Between the two stair wells only the frame is left.
    for (const z of [-d / 2 + 1, d / 2 - 1]) {
      for (let i = 0; i < 5; i++) b.box(1.3, h * (0.5 + random() * 0.45), 1.3, [-8 + i * 4.6, h * 0.35, z], { color: i % 2 ? SOOT : ASH, top: [0.7, 0.7] });
      for (let f = 1; f <= 3; f++) for (let i = 0; i < 5; i++) if (random() < 0.66) b.box(4.8, 1.3 + random() * 1.4, 1, [-10 + i * 4.6, f * 7 - 0.5, z], { color: random() < 0.5 ? SOOT : ASH });
    }
    for (let f = 1; f <= 2; f++) b.box(12 + random() * 6, 0.7, d - 2, [-4 + random() * 3, f * 7, 0], { color: SOOT, rot: [0, 0, -0.06 * f] });
    b.box(1, 19, 1, [3, 12, 3], { color: ASH, rot: [0.2, 0, 0.85] }).box(0.8, 16, 0.8, [6, 14, -4], { color: SOOT, rot: [-0.3, 0, -0.7] }).box(1, 5, 1, [-w / 2 + 3, h + 2, 4], { color: SOOT, rot: [0, 0, 0.2] }).box(0.5, 7, 0.5, [w / 2 - 6, h * 0.9 + 1, -5], { color: SOOT, rot: [0.2, 0, -0.3] });
    for (let i = 0; i < 9; i++) b.box(2 + random() * 4, 1.4 + random() * 2, 2 + random() * 3, [-10 + random() * 20, 0.6, -d / 2 + random() * d], { color: random() < 0.5 ? SOOT : ASH, rot: [random(), random() * 3, random()] });
    return { metal: b.build() };
  },
};

const FALL_TIME = 2.2;
const DOOR_TIME = 1.6;

/** All buildings of a map, drawn in a few instanced batches. Destroyed ones sink into rubble. */
export class Buildings {
  readonly group = new Group();
  /** For each building the batches it is drawn in, one for each finish */
  private readonly slots = new Map<number, { batch: Detail; item: Item }[]>();
  private readonly batches: Detail[] = [];
  private readonly falling: { b: Building; age: number }[] = [];
  /** Doors on their way, and how far each of them is up, 0..1 */
  private readonly moving: Building[] = [];
  private readonly raised = new Map<number, number>();
  private readonly toppling: { b: Building; yaw: number; foot: { x: number; y: number; z: number }; turn: number; age: number }[] = [];
  private readonly turns = new Map<number, number>();
  private readonly rubble: InstancedMesh;
  private rubbleCount = 0;

  /** Colours of windows and signs, which the thermal view turns down */
  readonly lights: readonly Color[];
  private readonly full: readonly Color[];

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
    this.lights = [materials.office, materials.flat].map((m) => (m as MeshStandardMaterial).emissive).concat((materials.glow as MeshBasicMaterial).color);
    this.full = this.lights.map((c) => c.clone());
    const kinds = new Map<BuildingKind, Building[]>();
    // Parts of what moves as a whole are drawn by Rigs.
    for (const b of arena.buildings) if (!b.rig) kinds.set(b.kind, [...(kinds.get(b.kind) ?? []), b]);
    for (const [kind, list] of kinds) {
      const [fine, coarse] = [SHAPES[kind](), coarsely(SHAPES[kind])];
      for (const finish of Object.keys(fine) as Finish[]) {
        const items = list.map((b): Item => ({ matrix: this.pose(b, 1), x: b.x, z: b.z, variant: 0, mesh: null, index: 0 }));
        // The simple models are so cheap that dividing the map any finer would cost more than it saves.
        const batch = new Detail([fine[finish]!], coarse[finish]!, materials[finish], items, { reach: 170, cell: 900, shadows: finish !== 'glow', distantShadows: true });
        this.batches.push(batch);
        this.group.add(...batch.meshes);
        list.forEach((b, i) => this.slots.set(b.id, [...(this.slots.get(b.id) ?? []), { batch, item: items[i]! }]));
      }
    }
    this.rubble = new InstancedMesh(
      new IcosahedronGeometry(1, 0),
      new MeshStandardMaterial({ map: metal.map, color: 0x6e675e, roughness: 1, flatShading: true }),
      Math.max(1, (arena.buildings.length + 4) * 14),
    );
    this.rubble.count = 0;
    this.rubble.castShadow = this.rubble.receiveShadow = true;
    this.rubble.frustumCulled = false;
    this.group.add(this.rubble);
  }

  /** Signs and lamps on buildings go dim without power; `share` 1 is their full light. */
  dim(share: number): void {
    this.lights.forEach((c, i) => c.copy(this.full[i]!).multiplyScalar(share));
  }

  /** Raise or lower a door; it slides up into the rock. */
  slide(b: Building): void {
    if (!this.moving.includes(b)) this.moving.push(b);
  }

  /** Finer models for what is close to the player */
  look(watcher: Watcher): void {
    for (const batch of this.batches) batch.update(watcher);
  }

  /** Falling over its foot: it lies down in the direction of `yaw`; `k` 1 is flat on the ground. */
  private lying(b: Building, foot: { x: number; y: number; z: number }, yaw: number, k: number, turn: number): Matrix4 {
    return new Matrix4().compose(
      new Vector3(foot.x, foot.y, foot.z),
      new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), yaw).multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), (-Math.PI / 2) * k)).multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), turn)),
      new Vector3(b.wide, b.tall, b.deep),
    );
  }

  topple(b: Building, yaw: number): void {
    this.toppling.push({ b, yaw, foot: { x: b.x, y: b.y, z: b.z }, turn: b.yaw - yaw, age: 0 });
  }

  /** A block or a platform is somewhere else now. */
  carry(b: Building): void {
    for (const { batch, item } of this.slots.get(b.id) ?? []) {
      item.x = b.x;
      item.z = b.z;
      batch.move(item, this.pose(b, 1));
    }
  }

  private pose(b: Building, scale: number): Matrix4 {
    if (b.lying) return this.lying(b, { ...b.lying, y: b.lying.y - (1 - scale) * 4 }, b.lying.yaw, 1, this.turns.get(b.id) ?? 0);
    // What is tall leans before it goes down.
    const tilt = (1 - scale) * (b.h > 60 ? 0.7 : 0.12);
    if (b.lean) {
      // Over its front edge
      const { x, z, angle } = b.lean;
      return new Matrix4().compose(
        new Vector3(b.x, b.y + Math.sin(angle) * Math.min(b.w, b.d) * 0.5, b.z),
        new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), b.yaw + (b.turned ? Math.PI / 2 : 0)).premultiply(new Quaternion().setFromAxisAngle(new Vector3(z, 0, -x).normalize(), angle)),
        new Vector3(b.wide, b.tall, b.deep),
      );
    }
    return new Matrix4().compose(
      new Vector3(b.x, b.y - (1 - scale) * b.h * 0.25 + (this.raised.get(b.id) ?? (b.open ? 1 : 0)) * b.h * 0.94, b.z),
      new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), b.yaw + (b.turned ? Math.PI / 2 : 0))
        .premultiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0.6).normalize(), tilt)),
      new Vector3(b.wide, Math.max(0.0001, scale * b.tall), b.deep),
    );
  }

  private place(b: Building, scale: number): void {
    const m = this.pose(b, scale);
    for (const { batch, item } of this.slots.get(b.id) ?? []) batch.move(item, m);
  }

  collapse(b: Building): void {
    // What turned on top of a mast falls by itself; see Machines.
    if (b.kind === 'floe' || b.kind === 'wheel' || b.rig) return;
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
    for (const t of [...this.toppling]) {
      t.age += dt;
      const k = Math.min(1, t.age / FALL) ** 2.4;
      this.turns.set(t.b.id, t.turn);
      for (const { batch, item } of this.slots.get(t.b.id) ?? []) batch.move(item, t.b.lying ? this.pose(t.b, 1) : this.lying(t.b, t.foot, t.yaw, k, t.turn));
      if (t.age > FALL + 0.1) this.toppling.splice(this.toppling.indexOf(t), 1);
    }
    for (const b of [...this.moving]) {
      const up = this.raised.get(b.id) ?? (b.open ? 0 : 1);
      const next = Math.max(0, Math.min(1, up + (b.open ? dt : -dt) / DOOR_TIME));
      this.raised.set(b.id, next);
      if (!b.dead) this.place(b, 1);
      if (b.dead || next === (b.open ? 1 : 0)) this.moving.splice(this.moving.indexOf(b), 1);
    }
    for (let i = this.falling.length - 1; i >= 0; i--) {
      const f = this.falling[i]!;
      f.age += dt;
      const time = f.b.h > 60 ? FALL_TIME * 2 : FALL_TIME;
      this.place(f.b, Math.max(0, 1 - (f.age / time) ** 2));
      if (f.age > time) this.falling.splice(i, 1);
    }
  }
}
