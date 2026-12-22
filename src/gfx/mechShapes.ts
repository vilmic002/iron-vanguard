import type { BufferGeometry } from 'three';
import type { Chassis, VehicleId } from '../sim/chassis';
import type { Loadout } from '../sim/loadout';
import { VEHICLE_WEAPONS, barrelLength } from '../sim/unit';
import { WEAPONS, type WeaponSpec } from '../sim/weapons';
import { beamColor } from './Effects';
import { ShapeBuilder } from './shapes';

export interface Paint {
  name: string;
  main: number;
  second: number;
  accent: number;
}
export const PAINTS: Paint[] = [
  { name: 'Forest', main: 0x76805a, second: 0x4c5440, accent: 0xc8892e },
  { name: 'Steel', main: 0x8590a0, second: 0x4d5868, accent: 0x3f8fd0 },
  { name: 'Desert', main: 0xb59a70, second: 0x7d6346, accent: 0x9c3b28 },
  { name: 'Winter', main: 0xc9d0d6, second: 0x77828e, accent: 0xc23a2a },
  { name: 'Black Guard', main: 0x4a4b50, second: 0x2c2d31, accent: 0xb02a22 },
  { name: 'Blood red', main: 0x8f3a30, second: 0x40302e, accent: 0xd8b060 },
];
export const ENEMY_PAINT: Paint = { name: '', main: 0x7c4a40, second: 0x3b3a40, accent: 0xb8b0a0 };
export const BOSS_PAINT: Paint = { name: '', main: 0x37363c, second: 0x7a2a22, accent: 0xd8a030 };

const METAL = 0x5c6066;
const DARK = 0x26282b;
const BLACK = 0x101113;

/** Proportions of the legs in metres. */
export interface LegSpec {
  spread: number;
  thigh: number;
  shin: number;
  ankle: number;
  bulk: number;
}
export const LEGS: Record<string, LegSpec> = {
  lelek: { spread: 0.85, thigh: 1.9, shin: 2.0, ankle: 0.42, bulk: 0.6 },
  rys: { spread: 1.05, thigh: 2.25, shin: 2.45, ankle: 0.5, bulk: 0.78 },
  sakal: { spread: 1.35, thigh: 2.45, shin: 2.5, ankle: 0.55, bulk: 1 },
  kondor: { spread: 1.65, thigh: 2.9, shin: 3.05, ankle: 0.6, bulk: 1.2 },
  kolos: { spread: 1.85, thigh: 2.95, shin: 3, ankle: 0.7, bulk: 1.45 },
};

export interface MechParts {
  hips: BufferGeometry;
  thigh: BufferGeometry;
  shin: BufferGeometry;
  foot: BufferGeometry;
  torso: BufferGeometry;
  armL: BufferGeometry;
  armR: BufferGeometry;
  /** Lights and glass. */
  glow: BufferGeometry;
}

