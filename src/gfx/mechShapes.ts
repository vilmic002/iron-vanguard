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
  lelek: { spread: 0.92, thigh: 1.9, shin: 2.0, ankle: 0.42, bulk: 0.68 },
  rys: { spread: 1.2, thigh: 2.25, shin: 2.45, ankle: 0.5, bulk: 0.95 },
  sakal: { spread: 1.42, thigh: 2.45, shin: 2.5, ankle: 0.55, bulk: 1.15 },
  kondor: { spread: 1.85, thigh: 2.9, shin: 3.05, ankle: 0.62, bulk: 1.45 },
  kolos: { spread: 2.05, thigh: 2.95, shin: 3, ankle: 0.7, bulk: 1.65 },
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

/** Rows of slats in front of or behind a dark opening. */
function vent(b: ShapeBuilder, x: number, y: number, z: number, w: number, h: number, back = false): void {
  b.box(w, h, 0.16, [x, y, z], { color: BLACK, bevel: 0.03 });
  const n = Math.max(2, Math.round(h / 0.2));
  for (let i = 0; i < n; i++) b.box(w * 0.92, 0.07, 0.14, [x, y - h / 2 + ((i + 0.5) * h) / n, z + (back ? 0.06 : -0.06)], { color: METAL, rot: [back ? -0.5 : 0.5, 0, 0], bevel: 0.015 });
}

function legs(c: Chassis, p: Paint): Pick<MechParts, 'hips' | 'thigh' | 'shin' | 'foot'> {
  const l = LEGS[c.id]!;
  const k = l.bulk;
  const reverse = c.legs === 'reverse';
  const [T, S] = [l.thigh, l.shin];
  const hips = new ShapeBuilder()
    .box(l.spread * 1.7, 0.7 * k, 1.1 * k, [0, 0, 0], { color: DARK })
    .hull(1.0 * k, [[-0.95 * k, 0.3 * k], [-0.7 * k, 0.55 * k], [0.8 * k, 0.5 * k], [0.9 * k, -0.2 * k], [0.1 * k, -0.85 * k], [-0.6 * k, -0.7 * k]], 0, { color: p.main, nose: 0.75 })
    .hull(0.6 * k, [[-1.06 * k, 0.25 * k], [-0.6 * k, 0.4 * k], [-0.3 * k, -0.95 * k], [-0.72 * k, -0.85 * k]], 0, { color: p.second })
    .axle(0.46 * k, l.spread * 2 + 0.7 * k, [0, 0, 0], { color: METAL, sides: 16 })
    .cylinder(0.78 * k, 0.5, [0, 0.5 * k, 0], { color: DARK, sides: 18 }).cylinder(0.62 * k, 0.8, [0, 0.55 * k, 0], { color: METAL, sides: 18 });
  for (const s of [-1, 1]) {
    // Plates that hang over the hip joints
    hips.hull(0.26 * k, [[-0.7 * k, 0.25 * k], [-0.3 * k, 0.75 * k], [0.45 * k, 0.72 * k], [0.72 * k, 0.1 * k], [0.4 * k, -0.62 * k], [-0.4 * k, -0.62 * k]], s * (l.spread + 0.66 * k), { color: p.main })
      .axle(0.2 * k, 0.12 * k, [s * (l.spread + 0.82 * k), 0.05 * k, 0], { color: METAL, sides: 10 });
  }

  const thigh = new ShapeBuilder();
  const shin = new ShapeBuilder();
  const foot = new ShapeBuilder();
  const h = l.ankle;
  const pistons = (b: ShapeBuilder, x: number, z: number, from: number, length: number) => {
    for (const s of [-1, 1]) b.cylinder(0.13 * k, length * 0.6, [s * x, from - length * 0.3, z], { color: DARK, sides: 8 }).cylinder(0.075 * k, length, [s * x, from - length / 2, z], { color: 0xa8acae, sides: 8 });
  };
  if (reverse) {
    thigh
      .hull(0.82 * k, [[-0.5 * k, 0.3 * k], [0.4 * k, 0.35 * k], [0.68 * k, -T * 0.2], [0.5 * k, -T], [-0.3 * k, -T], [-0.72 * k, -T * 0.38]], 0, { color: p.main, base: 0.86 })
      .hull(1.02 * k, [[-0.42 * k, -T * 0.12], [0.3 * k, -T * 0.08], [0.4 * k, -T * 0.6], [-0.05 * k, -T * 0.78], [-0.5 * k, -T * 0.45]], 0, { color: p.second, bevel: 0.08 });
    pistons(thigh, 0.26 * k, -0.62 * k, -T * 0.32, T * 0.62);
    shin
      .hull(0.78 * k, [[-0.42 * k, 0.32 * k], [0.4 * k, 0.4 * k], [0.62 * k, -S * 0.22], [0.26 * k, -S * 0.97], [-0.26 * k, -S * 0.97], [-0.56 * k, -S * 0.3]], 0, { color: p.main, base: 0.7 })
      .hull(0.62 * k, [[-0.62 * k, -S * 0.02], [-0.3 * k, -S * 0.02], [-0.2 * k, -S * 0.78], [-0.4 * k, -S * 0.78], [-0.76 * k, -S * 0.34]], 0, { color: p.second, base: 0.7 })
      .hull(0.94 * k, [[-0.2 * k, -S * 0.12], [0.3 * k, -S * 0.1], [0.32 * k, -S * 0.42], [-0.16 * k, -S * 0.5]], 0, { color: p.accent, bevel: 0.05 });
    pistons(shin, 0.18 * k, 0.55 * k, -S * 0.24, S * 0.66);
    foot.hull(0.9 * k, [[-0.5 * k, -h * 0.2], [0.1 * k, h * 0.35], [0.5 * k, -h * 0.1], [0.62 * k, -h * 0.85], [-0.6 * k, -h * 0.85]], 0, { color: DARK });
    for (const s of [-1, 1]) {
      foot.hull(0.54 * k, [[0.35 * k, -h * 0.15], [0.35 * k, -h], [-1.55 * k, -h], [-1.62 * k, -h * 0.72], [-0.7 * k, h * 0.05]], s * 0.34 * k, { color: p.main, nose: 0.62, yaw: -s * 0.2 })
        .hull(0.3 * k, [[-1.2 * k, -h * 0.95], [-1.3 * k, -h * 0.5], [-1.82 * k, -h * 0.85], [-1.82 * k, -h]], s * 0.38 * k, { color: METAL, nose: 0.6, yaw: -s * 0.2 });
    }
    foot.hull(0.5 * k, [[0.3 * k, -h * 0.1], [1.05 * k, -h * 0.55], [1.3 * k, -h], [0.3 * k, -h]], 0, { color: p.second, tail: 0.7 });
  } else {
    thigh
      .hull(0.92 * k, [[-0.45 * k, 0.32 * k], [0.45 * k, 0.32 * k], [0.62 * k, -T * 0.3], [0.45 * k, -T], [-0.45 * k, -T], [-0.7 * k, -T * 0.3]], 0, { color: p.main, base: 0.82 })
      .hull(0.6 * k, [[-0.78 * k, -T * 0.12], [-0.45 * k, -T * 0.05], [-0.4 * k, -T * 0.72], [-0.68 * k, -T * 0.66], [-0.86 * k, -T * 0.3]], 0, { color: p.second })
      .hull(1.08 * k, [[-0.3 * k, -T * 0.16], [0.32 * k, -T * 0.14], [0.36 * k, -T * 0.55], [-0.26 * k, -T * 0.62]], 0, { color: p.second, bevel: 0.07 });
    pistons(thigh, 0.24 * k, 0.6 * k, -T * 0.28, T * 0.68);
    shin
      .hull(1.02 * k, [[-0.36 * k, 0.1 * k], [0.36 * k, 0.1 * k], [0.78 * k, -S * 0.3], [0.7 * k, -S * 0.9], [-0.56 * k, -S * 0.94], [-0.74 * k, -S * 0.42]], 0, { color: p.main, crown: 0.76, base: 1.08 })
      .hull(0.66 * k, [[-0.76 * k, -S * 0.2], [-0.5 * k, -S * 0.12], [-0.45 * k, -S * 0.86], [-0.72 * k, -S * 0.88], [-0.92 * k, -S * 0.46]], 0, { color: p.second, crown: 0.8 })
      // Knee guard
      .hull(0.74 * k, [[-0.5 * k, 0.5 * k], [-0.2 * k, 0.42 * k], [-0.3 * k, -0.5 * k], [-0.66 * k, -0.52 * k], [-0.86 * k, 0.02 * k]], 0, { color: p.accent, crown: 0.7, base: 0.8 })
      .hull(1.2 * k, [[-0.1 * k, -S * 0.42], [0.5 * k, -S * 0.36], [0.5 * k, -S * 0.78], [-0.1 * k, -S * 0.82]], 0, { color: p.second, bevel: 0.06 });
    vent(shin, 0, -S * 0.5, 0.78 * k, 0.55 * k, S * 0.3, true);
    foot
      .hull(1.32 * k, [[1.0 * k, -h * 0.5], [1.05 * k, -h], [-1.35 * k, -h], [-1.42 * k, -h * 0.62], [-0.55 * k, h * 0.2], [0.45 * k, h * 0.3]], 0, { color: p.main, nose: 1.06, tail: 0.8, crown: 0.7 });
    for (const s of [-1, 0, 1]) foot.hull(0.4 * k, [[-1.1 * k, -h * 0.35], [-1.1 * k, -h], [-1.78 * k, -h], [-1.8 * k, -h * 0.72], [-1.4 * k, -h * 0.35]], s * 0.45 * k, { color: s ? p.second : METAL, nose: 0.8 });
  }
  thigh.axle(0.5 * k, 0.94 * k, [0, -T, 0], { color: METAL, sides: 16 }).axle(0.34 * k, 1.12 * k, [0, -T, 0], { color: DARK, sides: 12 }).axle(0.14 * k, 1.2 * k, [0, -T, 0], { color: 0xa8acae, sides: 8 });
  shin.axle(0.36 * k, 0.92 * k, [0, -S, 0], { color: METAL });
  return { hips: hips.build(), thigh: thigh.build(), shin: shin.build(), foot: foot.build() };
}