function legs(c: Chassis, p: Paint): Pick<MechParts, 'hips' | 'thigh' | 'shin' | 'foot'> {
  const l = LEGS[c.id]!;
  const k = l.bulk;
  const reverse = c.legs === 'reverse';
  const hips = new ShapeBuilder()
    .box(l.spread * 1.7, 0.75 * k, 1.35 * k, [0, 0, 0], { color: DARK })
    .box(0.95 * k, 0.95 * k, 1.75 * k, [0, -0.12, -0.05], { color: p.main, front: [0.7, 0.8] })
    .box(0.6 * k, 1.0 * k, 0.4, [0, -0.55 * k, -0.72 * k], { color: p.second, top: [1.25, 1] })
    .axle(0.5 * k, l.spread * 2 + 0.9 * k, [0, 0, 0], { color: METAL })
    .cylinder(0.75 * k, 0.6, [0, 0.5 * k, 0], { color: DARK, sides: 16 });
  for (const s of [-1, 1]) hips.box(0.3 * k, 0.95 * k, 1.15 * k, [s * (l.spread + 0.62 * k), 0.05, 0], { color: p.second, bevel: 0.14 });

  const thigh = new ShapeBuilder()
    .box(0.72 * k, l.thigh + 0.3, 0.95 * k, [0, -l.thigh / 2, 0], { color: p.main, top: [1.12, 1.25] })
    .box(0.8 * k, l.thigh * 0.55, 0.32 * k, [0, -l.thigh * 0.42, -0.55 * k], { color: p.second, bevel: 0.1 })
    .box(0.24 * k, l.thigh * 0.6, 0.5 * k, [0.42 * k, -l.thigh * 0.5, 0.05], { color: DARK })
    .cylinder(0.11 * k, l.thigh * 0.75, [0.22 * k, -l.thigh * 0.5, 0.58 * k], { color: METAL, sides: 8 })
    .cylinder(0.11 * k, l.thigh * 0.75, [-0.22 * k, -l.thigh * 0.5, 0.58 * k], { color: METAL, sides: 8 })
    .axle(0.47 * k, 1.0 * k, [0, -l.thigh, 0], { color: METAL, sides: 14 })
    .axle(0.26 * k, 1.14 * k, [0, -l.thigh, 0], { color: BLACK });

  const shin = new ShapeBuilder();
  if (reverse) {
    shin
      .box(0.6 * k, l.shin * 0.95, 0.72 * k, [0, -l.shin * 0.48, 0], { color: p.main, top: [1.25, 1.45] })
      .box(0.66 * k, l.shin * 0.5, 0.26 * k, [0, -l.shin * 0.45, -0.42 * k], { color: p.second, top: [1.2, 1] })
      .cylinder(0.12 * k, l.shin * 0.8, [0, -l.shin * 0.45, 0.5 * k], { color: METAL, sides: 8 });
  } else {
    shin
      .box(0.86 * k, l.shin * 0.88, 0.98 * k, [0, -l.shin * 0.52, 0.02], { color: p.main, top: [0.86, 0.86] })
      .box(0.74 * k, l.shin * 0.7, 0.3 * k, [0, -l.shin * 0.5, -0.56 * k], { color: p.second, top: [1.05, 1], bevel: 0.12 })
      .box(0.62 * k, 0.55 * k, 0.4 * k, [0, -0.02, -0.5 * k], { color: p.accent, bevel: 0.12 })
      .box(0.5 * k, l.shin * 0.42, 0.34 * k, [0, -l.shin * 0.5, 0.6 * k], { color: DARK });
  }
  shin.axle(0.36 * k, 0.85 * k, [0, -l.shin, 0], { color: METAL });

  const h = l.ankle;
  const foot = new ShapeBuilder().box(1.05 * k, h * 0.7, 1.2 * k, [0, -h * 0.6, 0], { color: DARK, top: [0.62, 0.6] });
  if (reverse) {
    for (const x of [-0.42, 0.42]) {
      foot.box(0.5 * k, h * 0.62, 1.35 * k, [x * k, -h * 0.68, -0.85 * k], { color: p.main, front: [0.7, 0.55], rot: [0, -x * 0.5, 0] });
    }
    foot.box(0.55 * k, h * 0.6, 0.9 * k, [0, -h * 0.68, 0.75 * k], { color: p.second, top: [0.8, 0.7] });
  } else {
    foot
      .box(1.3 * k, h * 0.7, 2.1 * k, [0, -h * 0.64, -0.32 * k], { color: p.main, top: [0.8, 0.66], front: [0.86, 0.7] })
      .box(1.1 * k, h * 0.42, 0.5 * k, [0, -h * 0.78, -1.32 * k], { color: p.second, front: [0.8, 0.8] })
      .box(0.7 * k, h * 0.7, 0.6 * k, [0, -h * 0.64, 0.95 * k], { color: DARK });
  }
  return { hips: hips.build(), thigh: thigh.build(), shin: shin.build(), foot: foot.build() };
}

type Torso = (b: ShapeBuilder, g: ShapeBuilder, p: Paint) => void;
type Arm = (b: ShapeBuilder, side: number, p: Paint) => void;
const GLASS = 0xffa437;
const RED = 0xff3020;