type Torso = (b: ShapeBuilder, g: ShapeBuilder, p: Paint) => void;
type Arm = (b: ShapeBuilder, side: number, p: Paint) => void;
const GLASS = 0xd07a1c;
const RED = 0xff3020;

const EXHAUST = 0xff6a20;
const LAMP = 0xf4f8ff;

const TORSO: Record<string, Torso> = {
  // An arrowhead of flat facets like a stealth aircraft, no lamps, a hooded slit instead of a canopy
  lelek(b, g, p) {
    b.box(1.1, 0.55, 1.2, [0, 0.35, 0.1], { color: DARK })
      .hull(2.1, [[-2.15, 0.78], [-0.9, 1.35], [0.35, 1.62], [1.45, 1.3], [1.6, 0.8], [0.5, 0.42], [-1.2, 0.5]], 0, { color: p.main, nose: 0.2, tail: 0.95, crown: 0.62, bevel: 0.03 })
      .hull(0.72, [[-1.75, 1.1], [-1.05, 1.5], [-0.1, 1.75], [0.9, 1.6], [0.9, 1.2]], 0, { color: p.second, nose: 0.35, crown: 0.7, bevel: 0.03 })
      .hull(1.3, [[-1.5, 0.62], [-0.8, 0.25], [0.5, 0.2], [0.6, 0.6]], 0, { color: p.second, nose: 0.4, bevel: 0.03 })
      .axle(0.26, 3.0, [0, 0.95, 0.1], { color: METAL });
    for (const s of [-1, 1]) {
      // Swept fins that hide the exhaust, and stub wings above the arms
      b.box(0.1, 1.25, 1.3, [s * 0.78, 1.85, 1.0], { color: p.main, top: [1, 0.4], lean: 0.6, rot: [0, 0, -s * 0.5], bevel: 0.02 })
        .hull(0.8, [[-0.9, 1.02], [0.9, 1.2], [1.1, 1.08], [-0.6, 0.95]], s * 1.15, { color: p.second, nose: 0.4, bevel: 0.02 });
      vent(b, s * 0.42, 0.98, 1.56, 0.5, 0.34, true);
      g.box(0.3, 0.08, 0.05, [s * 0.42, 0.98, 1.68], { color: 0x5a2410 });
    }
    g.box(0.44, 0.07, 0.1, [0, 1.33, -1.42], { color: 0x58c8b0 });
  },
  // A bird of prey: long nose with a glazed canopy, intakes at the sides, tail fins
  rys(b, g, p) {
    b.box(1.5, 0.7, 1.7, [0, 0.45, 0.1], { color: DARK })
      .hull(2.1, [[-2.65, 1.0], [-2.5, 1.32], [-1.2, 1.92], [0.4, 2.3], [1.6, 2.0], [1.9, 1.25], [0.9, 0.6], [-1.4, 0.66]], 0, { color: p.main, nose: 0.36, tail: 0.86, crown: 0.72 })
      .hull(0.86, [[-2.4, 0.95], [-1.3, 0.78], [0.2, 0.4], [-1.2, 0.36]], 0, { color: p.second, nose: 0.6 })
      .hull(0.5, [[-0.1, 2.15], [0.4, 2.62], [1.5, 2.45], [1.9, 1.7]], 0, { color: p.second, crown: 0.6 })
      .cylinder(0.035, 1.7, [-0.95, 3.2, 0.8], { color: METAL, sides: 5 })
      .axle(0.42, 3.6, [0, 1.35, 0.1], { color: METAL })
      // Mounting of the launcher on one side, sensors on the other
      .box(0.5, 0.75, 0.8, [1.05, 2.05, 0.15], { color: DARK, top: [0.8, 0.8] })
      .hull(0.5, [[-0.75, 2.2], [-0.5, 2.55], [0.7, 2.5], [0.9, 1.9], [-0.5, 1.9]], -0.95, { color: p.second });
    for (const s of [-1, 1]) {
      b.hull(0.62, [[-1.25, 0.95], [-0.95, 1.75], [0.6, 1.95], [1.55, 1.5], [1.3, 0.85]], s * 1.12, { color: p.main, nose: 0.85 })
        .hull(0.12, [[-0.4, 1.15], [-0.3, 1.6], [0.9, 1.65], [1.0, 1.2]], s * 1.46, { color: p.accent, bevel: 0.03 })
        .box(0.08, 0.95, 0.9, [s * 0.95, 2.3, 1.6], { color: p.main, top: [1, 0.5], lean: 0.45, rot: [0, 0, -s * 0.35], bevel: 0.02 });
      vent(b, s * 1.1, 1.36, -1.16, 0.4, 0.5);
      vent(b, s * 0.55, 1.35, 1.78, 0.6, 0.5, true);
      g.box(0.4, 0.1, 0.05, [s * 0.55, 1.35, 1.92], { color: EXHAUST }).box(0.13, 0.08, 0.05, [s * 0.24, 1.14, -2.64], { color: LAMP });
    }
    g.hull(0.8, [[-2.22, 1.44], [-1.2, 2.02], [-0.45, 2.24], [-0.4, 1.9], [-1.9, 1.3]], 0, { color: GLASS, nose: 0.42, crown: 0.72, bevel: 0.04 });
    b.hull(0.07, [[-2.27, 1.46], [-1.22, 2.07], [-0.4, 2.3], [-0.4, 1.9], [-1.9, 1.3]], 0, { color: DARK, bevel: 0.01 });
  },
  // A hunched fighter: head low between high shoulders, chest of slanted plates
  sakal(b, g, p) {
    b.box(1.5, 0.8, 1.3, [0, 0.45, 0], { color: DARK })
      .hull(1.7, [[-1.1, 0.85], [-1.35, 1.6], [0.8, 1.7], [0.8, 0.75]], 0, { color: p.second, base: 0.78 })
      .hull(3.3, [[-1.25, 1.55], [-1.5, 2.25], [-0.95, 3.1], [0.4, 3.35], [1.25, 2.9], [1.3, 1.75], [0.6, 1.25]], 0, { color: p.main, crown: 0.84, base: 0.72 })
      .hull(0.62, [[-1.75, 1.95], [-1.62, 2.65], [-1.0, 2.9], [-0.9, 1.4], [-1.4, 1.35]], 0, { color: p.accent, base: 0.7 })
      // Head with a brow above the visor
      .hull(0.98, [[-1.82, 2.86], [-1.72, 3.2], [-1.2, 3.62], [-0.3, 3.74], [0.4, 3.4], [0.3, 2.8]], 0, { color: p.main, nose: 0.74, crown: 0.7 })
      .hull(0.34, [[-1.6, 3.42], [-1.1, 3.78], [0.1, 3.88], [0.5, 3.4]], 0, { color: p.second, nose: 0.6 })
      .axle(0.44, 4.3, [0, 2.45, 0], { color: METAL })
      .cylinder(0.04, 2, [0.75, 4.4, 0.9], { color: METAL, sides: 5 });
    for (const s of [-1, 1]) {
      b.hull(1.05, [[-1.75, 2.2], [-1.45, 2.85], [-0.7, 3.12], [-0.7, 1.7], [-1.45, 1.62]], s * 0.98, { color: p.main, yaw: -s * 0.14 })
        .hull(0.5, [[-1.62, 1.72], [-1.3, 1.9], [-0.6, 1.3], [-0.9, 1.15]], s * 0.72, { color: p.second, yaw: -s * 0.2 })
        // Collar beside the head, and the mounting of the launchers
        .hull(0.3, [[-1.35, 2.9], [-1.05, 3.42], [0.5, 3.6], [0.9, 2.9]], s * 0.68, { color: p.second })
        .box(1.0, 0.5, 1.4, [s * 1.4, 3.2, 0.2], { color: DARK, top: [0.86, 0.8] })
        .hull(0.95, [[0.9, 1.5], [0.9, 3.1], [1.75, 2.8], [1.8, 1.8]], s * 0.72, { color: p.second, tail: 0.85 });
      vent(b, s * 0.98, 2.2, -1.68, 0.62, 0.34);
      vent(b, s * 0.72, 2.3, 1.82, 0.7, 0.7, true);
      g.box(0.5, 0.12, 0.05, [s * 0.72, 2.3, 1.97], { color: EXHAUST }).box(0.18, 0.1, 0.05, [s * 1.32, 2.56, -1.5], { color: LAMP });
    }
    g.box(0.7, 0.17, 0.12, [0, 3.12, -1.75], { color: GLASS, rot: [0.3, 0, 0], bevel: 0.04 });
  },
  // A gun platform: long fuselage with a framed glasshouse, launchers on shrouds beside it
  kondor(b, g, p) {
    b.box(1.9, 0.9, 1.8, [0, 0.5, 0.1], { color: DARK })
      .hull(2.7, [[-3.5, 1.35], [-3.35, 1.78], [-1.9, 2.7], [-0.2, 3.3], [1.6, 3.15], [2.5, 2.4], [2.3, 1.25], [0.6, 0.8], [-2.3, 0.92]], 0, { color: p.main, nose: 0.4, tail: 0.9, crown: 0.74 })
      .hull(1.15, [[-3.3, 1.3], [-2.2, 1.0], [0.6, 0.55], [-1.9, 0.5]], 0, { color: p.second, nose: 0.55 })
      .hull(0.8, [[-0.8, 3.05], [0, 3.62], [1.7, 3.5], [2.3, 2.6]], 0, { color: p.second, crown: 0.7, nose: 0.7 })
      .axle(0.6, 5.4, [0, 1.85, 0.1], { color: METAL, sides: 16 })
      .cylinder(0.05, 2.2, [0.5, 4.5, 1.6], { color: METAL, sides: 5 }).cylinder(0.04, 1.5, [0.72, 4.2, 1.7], { color: METAL, sides: 5 });
    for (const s of [-1, 1]) {
      b.hull(1.35, [[-1.15, 1.3], [-0.95, 2.7], [-0.4, 3.35], [1.0, 3.45], [1.75, 2.7], [1.6, 1.2]], s * 1.78, { color: p.main, crown: 0.86 })
        .hull(1.25, [[-0.75, 3.2], [-0.6, 3.75], [-0.1, 4.25], [0.9, 4.2], [1.3, 3.2]], s * 2.0, { color: p.second, crown: 0.86 })
        .hull(1.5, [[-0.5, 3.45], [-0.4, 3.75], [0.6, 3.75], [0.7, 3.45]], s * 2.0, { color: DARK, bevel: 0.05 })
        .hull(0.16, [[-0.7, 1.65], [-0.5, 2.6], [0.9, 2.7], [1.2, 1.7]], s * 2.44, { color: p.second, bevel: 0.05 })
        .hull(0.24, [[-3.05, 1.5], [-1.7, 2.3], [-1.0, 2.35], [-1.0, 1.95], [-2.9, 1.25]], s * 0.92, { color: p.accent, yaw: s * 0.19, bevel: 0.05 });
      vent(b, s * 1.78, 2.05, -1.12, 0.8, 0.9);
      vent(b, s * 1.0, 1.95, 2.42, 0.9, 0.9, true);
      g.box(0.7, 0.14, 0.05, [s * 1.0, 1.95, 2.58], { color: EXHAUST }).box(0.2, 0.12, 0.05, [s * 0.34, 1.52, -3.5], { color: LAMP });
    }
    g.hull(1.22, [[-3.12, 1.95], [-1.95, 2.78], [-1.0, 3.16], [-0.9, 2.6], [-2.8, 1.75]], 0, { color: GLASS, nose: 0.46, crown: 0.74, bevel: 0.05 });
    // Frames of the canopy
    b.hull(0.09, [[-3.18, 1.97], [-1.97, 2.84], [-0.95, 3.24], [-0.9, 2.6], [-2.8, 1.75]], 0, { color: DARK, bevel: 0.01 })
      .hull(1.28, [[-2.3, 2.62], [-2.12, 2.76], [-2.0, 2.4], [-2.2, 2.3]], 0, { color: DARK, crown: 0.72, bevel: 0.01 })
      .hull(1.42, [[-1.35, 3.0], [-0.95, 3.24], [-0.85, 2.6], [-1.3, 2.55]], 0, { color: p.main, crown: 0.72, bevel: 0.02 });
  },
  // A walking fortress: barrel chest, tiny armoured head behind a collar
  kolos(b, g, p) {
    b.box(2.2, 1.0, 1.9, [0, 0.55, 0], { color: DARK })
      .hull(2.5, [[-1.45, 0.95], [-1.65, 1.5], [1.1, 1.55], [1.1, 0.85]], 0, { color: p.second, base: 0.86 })
      .hull(3.2, [[-1.5, 1.4], [-1.75, 2.0], [1.3, 2.1], [1.3, 1.35]], 0, { color: p.main, base: 0.84 })
      .hull(4.9, [[-1.6, 2.0], [-2.0, 2.95], [-1.45, 3.95], [0, 4.4], [1.5, 4.15], [1.85, 2.9], [1.1, 1.85]], 0, { color: p.main, crown: 0.86, base: 0.74 })
      .hull(1.15, [[-2.35, 2.5], [-2.2, 3.45], [-1.5, 3.85], [-1.3, 1.95], [-1.95, 1.85]], 0, { color: p.second, base: 0.7 })
      // Head
      .hull(1.25, [[-2.08, 3.95], [-1.98, 4.42], [-1.4, 5.0], [-0.4, 5.12], [0.3, 4.7], [0.2, 3.9]], 0, { color: p.main, nose: 0.78, crown: 0.7 })
      .hull(0.36, [[-1.9, 4.66], [-1.35, 5.12], [-0.3, 5.36], [0.4, 4.8]], 0, { color: p.accent, nose: 0.6 })
      .hull(0.6, [[-2.2, 3.92], [-2.12, 4.14], [-1.5, 4.2], [-1.5, 3.8]], 0, { color: DARK })
      .axle(0.72, 6.0, [0, 3.15, 0], { color: METAL, sides: 16 })
      .cylinder(0.06, 2.4, [-1.3, 5.9, 1.4], { color: METAL, sides: 5 });
    for (const s of [-1, 1]) {
      b.hull(1.5, [[-2.2, 2.75], [-1.9, 3.6], [-1.1, 4.05], [-1.0, 2.2], [-1.85, 2.1]], s * 1.45, { color: p.main, yaw: -s * 0.13 })
        .hull(1.2, [[-1.95, 2.05], [-1.7, 2.3], [-0.9, 1.75], [-1.2, 1.5]], s * 1.05, { color: p.second, yaw: -s * 0.18 })
        .hull(0.4, [[-1.75, 3.85], [-1.45, 4.55], [0.5, 4.8], [1.1, 3.9]], s * 0.92, { color: p.second })
        .box(1.5, 0.55, 1.9, [s * 1.95, 4.1, 0.1], { color: DARK, top: [0.88, 0.84] })
        .hull(1.4, [[1.3, 2.1], [1.3, 4.0], [2.3, 3.7], [2.45, 2.4]], s * 1.05, { color: p.second, tail: 0.86 })
        .cylinder(0.26, 1.0, [s * 0.8, 4.6, 1.8], { color: METAL }).cylinder(0.2, 0.06, [s * 0.8, 5.12, 1.8], { color: BLACK });
      vent(b, s * 1.05, 3.05, 2.44, 1.0, 0.9, true);
      g.box(0.8, 0.16, 0.05, [s * 1.05, 3.05, 2.6], { color: EXHAUST }).box(0.26, 0.13, 0.05, [s * 0.78, 2.3, -2.02], { color: LAMP });
    }
    g.box(0.84, 0.18, 0.14, [0, 4.36, -2.0], { color: GLASS, rot: [0.25, 0, 0], bevel: 0.04 }).box(0.12, 0.08, 0.06, [0.36, 4.06, -2.12], { color: RED });
  },
};

const ARM: Record<string, Arm> = {
  lelek(b, s, p) {
    b.box(0.35, 0.45, 0.6, [s * 1.25, 0.95, 0.1], { color: DARK })
      .hull(0.62, [[-1.2, 0.7], [-0.5, 1.12], [0.5, 1.15], [1.15, 0.85], [0.7, 0.42], [-0.7, 0.45]], s * 1.6, { color: p.main, nose: 0.55, crown: 0.6, bevel: 0.03 })
      .hull(0.7, [[-0.3, 0.7], [-0.2, 0.95], [0.6, 0.95], [0.7, 0.65]], s * 1.6, { color: p.second, bevel: 0.03 });
  },
  rys(b, s, p) {
    b.axle(0.4, 0.5, [s * 1.62, 1.35, 0.1], { color: DARK })
      .hull(0.86, [[-0.75, 1.3], [-0.45, 1.85], [0.55, 1.88], [0.95, 1.35], [0.6, 1.0], [-0.5, 1.0]], s * 1.98, { color: p.main, crown: 0.72 })
      .hull(0.78, [[-1.45, 0.62], [-1.3, 1.25], [-0.2, 1.35], [1.05, 1.15], [1.0, 0.55], [-0.4, 0.42]], s * 2.0, { color: p.second, nose: 0.86 })
      .hull(0.92, [[-0.8, 0.75], [-0.7, 1.05], [0.6, 1.05], [0.7, 0.7]], s * 2.0, { color: p.accent, bevel: 0.04 });
  },
  sakal(b, s, p) {
    b.hull(1.2, [[-0.95, 2.3], [-0.72, 3.0], [-0.1, 3.38], [0.65, 3.3], [1.05, 2.6], [0.75, 1.95], [-0.6, 1.9]], s * 2.4, { color: p.main, crown: 0.68 })
      .hull(0.22, [[-0.55, 2.3], [-0.4, 2.85], [0.5, 2.85], [0.65, 2.25]], s * 2.98, { color: p.accent, bevel: 0.05 })
      .hull(1.05, [[-0.7, 1.95], [-0.55, 2.2], [0.6, 2.2], [0.7, 1.75]], s * 2.4, { color: p.second })
      .hull(0.62, [[-0.35, 2.1], [0.45, 2.1], [0.5, 0.95], [-0.25, 0.9]], s * 2.48, { color: DARK }).axle(0.42, 0.94, [s * 2.5, 1.1, 0.15], { color: METAL, sides: 14 })
      .hull(0.92, [[-1.5, 0.1], [-1.55, 1.05], [-0.7, 1.36], [0.7, 1.3], [1.15, 0.6], [0.5, 0.02]], s * 2.5, { color: p.main, nose: 0.92 })
      .hull(1.06, [[-1.1, 0.4], [-1.0, 0.95], [0.4, 1.0], [0.55, 0.45]], s * 2.5, { color: p.second, bevel: 0.05 });
  },
  kondor(b, s, p) {
    b.hull(1.3, [[-0.95, 1.75], [-0.65, 2.5], [0.1, 2.78], [0.85, 2.5], [1.15, 1.8], [0.7, 1.25], [-0.6, 1.25]], s * 3.02, { color: p.main, crown: 0.74 })
      .hull(0.2, [[-0.5, 1.7], [-0.35, 2.3], [0.5, 2.35], [0.7, 1.7]], s * 3.66, { color: p.accent, bevel: 0.05 })
      .hull(0.7, [[-0.4, 1.7], [0.6, 1.7], [0.7, 0.8], [-0.4, 0.8]], s * 3.08, { color: DARK })
      .hull(1.1, [[-1.95, 0.25], [-1.95, 1.5], [-0.9, 1.72], [1.0, 1.42], [1.7, 0.75], [0.9, 0.12]], s * 3.1, { color: p.main, nose: 0.9 })
      .hull(1.26, [[-1.4, 0.5], [-1.3, 1.25], [0.5, 1.2], [0.8, 0.5]], s * 3.1, { color: p.second, bevel: 0.06 });
    vent(b, s * 3.1, 0.75, 1.42, 0.6, 0.5, true);
  },
  kolos(b, s, p) {
    b.hull(1.95, [[-1.35, 3.0], [-1.05, 4.0], [-0.2, 4.5], [0.75, 4.4], [1.4, 3.4], [1.0, 2.5], [-0.85, 2.45]], s * 3.35, { color: p.main, crown: 0.7 })
      .hull(0.3, [[-0.8, 2.95], [-0.6, 3.75], [0.6, 3.75], [0.85, 2.9]], s * 4.3, { color: p.accent, bevel: 0.07 })
      .hull(1.75, [[-1.05, 2.5], [-0.8, 2.85], [0.8, 2.85], [1.0, 2.2]], s * 3.35, { color: p.second })
      .hull(0.98, [[-0.55, 2.6], [0.65, 2.6], [0.7, 1.1], [-0.4, 1.1]], s * 3.5, { color: DARK }).axle(0.62, 1.5, [s * 3.55, 1.3, 0.15], { color: METAL, sides: 16 })
      .hull(1.5, [[-1.9, -0.25], [-2.0, 1.15], [-0.9, 1.6], [0.9, 1.5], [1.55, 0.6], [0.7, -0.3]], s * 3.6, { color: p.main, nose: 0.92 })
      .hull(1.7, [[-1.4, 0.15], [-1.3, 1.0], [0.5, 1.05], [0.8, 0.15]], s * 3.6, { color: p.second, bevel: 0.07 });
    vent(b, s * 3.6, 0.6, 1.32, 0.8, 0.6, true);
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
  if (w.shot === 'cryo' || w.shot === 'vortex' || w.shot === 'pulsar') {
    const color = w.shot === 'cryo' ? 0x90e4ff : w.shot === 'vortex' ? 0xa060ff : 0xffc060;
    b.box(0.8, 0.8, 1.3, [x, y, z + 0.1], { color: p.main }).barrel(0.3, length, [x, y, z], { color: METAL }).barrel(w.shot === 'cryo' ? 0.34 : 0.62, 0.7, [x, y, z - length + 0.6], { color: DARK, cone: 1.3 });
    for (let i = 0; i < 3; i++) g.barrel(0.36, 0.12, [x, y, z - length * (0.25 + i * 0.22)], { color });
    g.barrel(w.shot === 'cryo' ? 0.2 : 0.4, 0.05, [x, y, z - length - 0.1], { color });
    return;
  }
  if (w.shot === 'buster' || w.shot === 'torpedo') {
    for (let i = 0; i < w.salvo; i++) {
      const cx = x + (i - (w.salvo - 1) / 2) * 0.9;
      b.barrel(0.42, length + 1.2, [cx, y, z + 0.6], { color: p.main }).barrel(0.34, 0.5, [cx, y, z - length - 0.4], { color: w.shot === 'buster' ? 0xc8a030 : 0x3a6a80, cone: 0.3 });
    }
    b.box(w.salvo * 0.9 + 0.2, 0.3, 1.4, [x, y + 0.42, z], { color: p.second });
    return;
  }
  if (w.shot === 'disc') {
    b.box(1.5, 0.5, 2.2, [x, y, z - 0.4], { color: p.main, bevel: 0.1 }).cylinder(0.7, 0.8, [x, y + 0.4, z + 0.2], { color: DARK, sides: 14 }).box(1.1, 0.16, 0.2, [x, y, z - 1.5], { color: BLACK });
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

/** One weapon by itself, for the pictures in the workshop */
export function weaponParts(w: WeaponSpec, p: Paint): { body: BufferGeometry; glow: BufferGeometry } {
  const [b, g] = [new ShapeBuilder(), new ShapeBuilder()];
  weaponShape(b, g, w, { x: 0, y: 0, z: 0 }, p);
  return { body: b.build(), glow: g.build() };
}

const cache = new Map<string, MechParts>();

export function mechParts(c: Chassis, l: Loadout, p: Paint): MechParts {
  const key = [c.id, p.main, p.second, ...c.hardpoints.map((h) => l.weapons[h.id] ?? '-')].join('|');
  const known = cache.get(key);
  if (known) return known;
  // The hangar creates many variants; the oldest are dropped.
  if (cache.size > 40) {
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
  } else if (c.id === 'apc') {
    hull.hull(2.9, [[-3.3, 1.0], [-2.5, 2.05], [2.9, 2.2], [3.2, 0.9], [2.6, 0.6], [-2.8, 0.6]], 0, { color: p.main, bevel: 0.14, crown: 0.78 }).box(2.0, 1.2, 0.1, [0, 1.4, 3.16], { color: p.second });
    for (const s of [-1, 1]) {
      for (const z of [-2.2, -0.75, 0.75, 2.2]) hull.axle(0.6, 0.5, [s * 1.35, 0.6, z], { color: BLACK, sides: 14 }).axle(0.27, 0.56, [s * 1.35, 0.6, z], { color: METAL, sides: 8 });
      hull.box(0.3, 0.6, 2.4, [s * 1.5, 1.7, 0.9], { color: p.second });
      glow.box(0.26, 0.14, 0.05, [s * 0.9, 1.3, -3.2], { color: 0xf4f8ff });
    }
    head.cylinder(0.6, 0.35, [0, 0.12, 0], { color: METAL }).box(0.95, 0.5, 1.1, [0, 0.45, 0.1], { color: p.main, front: [0.7, 0.8] });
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
  } else if (c.id === 'drone') {
    hull.box(0.9, 0.5, 1.5, [0, 0.5, 0], { color: p.main, front: [0.5, 0.6] });
    for (const x of [-1, 1]) for (const z of [-1, 1]) hull.box(0.9, 0.12, 0.16, [x * 0.7, 0.62, z * 0.6], { color: DARK, rot: [0, -x * z * 0.7, 0] }).cylinder(0.62, 0.05, [x * 1.1, 0.8, z * 0.95], { color: BLACK, sides: 14 });
    glow.box(0.4, 0.2, 0.1, [0, 0.45, -0.78], { color: RED });
    head.box(0.1, 0.1, 0.1, [0, 0, 0], { color: DARK });
  } else if (c.id === 'sub') {
    hull.cylinder(1.5, 9, [0, 2, 0.4], { color: p.main, sides: 14, rot: [Math.PI / 2, 0, 0] }).cylinder(1.5, 1.8, [0, 2, -5], { color: p.second, sides: 14, cone: 0.35, rot: [-Math.PI / 2, 0, 0] })
      .box(0.9, 1.6, 2.4, [0, 3.9, 0], { color: p.main, top: [0.8, 0.7] }).box(5.4, 0.2, 1.3, [0, 2, 3.6], { color: p.second }).box(0.2, 3.6, 1.2, [0, 2, 4.4], { color: p.second }).axle(1.1, 0.2, [0, 2, 5.4], { color: METAL, rot: [0, Math.PI / 2, 0] });
    glow.box(0.7, 0.4, 0.2, [0, 2.7, -4.6], { color: 0xc0f4ff }).box(0.3, 0.3, 0.3, [0, 4.9, 0.4], { color: RED });
    head.box(0.8, 0.4, 0.8, [0, -0.9, -0.6], { color: METAL });
  } else if (c.id === 'warden' || c.id === 'mender') {
    hull.box(3.7, 1.3, 6.8, [0, 1.3, 0], { color: p.main, front: [0.9, 0.6], top: [0.86, 0.9] });
    for (const s of [-1, 1]) {
      hull.box(0.9, 1.2, 6.6, [s * 1.85, 0.75, 0], { color: BLACK, bevel: 0.25 }).box(1, 0.2, 6.2, [s * 1.85, 1.5, 0], { color: p.second });
      glow.box(0.24, 0.14, 0.05, [s, 1.4, -3.4], { color: 0xf4f8ff });
    }
    if (c.id === 'warden') {
      for (let i = 0; i < 3; i++) hull.cylinder(1.5 - i * 0.3, 0.4, [0, 3 + i * 0.8, 1.4], { color: METAL, sides: 16 });
      hull.cylinder(0.4, 3, [0, 3.4, 1.4], { color: DARK, sides: 8 });
      glow.cylinder(0.75, 0.8, [0, 5.3, 1.4], { color: 0x50b0ff, sides: 14 });
    } else {
      hull.box(2.8, 1.8, 3.2, [0, 2.7, 1.4], { color: p.second, bevel: 0.2 }).box(0.3, 0.3, 3.4, [0.9, 4, -0.4], { color: 0xd8a030, rot: [0.35, 0, 0] });
      glow.box(0.35, 1.3, 0.05, [0, 2.9, 3.04], { color: 0x60ff90 }).box(1.3, 0.35, 0.05, [0, 2.9, 3.04], { color: 0x60ff90 }).box(0.3, 0.3, 0.3, [0.9, 4.7, -1.9], { color: 0x90e0ff });
    }
    head.box(1.1, 0.6, 1.2, [0, 0.35, -0.6], { color: p.main });
  } else if (c.id === 'pillbox') {
    hull.cylinder(6.2, 3.4, [0, 1.2, 0], { color: 0x8a867c, sides: 10, cone: 0.9 }).cylinder(5.4, 1.4, [0, 5.6, 0], { color: 0x7a766c, sides: 10, cone: 0.8 });
    for (let i = 0; i < 10; i++) if (i % 5 !== 2) hull.box(0.9, 2.2, 0.9, [Math.sin(i * 0.628) * 4.9, 3.8, Math.cos(i * 0.628) * 4.9], { color: 0x6c685f, rot: [0, i * 0.628, 0] });
    head.box(5.4, 1.5, 3, [0, 0.5, -1.4], { color: 0x4a4c48, bevel: 0.2 }).box(6, 0.4, 1.2, [0, 1.4, -2.9], { color: p.main });
    glow.box(3.4, 0.16, 0.05, [0, 1, -2.94], { color: RED });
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