const TORSO: Record<string, Torso> = {
  // Flat facets like a stealth aircraft, no lamps, a hooded slit instead of a canopy
  lelek(b, g, p) {
    b.box(1.1, 0.55, 1.2, [0, 0.3, 0.1], { color: DARK })
      .box(1.9, 0.75, 2.5, [0, 0.95, 0.2], { color: p.main, front: [0.42, 0.45], top: [0.55, 0.7], bevel: 0.03 })
      .box(1.55, 0.5, 2.2, [0, 0.55, 0.1], { color: p.second, front: [0.4, 0.5], bevel: 0.03 })
      .box(0.8, 0.5, 1.5, [0, 1.35, -0.55], { color: p.main, front: [0.4, 0.3], top: [0.5, 0.6], bevel: 0.03 })
      .box(0.7, 0.3, 1.0, [0, 1.42, 0.75], { color: DARK, top: [0.7, 0.7] })
      .axle(0.3, 3.0, [0, 0.95, 0.1], { color: METAL });
    for (const s of [-1, 1]) {
      // Swept fins that hide the exhaust
      b.box(0.1, 1.15, 1.25, [s * 0.72, 1.7, 1.05], { color: p.main, top: [1, 0.45], lean: 0.5, rot: [0, 0, -s * 0.42], bevel: 0.02 })
        .box(0.5, 0.1, 1.5, [s * 1.05, 1.02, 0.5], { color: p.second, front: [0.5, 1], bevel: 0.02 })
        .box(0.42, 0.34, 0.4, [s * 0.4, 1.0, 1.5], { color: BLACK });
    }
    g.box(0.5, 0.07, 0.1, [0, 1.38, -1.2], { color: 0x58c8b0 }).box(0.24, 0.1, 0.05, [0.4, 1.0, 1.7], { color: 0x5a2410 }).box(0.24, 0.1, 0.05, [-0.4, 1.0, 1.7], { color: 0x5a2410 });
  },
  rys(b, g, p) {
    b.box(1.5, 0.8, 1.7, [0, 0.45, 0.1], { color: DARK })
      .box(2.2, 1.35, 2.7, [0, 1.3, 0.25], { color: p.main, front: [0.66, 0.72], top: [0.82, 0.9] })
      .box(1.15, 0.95, 1.7, [0, 1.45, -1.55], { color: p.main, front: [0.55, 0.5], top: [0.72, 0.8] })
      .box(0.8, 0.35, 1.3, [0, 0.95, -1.5], { color: p.second, front: [0.6, 0.6] })
      .box(0.5, 0.9, 1.5, [0, 2.1, 0.9], { color: p.second, top: [0.5, 0.6], lean: 0.35 })
      .box(0.75, 0.8, 1.0, [1.05, 2.15, 0.25], { color: DARK }).box(0.55, 0.5, 0.9, [-1.0, 2.05, 0.3], { color: p.second })
      .cylinder(0.035, 1.9, [-1.05, 3.1, 0.6], { color: METAL, sides: 5 })
      .axle(0.42, 4.0, [0, 1.35, 0.1], { color: METAL });
    for (const s of [-1, 1]) b.box(0.5, 0.75, 0.5, [s * 0.62, 1.2, 1.7], { color: DARK }).box(0.08, 0.7, 1.4, [s * 1.12, 1.2, 0.1], { color: p.accent, bevel: 0.03 });
    g.box(0.66, 0.36, 0.95, [0, 1.83, -1.55], { color: GLASS, front: [0.55, 0.45], top: [0.65, 0.6], rot: [-0.14, 0, 0] })
      .box(0.36, 0.3, 0.06, [0.62, 1.2, 1.96], { color: 0xff6a20 }).box(0.36, 0.3, 0.06, [-0.62, 1.2, 1.96], { color: 0xff6a20 })
      .box(0.12, 0.08, 0.05, [0.3, 1.2, -2.42], { color: 0xf4f8ff }).box(0.12, 0.08, 0.05, [-0.3, 1.2, -2.42], { color: 0xf4f8ff });
  },
  sakal(b, g, p) {
    b.box(1.5, 0.8, 1.4, [0, 0.45, 0], { color: DARK })
      .box(1.9, 0.8, 1.7, [0, 1.0, 0], { color: p.second, top: [1.3, 1.15] })
      .box(3.2, 1.7, 2.1, [0, 2.05, 0], { color: p.main, front: [0.86, 0.86], top: [0.92, 0.86] })
      .box(1.15, 1.25, 0.6, [0, 1.9, -1.15], { color: p.main, top: [1.12, 0.8], front: [0.82, 0.86] })
      .box(0.75, 0.34, 0.2, [0, 1.38, -1.45], { color: p.accent })
      .box(1.05, 0.85, 1.2, [0, 3.15, -0.5], { color: p.main, front: [0.75, 0.7], top: [0.75, 0.75] })
      .box(0.5, 0.4, 0.9, [0, 3.6, -0.1], { color: p.second, top: [0.7, 0.8] })
      .axle(0.46, 4.4, [0, 2.45, 0], { color: METAL })
      .box(1.05, 1.5, 0.7, [0.72, 2.1, 1.3], { color: DARK, top: [0.8, 0.8] }).box(1.05, 1.5, 0.7, [-0.72, 2.1, 1.3], { color: DARK, top: [0.8, 0.8] })
      .cylinder(0.04, 2.2, [0.95, 4.4, 0.9], { color: METAL, sides: 5 });
    for (const s of [-1, 1]) {
      b.box(0.95, 0.5, 1.5, [s * 1.35, 3.05, 0.05], { color: p.second })
        .box(0.68, 0.85, 0.24, [s * 1.12, 2.1, -1.06], { color: p.second, bevel: 0.08 })
        .box(0.4, 0.12, 0.12, [s * 1.12, 2.62, -1.05], { color: DARK });
      g.box(0.5, 0.36, 0.06, [s * 0.72, 2.45, 1.66], { color: 0xff6a20 }).box(0.16, 0.12, 0.05, [s * 1.12, 1.6, -1.16], { color: 0xf4f8ff });
    }
    g.box(0.74, 0.3, 0.16, [0, 3.2, -1.02], { color: GLASS, rot: [0.2, 0, 0], bevel: 0.05 });
  },
  kondor(b, g, p) {
    b.box(1.9, 0.9, 1.8, [0, 0.5, 0.1], { color: DARK })
      .box(3.3, 1.9, 3.5, [0, 1.95, 0.5], { color: p.main, front: [0.74, 0.8], top: [0.78, 0.82] })
      .box(1.8, 1.5, 2.7, [0, 1.95, -1.9], { color: p.main, front: [0.48, 0.5], top: [0.72, 0.82] })
      .box(1.3, 0.5, 2.2, [0, 1.15, -1.8], { color: p.second, front: [0.6, 0.6] })
      .box(0.9, 0.5, 2.3, [0, 3.05, 0.8], { color: p.second, top: [0.7, 0.8] })
      .axle(0.62, 5.6, [0, 1.85, 0.1], { color: METAL })
      .cylinder(0.05, 2.4, [0.5, 4.3, 1.7], { color: METAL, sides: 5 }).cylinder(0.04, 1.7, [0.75, 4.0, 1.8], { color: METAL, sides: 5 });
    for (const s of [-1, 1]) {
      b.box(1.1, 1.0, 1.8, [s * 1.9, 3.05, 0.4], { color: DARK, top: [0.9, 0.8] })
        .box(0.3, 1.3, 2.4, [s * 1.62, 1.95, 0.5], { color: p.second, bevel: 0.12 })
        .box(0.75, 1.0, 0.8, [s * 0.95, 1.8, 2.45], { color: DARK })
        .box(0.5, 0.14, 1.9, [s * 0.66, 2.55, -1.6], { color: p.accent, rot: [0.1, s * 0.13, 0] });
      g.box(0.5, 0.6, 0.06, [s * 0.95, 1.8, 2.86], { color: 0xff6a20 }).box(0.2, 0.13, 0.05, [s * 0.42, 1.45, -3.2], { color: 0xf4f8ff });
    }
    g.box(1.0, 0.5, 1.35, [0, 2.6, -2.15], { color: GLASS, front: [0.5, 0.35], top: [0.6, 0.6], rot: [-0.17, 0, 0] });
  },
  kolos(b, g, p) {
    b.box(2.2, 1.0, 2.0, [0, 0.55, 0], { color: DARK })
      .box(2.9, 1.1, 2.4, [0, 1.35, 0], { color: p.second, top: [1.25, 1.1] })
      .box(4.7, 2.5, 3.0, [0, 2.95, 0.1], { color: p.main, front: [0.88, 0.86], top: [0.86, 0.8] })
      .box(1.7, 1.9, 0.8, [0, 2.6, -1.6], { color: p.main, top: [1.15, 0.8], front: [0.84, 0.9] })
      .box(1.25, 1.05, 1.5, [0, 4.55, -0.75], { color: p.main, front: [0.78, 0.74], top: [0.74, 0.74] })
      .box(0.36, 0.55, 1.3, [0, 5.15, -0.4], { color: p.accent, top: [0.6, 0.8] })
      .axle(0.75, 6.2, [0, 3.15, 0], { color: METAL })
      .box(3.2, 2.1, 1.0, [0, 3.0, 1.9], { color: DARK, top: [0.8, 0.8] })
      .cylinder(0.06, 2.8, [-1.4, 6.1, 1.4], { color: METAL, sides: 5 });
    for (const s of [-1, 1]) {
      b.box(1.7, 1.0, 2.3, [s * 1.95, 4.15, 0.1], { color: p.second, top: [0.88, 0.84] })
        .box(1.05, 1.35, 0.3, [s * 1.6, 2.9, -1.45], { color: p.second, bevel: 0.1 })
        .box(0.7, 0.16, 0.16, [s * 1.6, 3.7, -1.45], { color: p.accent })
        .cylinder(0.3, 1.1, [s * 0.95, 4.4, 1.9], { color: METAL });
      g.box(0.8, 0.5, 0.06, [s * 0.85, 3.4, 2.42], { color: 0xff6a20 }).box(0.24, 0.16, 0.05, [s * 1.6, 2.35, -1.6], { color: 0xf4f8ff });
    }
    g.box(0.9, 0.32, 0.2, [0, 4.62, -1.43], { color: GLASS, rot: [0.2, 0, 0], bevel: 0.06 }).box(0.14, 0.08, 0.06, [0.42, 4.2, -1.42], { color: RED });
  },
};

const ARM: Record<string, Arm> = {
  lelek(b, s, p) {
    b.box(0.35, 0.5, 0.6, [s * 1.25, 0.95, 0.1], { color: DARK }).box(0.55, 0.62, 1.8, [s * 1.6, 0.78, -0.05], { color: p.main, front: [0.5, 0.5], top: [0.6, 0.8], bevel: 0.03 })
      .box(0.5, 0.08, 1.3, [s * 1.62, 1.12, 0.05], { color: p.second, front: [0.5, 1], bevel: 0.02 });
  },
  rys(b, s, p) {
    b.box(0.5, 0.7, 0.8, [s * 1.6, 1.35, 0.1], { color: DARK }).box(0.75, 0.95, 2.1, [s * 2.0, 1.05, -0.15], { color: p.main, front: [0.78, 0.8], top: [0.85, 0.9] })
      .box(0.14, 0.6, 1.4, [s * 2.4, 1.05, -0.1], { color: p.second });
  },
  sakal(b, s, p) {
    b.box(0.95, 1.05, 1.4, [s * 2.25, 2.6, 0], { color: p.main, top: [0.8, 0.8] }).box(0.2, 0.75, 1.1, [s * 2.75, 2.6, 0], { color: p.accent, bevel: 0.08 })
      .box(0.6, 1.3, 0.7, [s * 2.45, 1.7, 0.05], { color: DARK }).axle(0.4, 0.9, [s * 2.5, 1.05, 0.05], { color: METAL })
      .box(0.86, 1.25, 2.0, [s * 2.5, 0.72, -0.5], { color: p.main, front: [0.84, 0.86] }).box(0.16, 0.8, 1.4, [s * 2.97, 0.75, -0.45], { color: p.second });
  },
  kondor(b, s, p) {
    b.box(0.9, 1.0, 1.2, [s * 2.55, 1.85, 0.1], { color: DARK }).box(1.15, 1.6, 2.9, [s * 3.1, 0.95, -0.35], { color: p.main, front: [0.8, 0.8], top: [0.8, 0.86] })
      .box(0.2, 1.05, 2.0, [s * 3.7, 0.95, -0.3], { color: p.second }).box(0.7, 0.2, 1.7, [s * 3.1, 1.8, -0.2], { color: p.accent });
  },
  kolos(b, s, p) {
    b.box(1.5, 1.5, 2.0, [s * 3.2, 3.45, 0], { color: p.main, top: [0.78, 0.78] }).box(0.26, 1.1, 1.5, [s * 3.98, 3.4, 0], { color: p.accent, bevel: 0.1 })
      .box(0.95, 1.7, 1.05, [s * 3.45, 2.15, 0.05], { color: DARK }).axle(0.6, 1.3, [s * 3.55, 1.25, 0.05], { color: METAL })
      .box(1.35, 1.75, 2.7, [s * 3.6, 0.62, -0.5], { color: p.main, front: [0.86, 0.86] }).box(0.22, 1.2, 2.0, [s * 4.32, 0.65, -0.45], { color: p.second });
  },
};

function weaponShape(b: ShapeBuilder, g: ShapeBuilder, w: WeaponSpec, at: { x: number; y: number; z: number }, p: Paint): void {
  const length = barrelLength(w);
  const k = 0.75 + w.size * 0.25;
  const { x, y, z } = at;
  if (w.shot === 'blade') {
    b.box(0.62, 0.62, 1.1, [x, y, z + 0.1], { color: p.second }).box(0.34, 0.86, 0.36, [x, y, z - 0.6], { color: DARK }).barrel(0.16, 0.7, [x, y, z - 0.5], { color: METAL });
    g.box(0.1, 0.5, 5.2, [x, y, z - 3.6], { color: 0x58d0ff, top: [1, 0.96], bevel: 0.03 }).box(0.05, 0.22, 5.6, [x, y, z - 3.75], { color: 0xffffff, bevel: 0.02 });
    b.box(0.13, 0.13, 4.6, [x, y - 0.3, z - 3], { color: METAL, bevel: 0.03 });
    return;
  }
  if (w.shot === 'saw') {
    b.box(0.8, 0.9, 1.4, [x, y, z], { color: p.second }).box(0.5, 0.36, 0.6, [x, y + 0.6, z - 0.2], { color: 0xd8a020 }).barrel(0.09, 0.9, [x + 0.3, y + 0.5, z + 0.5], { color: BLACK });
    b.box(0.16, 0.78, 4.2, [x, y, z - 2.7], { color: METAL, bevel: 0.05 }).axle(0.46, 0.18, [x, y, z - 4.7], { color: METAL });
    // Teeth all around the bar
    for (let i = 0; i < 9; i++) for (const s of [-1, 1]) b.box(0.24, 0.24, 0.26, [x, y + s * 0.47, z - 0.95 - i * 0.44], { color: i % 2 ? 0xc8c8c0 : BLACK, rot: [0.7, 0, 0], bevel: 0.02 });
    return;
  }
  if (w.shot === 'hammer') {
    b.box(0.7, 0.7, 1.2, [x, y, z], { color: p.second }).barrel(0.2, 3, [x, y, z - 0.4], { color: METAL }).box(1.5, 2.3, 1.5, [x, y, z - 3.7], { color: DARK, bevel: 0.16 })
      .box(1.6, 0.34, 1.6, [x, y + 0.7, z - 3.7], { color: p.accent, bevel: 0.06 }).box(1.6, 0.34, 1.6, [x, y - 0.7, z - 3.7], { color: p.accent, bevel: 0.06 }).box(1.2, 1.9, 0.4, [x, y, z - 4.6], { color: METAL, bevel: 0.1 });
    g.box(1.54, 0.12, 1.54, [x, y, z - 3.7], { color: 0xff8030 });
    return;
  }
  if (w.shot === 'prism') {
    b.box(0.9, 0.7, 1.4, [x, y, z + 0.1], { color: p.main }).box(1.2, 0.5, 0.7, [x, y, z - length * 0.7], { color: DARK }).barrel(0.2, length * 0.7, [x, y, z], { color: METAL });
    [0xff4040, 0xffc040, 0x50ff60, 0x40b0ff, 0xb060ff].forEach((color, i) => g.box(0.17, 0.28, 0.06, [x + (i - 2) * 0.21, y, z - length * 0.7 - 0.37], { color }));
    return;
  }
  if (w.shot === 'flame') {
    b.box(0.5, 0.5, 1.1, [x, y, z + 0.1], { color: p.second }).axle(0.3, 0.9, [x, y - 0.42, z + 0.1], { color: 0xb04a30 }).barrel(0.15, length, [x, y, z], { color: METAL }).barrel(0.27, 0.4, [x, y, z - length + 0.3], { color: DARK });
    g.barrel(0.06, 0.1, [x, y - 0.2, z - length], { color: 0xffa040, sides: 6 });
    return;
  }
  if (w.shot === 'lance') {
    for (const s of [-1, 1]) b.box(0.18, 0.6, length * 1.5, [x + s * 0.26, y, z - length * 0.75], { color: METAL, top: [1, 1] });
    b.box(0.9, 0.9, 1.5, [x, y, z + 0.1], { color: p.main });
    for (let i = 0; i < 4; i++) b.box(0.86, 0.86, 0.2, [x, y, z - length * (0.25 + i * 0.32)], { color: DARK });
    g.box(0.14, 0.16, length * 1.35, [x, y, z - length * 0.75], { color: 0x90e0ff });
    return;
  }
  if (w.shot === 'mortar') {
    // Three stubby tubes that point upwards
    b.box(1.5, 0.5, 1.4, [x, y - 0.1, z], { color: p.main, bevel: 0.08 });
    for (const i of [-1, 0, 1]) b.cylinder(0.21, 1.5, [x + i * 0.48, y + 0.65, z - 0.45], { color: METAL, sides: 10, rot: [-0.65, 0, 0] });
    return;
  }
  if (w.type === 'missile') {
    const cols = w.salvo >= 20 ? 5 : w.salvo >= 10 ? 5 : 3;
    const rows = Math.ceil(w.salvo / cols);
    const r = 0.14;
    const [sx, sy] = [cols * r * 2.3 + 0.24, rows * r * 2.3 + 0.24];
    b.box(sx, sy, length + 0.9, [x, y, z - length / 2 + 0.45], { color: p.main, bevel: 0.07 })
      .box(sx + 0.1, 0.12, length * 0.8, [x, y + sy / 2, z - length / 2 + 0.3], { color: p.second });
    for (let i = 0; i < w.salvo; i++) {
      const cx = x + ((i % cols) - (cols - 1) / 2) * r * 2.3;
      const cy = y + (Math.floor(i / cols) - (rows - 1) / 2) * r * 2.3;
      b.barrel(r, 0.05, [cx, cy, z - length + 0.01], { color: BLACK, sides: 8 }).barrel(r * 0.55, 0.05, [cx, cy, z - length - 0.02], { color: 0xb04a30, sides: 6, cone: 0.4 });
    }
    return;
  }
  if (w.shot === 'arc') {
    b.box(0.5, 0.5, 1, [x, y, z + 0.1], { color: p.second }).barrel(0.12, length, [x, y, z], { color: METAL });
    for (let i = 0; i < 4; i++) b.barrel(0.34 - i * 0.04, 0.1, [x, y, z - length * (0.25 + i * 0.18)], { color: 0xa06a38 });
    g.barrel(0.17, 0.3, [x, y, z - length], { color: 0x80c0ff, sides: 8 });
    return;
  }
  if (w.type === 'energy') {
    b.box(0.42 * k, 0.42 * k, 0.9 * k, [x, y, z + 0.1], { color: p.second })
      .barrel(0.15 * k, length, [x, y, z], { color: METAL })
      .barrel(0.21 * k, 0.28, [x, y, z - length * 0.35], { color: DARK }).barrel(0.21 * k, 0.28, [x, y, z - length * 0.62], { color: DARK })
      .barrel(0.2 * k, 0.24, [x, y, z - length + 0.24], { color: DARK });
    g.barrel(0.12 * k, 0.04, [x, y, z - length], { color: w.shot === 'plasma' ? 0x90d0ff : beamColor(w), sides: 10 });
    return;
  }
  b.box(0.56 * k, 0.56 * k, 1.2 * k, [x, y, z + 0.1], { color: p.second });
  if (w.shot === 'bullet') {
    for (let i = 0; i < 5; i++) b.barrel(0.05, length, [x + Math.cos(i * 1.2566) * 0.12, y + Math.sin(i * 1.2566) * 0.12, z], { color: METAL, sides: 6 });
    b.barrel(0.2, 0.14, [x, y, z - length * 0.7], { color: DARK });
  } else if (w.shot === 'scatter') {
    for (const [i, j] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) b.barrel(0.16, length * 0.75, [x + i * 0.17, y + j * 0.17, z], { color: METAL, sides: 8 });
    b.box(0.8, 0.8, 0.3, [x, y, z - length * 0.4], { color: DARK });
  } else if (w.quiet) {
    // A long thin barrel with a fat silencer
    b.barrel(0.1, length * 1.1, [x, y, z], { color: METAL }).barrel(0.2, length * 0.75, [x, y, z - length * 0.95], { color: DARK, sides: 12 }).box(0.16, 0.2, 0.7, [x, y + 0.42, z - 0.1], { color: DARK });
  } else if (w.range > 1000) {
    // Sniper cannon: a very long thin barrel with a brake and a sight
    b.barrel(0.14, length * 1.55, [x, y, z], { color: METAL }).barrel(0.27, 0.6, [x, y, z - length * 1.5], { color: DARK }).barrel(0.24, length * 0.5, [x, y, z], { color: DARK })
      .box(0.22, 0.26, 0.9, [x, y + 0.5, z - 0.2], { color: DARK });
    g.barrel(0.09, 0.04, [x, y + 0.5, z - 0.68], { color: 0xff4030, sides: 8 });
  } else if (w.shot === 'slug') {
    b.box(0.13, 0.46, length, [x - 0.17, y, z - length / 2], { color: METAL }).box(0.13, 0.46, length, [x + 0.17, y, z - length / 2], { color: METAL });
    g.box(0.1, 0.12, length * 0.8, [x, y, z - length * 0.45], { color: 0x5090ff });
  } else {
    b.barrel(0.17 * k, length, [x, y, z], { color: METAL }).barrel(0.25 * k, length * 0.42, [x, y, z], { color: DARK })
      .barrel(0.24 * k, 0.4, [x, y, z - length + 0.4], { color: DARK });
  }
}

const cache = new Map<string, MechParts>();

export function mechParts(c: Chassis, l: Loadout, p: Paint): MechParts {
  const key = [c.id, p.main, p.second, ...c.hardpoints.map((h) => l.weapons[h.id] ?? '-')].join('|');
  const known = cache.get(key);
  if (known) return known;
  // The hangar creates many variants; the oldest are dropped.
  if (cache.size > 24) {
    const [oldest, parts] = cache.entries().next().value!;
    Object.values(parts).forEach((g) => g.dispose());
    cache.delete(oldest);
  }
  const torso = new ShapeBuilder();
  const armL = new ShapeBuilder();
  const armR = new ShapeBuilder();
  const glow = new ShapeBuilder();
  TORSO[c.id]!(torso, glow, p);
  ARM[c.id]!(armL, -1, p);
  ARM[c.id]!(armR, 1, p);
  for (const h of c.hardpoints) {
    const w = l.weapons[h.id];
    if (w) weaponShape(h.section === 'la' ? armL : h.section === 'ra' ? armR : torso, h.section === 'la' || h.section === 'ra' ? new ShapeBuilder() : glow, WEAPONS[w], h.at, p);
  }
  const parts = { ...legs(c, p), torso: torso.build(), armL: armL.build(), armR: armR.build(), glow: glow.build() };
  cache.set(key, parts);
  return parts;
}

export interface VehicleParts {
  hull: BufferGeometry;
  head: BufferGeometry;
  glow: BufferGeometry;
  rotor?: BufferGeometry;
}
const vehicles = new Map<string, VehicleParts>();

export function vehicleParts(c: Chassis, p: Paint): VehicleParts {
  const key = `${c.id}|${p.main}`;
  const known = vehicles.get(key);
  if (known) return known;
  const hull = new ShapeBuilder();
  const head = new ShapeBuilder();
  const glow = new ShapeBuilder();
  let rotor: BufferGeometry | undefined;
  if (c.id === 'truck') {
    hull.box(2.9, 0.6, 7.6, [0, 1.25, 0], { color: DARK }).box(2.9, 1.7, 2, [0, 2.1, -2.8], { color: p.main, front: [0.9, 0.7], top: [0.9, 0.8] }).box(2.7, 0.7, 4.8, [0, 1.75, 1.2], { color: p.second });
    for (const s of [-1, 1]) {
      for (const z of [-2.7, -0.2, 1.4, 3]) hull.axle(0.72, 0.6, [s * 1.4, 0.72, z], { color: BLACK, sides: 14 }).axle(0.34, 0.66, [s * 1.4, 0.72, z], { color: METAL, sides: 8 });
      glow.box(0.3, 0.16, 0.05, [s * 1.0, 1.5, -3.85], { color: 0xf4f8ff });
    }
    glow.box(2.1, 0.5, 0.08, [0, 2.5, -3.66], { color: 0x6a5030, rot: [0.25, 0, 0] });
    head.box(1.6, 0.5, 1.6, [0, 0.35, 0.4], { color: METAL }).box(2.3, 1.3, 3.2, [0, 1.0, 0.7], { color: p.main, bevel: 0.1 });
  } else if (c.id === 'scout') {
    hull.box(2.1, 0.8, 4.2, [0, 0.95, 0], { color: p.main, front: [0.8, 0.45], top: [0.8, 0.8] }).box(1.5, 0.5, 1.7, [0, 1.45, 0.4], { color: p.second, front: [0.8, 0.6], top: [0.75, 0.7] }).cylinder(0.03, 2, [0.7, 2.3, 1.6], { color: METAL, sides: 5 });
    for (const s of [-1, 1]) {
      for (const z of [-1.35, 1.35]) hull.axle(0.62, 0.5, [s * 1.12, 0.62, z], { color: BLACK, sides: 14 }).axle(0.28, 0.56, [s * 1.12, 0.62, z], { color: METAL, sides: 8 });
      glow.box(0.24, 0.14, 0.05, [s * 0.65, 1.0, -2.1], { color: 0xf4f8ff });
    }
    head.cylinder(0.55, 0.3, [0, 0.1, 0], { color: METAL }).box(0.9, 0.55, 0.9, [0, 0.4, 0.1], { color: p.main, front: [0.7, 0.8] });
  } else if (c.id === 'heli') {
    hull.box(1.9, 1.9, 5, [0, 1.9, -0.2], { color: p.main, front: [0.62, 0.55], top: [0.7, 0.86], bevel: 0.25 }).box(1.4, 1.2, 1.9, [0, 1.75, -3.1], { color: p.second, front: [0.45, 0.4], top: [0.6, 0.7], bevel: 0.15 })
      .box(0.7, 0.8, 5.6, [0, 2.3, 4.6], { color: p.main, front: [1.5, 1.5], bevel: 0.12 }).box(0.22, 2.2, 1.3, [0, 3.3, 7.1], { color: p.second, top: [1, 0.55], lean: 0.5 }).box(2.6, 0.14, 0.9, [0, 2.4, 6.5], { color: p.second })
      .box(4.6, 0.2, 1.1, [0, 1.7, 0.3], { color: p.second, bevel: 0.05 }).cylinder(0.42, 1.9, [0.75, 2.9, 0.6], { color: DARK, rot: [Math.PI / 2, 0, 0], sides: 10 }).cylinder(0.42, 1.9, [-0.75, 2.9, 0.6], { color: DARK, rot: [Math.PI / 2, 0, 0], sides: 10 })
      .cylinder(0.22, 0.9, [0, 3.2, 0], { color: METAL, sides: 8 }).axle(0.95, 0.08, [0.28, 3.4, 7.4], { color: BLACK, sides: 14 });
    glow.box(1.0, 0.45, 0.9, [0, 0.62, -2.9], { color: 0x5a4a28, front: [0.5, 0.4], top: [0.6, 0.6] }).box(0.2, 0.2, 0.2, [0, 0.9, 7.6], { color: RED });
    head.cylinder(0.4, 0.4, [0, -0.5, -2.2], { color: METAL, sides: 10 });
    rotor = new ShapeBuilder().box(12.6, 0.07, 0.42, [0, 0, 0], { color: BLACK }).box(0.42, 0.07, 12.6, [0, 0, 0], { color: BLACK }).cylinder(0.45, 0.25, [0, 0, 0], { color: METAL, sides: 8 }).build();
  } else if (c.id === 'flak') {
    hull.box(6.4, 1.4, 6.4, [0, 0.5, 0], { color: 0x6a675f, top: [0.86, 0.86], bevel: 0.2 }).cylinder(1.9, 3, [0, 2.6, 0], { color: p.second, sides: 8, cone: 0.85 }).cylinder(2.1, 0.4, [0, 4.1, 0], { color: METAL, sides: 18 });
    for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) hull.box(1, 1.7, 1, [x * 2.5, 1.2, z * 2.5], { color: p.main, top: [0.6, 0.6] });
    head.box(1.7, 1.9, 2.3, [0, 1.1, 0.3], { color: p.main, top: [0.8, 0.8], front: [0.8, 0.9] }).box(0.5, 1.1, 1.9, [-1.15, 1.2, 0], { color: p.second }).box(0.5, 1.1, 1.9, [1.15, 1.2, 0], { color: p.second })
      .cylinder(0.85, 0.3, [0, 1.7, 1.75], { color: 0xb8bab4, rot: [1.2, 0, 0], sides: 16, cone: 0.5 }).box(0.4, 0.6, 0.6, [0, 2.2, 0.2], { color: DARK });
  } else if (c.kind === 'tank') {
    hull.box(3.3, 0.95, 6.2, [0, 1.15, 0], { color: p.main, front: [0.86, 0.6], top: [0.86, 0.9] }).box(2.4, 0.5, 5.4, [0, 0.6, 0], { color: DARK });
    for (const s of [-1, 1]) {
      hull.box(0.85, 1.05, 6.4, [s * 1.75, 0.62, 0], { color: BLACK, bevel: 0.32 }).box(1.0, 0.16, 6.2, [s * 1.8, 1.24, 0], { color: p.second });
      for (let i = -2; i <= 2; i++) hull.axle(0.4, 0.96, [s * 1.77, 0.45, i * 1.15], { color: METAL });
      glow.box(0.24, 0.14, 0.05, [s * 1.0, 1.1, -3.08], { color: 0xf4f8ff });
    }
    head.box(2.3, 0.95, 2.7, [0, 0.55, 0.2], { color: p.main, front: [0.7, 0.75], top: [0.78, 0.8] }).box(0.7, 0.3, 0.7, [-0.5, 1.15, 0.5], { color: p.second });
  } else {
    hull.cylinder(2.5, 1.2, [0, 0.6, 0], { color: 0x6a675f, sides: 8, cone: 0.86 }).cylinder(1.25, 4.6, [0, 3.2, 0], { color: p.second, sides: 8, cone: 0.8 })
      .cylinder(1.7, 0.5, [0, 5.6, 0], { color: METAL, sides: 16 });
    for (let i = 0; i < 4; i++) hull.box(0.4, 3.2, 1.1, [Math.sin(i * 1.571) * 1.35, 2.2, Math.cos(i * 1.571) * 1.35], { color: p.main, rot: [0, i * 1.571, 0], top: [1, 0.3] });
    head.box(2.0, 1.7, 2.6, [0, 1.05, 0.2], { color: p.main, front: [0.76, 0.8], top: [0.8, 0.8] }).box(0.3, 1.1, 1.9, [1.4, 1.1, 0], { color: p.second }).box(0.3, 1.1, 1.9, [-1.5, 1.1, 0], { color: p.second });
  }
  const weapons = VEHICLE_WEAPONS[c.id as VehicleId];
  c.hardpoints.forEach((h, i) => weaponShape(head, glow, WEAPONS[weapons[i]!], h.at, p));
  if (c.kind === 'turret') glow.box(0.5, 0.16, 0.05, [0, 1.6, -1.1], { color: RED });
  const parts: VehicleParts = { hull: hull.build(), head: head.build(), glow: glow.build(), ...(rotor && { rotor }) };
  vehicles.set(key, parts);
  return parts;
}
