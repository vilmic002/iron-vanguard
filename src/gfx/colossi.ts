import { BUILDINGS } from '../sim/arena';
import type { Parts } from './Buildings';
import { ShapeBuilder } from './shapes';

/** The parts of what moves as a whole on Verdigris: the salt harvester, the ships on their pads, the train and the old freighter; and the bridge over the rift. */

const STEEL = 0x858d87;
const PALE = 0xb4baae;
const RUST = 0x965632;
const OCHRE = 0xb07a44;
const DARK = 0x353b3c;
const DEEP = 0x1c2122;
const LAMP = 0xffc070;
const WARM = 0xffd890;
const RED = 0xff2a14;
const TAU = Math.PI * 2;

const ring = (n: number, r: number, visit: (x: number, z: number, a: number, i: number) => void, turn = 0) => {
  for (let i = 0; i < n; i++) {
    const a = turn + (i / n) * TAU;
    visit(Math.sin(a) * r, Math.cos(a) * r, a, i);
  }
};
const both = (visit: (s: 1 | -1) => void) => [-1, 1].forEach((s) => visit(s as 1 | -1));

/** The great wheel of buckets before the bow of the harvester; it turns around the X axis. */
export function bucketWheel(): Parts {
  const b = new ShapeBuilder(6);
  const [R, wide] = [17, 5];
  b.axle(3.2, wide + 3, [0, 0, 0], { color: DARK, sides: 16 });
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * TAU;
    const [y, z] = [Math.cos(a), Math.sin(a)];
    both((s) => {
      b.box(0.9, R, 1.1, [s * wide * 0.45, (y * R) / 2, (z * R) / 2], { color: 0x5b6462, rot: [a, 0, 0], bevel: 0.1 });
      b.box(1.1, 1.6, 2 * R * Math.tan(Math.PI / 12) + 0.4, [s * wide * 0.45, y * R, z * R], { color: i % 3 ? 0x737c78 : RUST, rot: [a, 0, 0], bevel: 0.1 });
    });
    b.box(wide + 1.6, 3.4, 4.6, [0, y * (R + 1.7), z * (R + 1.7)], { color: i % 2 ? OCHRE : 0x9b9484, rot: [a, 0, 0], bevel: 0.3, front: [0.86, 0.5] });
    b.box(wide + 2, 0.7, 1.2, [0, y * (R + 3.3), z * (R + 3.3)], { color: DARK, rot: [a, 0, 0] });
  }
  return { metal: b.build() };
}

export const COLOSSI = {
  hull() {
    const { w, d, h } = BUILDINGS.hull;
    const b = new ShapeBuilder(9);
    const g = new ShapeBuilder();
    b.box(w, h - 3, d, [0, (h - 3) / 2 + 2.2, 0], { color: 0x767f7a, bevel: 1.1 }).box(w + 2, 1.5, d + 2, [0, h - 0.75, 0], { color: 0x5b6461, bevel: 0.3 }).box(w - 10, 4, d - 8, [0, 1.8, 0], { color: DEEP });
    // The deck: plates in two tones, a road down its middle, and a rail along its edge
    for (let i = 0; i < 8; i++) both((s) => b.box(w * 0.36, 0.24, d / 8 - 0.8, [s * w * 0.29, h + 0.02, (i - 3.5) * (d / 8)], { color: (i + (s > 0 ? 1 : 0)) % 2 ? 0x646d69 : 0x707975, bevel: 0.05 }));
    b.box(w * 0.2, 0.2, d, [0, h + 0.02, 0], { color: 0x4a5250, bevel: 0 });
    both((s) => {
      for (let i = 0; i < 17; i++) b.box(0.3, 2.4, 0.3, [s * (w / 2 + 0.6), h + 1.2, (i - 8) * 7.8], { color: DARK, bevel: 0 });
      for (const y of [1.3, 2.4]) b.box(0.22, 0.22, d, [s * (w / 2 + 0.6), h + y, 0], { color: OCHRE, bevel: 0 });
      // Ribs, pipes and hatches along the sides
      for (let i = 0; i < 9; i++) b.box(1.6, h - 2.4, 2, [s * (w / 2 + 0.4), (h - 2.4) / 2 + 2, (i - 4) * 14.6], { color: i % 2 ? 0x59625f : RUST, bevel: 0.35, top: [0.7, 1] });
      b.cylinder(0.7, d * 0.92, [s * (w / 2 + 1), h - 2.6, 0], { color: OCHRE, sides: 8, rot: [Math.PI / 2, 0, 0] }).cylinder(0.45, d * 0.92, [s * (w / 2 + 1), h - 4.2, 0], { color: PALE, sides: 7, rot: [Math.PI / 2, 0, 0] });
      for (let i = 0; i < 8; i++) g.box(0.3, 0.8, 2.6, [s * (w / 2 + 0.2), h - 5.6, (i - 3.5) * 14.6], { color: i % 3 ? WARM : LAMP });
      // Bow: two arms that hold the wheel
      b.box(4.4, 5, 34, [s * 6.6, h * 0.62 + 4, -d / 2 - 14], { color: 0x5b6461, rot: [0.2, 0, 0], bevel: 0.6, front: [0.8, 0.7] }).box(1.4, 1.4, 38, [s * 6.6, h + 9, -d / 2 - 10], { color: DARK, rot: [0.02, 0, 0] });
      g.box(1.2, 1.2, 0.4, [s * 17, h - 2, -d / 2 - 1.2], { color: 0xfff4d8 }).box(1.2, 1.2, 0.4, [s * 21, h - 2, -d / 2 - 1.2], { color: 0xfff4d8 });
    });
    b.box(w * 0.9, 7, 6, [0, 6.4, -d / 2 - 1], { color: 0x4b5452, bevel: 1, front: [0.8, 0.7] });
    // The ramp at its stern, on which ore carriers drive up while it moves
    const slope = Math.atan(h / 40.8);
    b.box(22, 0.8, 42.6, [0, h / 2 - 0.5, d / 2 + 20], { color: 0x59625f, rot: [slope, 0, 0], bevel: 0.1 });
    for (let i = 0; i < 12; i++) b.box(20, 0.3, 0.7, [0, h - (i + 0.5) * (h / 12) + 0.15, d / 2 + (i + 0.5) * 3.4], { color: i % 2 ? OCHRE : 0x3e4645, rot: [slope, 0, 0], bevel: 0 });
    both((s) => {
      b.box(0.8, 2.6, 42.6, [s * 11, h / 2 + 0.6, d / 2 + 20], { color: RUST, rot: [slope, 0, 0], bevel: 0.1 });
      for (let i = 0; i < 6; i++) g.box(0.4, 0.4, 0.4, [s * 11, h - (i + 0.5) * (h / 6) + 2.3, d / 2 + (i + 0.5) * 6.8], { color: LAMP });
    });
    return { metal: b.build(), glow: g.build() };
  },
  /** One sees the ramp of the hull, or of the freighter, instead of its steps. */
  tread: () => ({}),
  track() {
    const { w, d, h } = BUILDINGS.track;
    const b = new ShapeBuilder(6);
    // A belt around two large wheels, with a housing above it
    b.hull(w - 1.4, [[-d / 2, 3], [-d / 2 + 3, 0], [d / 2 - 3, 0], [d / 2, 3], [d / 2, 5], [d / 2 - 4, 7.4], [-d / 2 + 4, 7.4], [-d / 2, 5]], 0, { color: 0x2b3031, bevel: 0.4 });
    for (let i = 0; i < 16; i++) b.box(w, 0.5, 1.2, [0, 0.1, (i - 7.5) * 2.3], { color: 0x474f4e, bevel: 0 });
    for (let i = 0; i < 6; i++) both((s) => b.axle(2.2, 0.8, [s * (w / 2 - 0.4), 2.7, (i - 2.5) * 5.8], { color: i % 2 ? 0x6a726e : 0x59625f, sides: 12 }));
    b.box(w * 0.8, 3.4, d * 0.6, [0, h - 1, 0], { color: OCHRE, bevel: 0.6, top: [0.8, 0.9] }).box(w * 0.5, 1.6, d * 0.3, [0, h + 1, 0], { color: DARK, bevel: 0.3 });
    return { metal: b.build(), glow: new ShapeBuilder().box(0.4, 0.8, 2, [w * 0.41, h - 1, 0], { color: LAMP }).box(0.4, 0.8, 2, [-w * 0.41, h - 1, 0], { color: LAMP }).build() };
  },
  works() {
    // Vessels, columns and pipes in a frame: a refinery that has grown over the years
    const { w, d, h } = BUILDINGS.works;
    const b = new ShapeBuilder(7);
    const g = new ShapeBuilder();
    b.box(w, 6, d, [0, 3, 0], { color: 0x646d69, bevel: 0.7 }).box(w * 0.7, 8, d * 0.5, [-2, 10, 6], { color: RUST, bevel: 0.6, top: [0.92, 0.9] });
    for (const [x, z, r, top, color] of [[-7, -8, 3.4, h, PALE], [1, -9.5, 2.4, h * 0.84, OCHRE], [8, -7, 3.8, h * 0.68, 0x9aa198], [8, 7, 2.8, h * 0.94, PALE]] as const) {
      b.cylinder(r, top - 6, [x, (top + 6) / 2, z], { color, sides: 14 }).lathe([[r, 0], [r * 0.7, 1.4], [0, 1.9]], [x, top, z], { color: 0x59625f, sides: 14 });
      for (let y = 10; y < top; y += 5.4) b.cylinder(r + 0.35, 0.5, [x, y, z], { color: DARK, sides: 14 });
      g.box(0.6, 0.6, 0.6, [x, top + 2.2, z], { color: RED });
    }
    for (const [y, turn] of [[13, 0], [19, 1], [24, 0]] as const) {
      b.box(turn ? 1.1 : w * 0.8, 1.1, turn ? d * 0.7 : 1.1, [turn ? -7 : 0, y, turn ? 0 : -8], { color: OCHRE, bevel: 0.2 }).box(w * 0.86, 0.3, d * 0.8, [0, y + 1.6, 0], { color: 0x434b4a, bevel: 0 });
      for (let i = 0; i < 4; i++) g.box(0.9, 0.6, 0.3, [(i - 1.5) * 5, y + 0.8, d * 0.4], { color: i % 2 ? WARM : LAMP });
    }
    for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) b.box(0.8, 22, 0.8, [x * w * 0.43, 16, z * d * 0.4], { color: DARK, bevel: 0 });
    for (let i = 0; i < 3; i++) b.box(0.5, 26, 0.5, [-w * 0.43 + 0.1, 15, -8 + i * 8], { color: 0x4b5452, rot: [0.62 * (i % 2 ? 1 : -1), 0, 0], bevel: 0 });
    return { metal: b.build(), glow: g.build() };
  },
  silo() {
    const { w, h } = BUILDINGS.silo;
    const r = w / 2 - 0.4;
    const b = new ShapeBuilder(7).lathe([[r * 0.8, 0], [r, 3], [r, h * 0.78], [r * 0.55, h * 0.95], [0, h]], [0, 0, 0], { color: PALE, sides: 16, paint: (i, k) => (i === 0 ? 0x59625f : i === 1 ? (k % 4 ? 0xaab0a5 : 0x8f978e) : 0x7f8883) });
    for (const y of [4.5, 9.5, 14.5]) b.cylinder(r + 0.3, 0.6, [0, y, 0], { color: y === 9.5 ? RUST : DARK, sides: 16 });
    return { metal: b.box(1.2, h * 0.8, 0.5, [0, h * 0.42, r + 0.2], { color: DARK }).build(), glow: new ShapeBuilder().box(0.6, 0.6, 0.6, [0, h + 0.4, 0], { color: RED }).build() };
  },
  helm() {
    // The bridge: a long glazed gallery on two legs
    const { w, d, h } = BUILDINGS.helm;
    const b = new ShapeBuilder(6);
    const g = new ShapeBuilder();
    both((s) => b.box(6, h * 0.6, d * 0.8, [s * w * 0.36, h * 0.3, 0], { color: 0x59625f, bevel: 0.5, top: [0.8, 0.9] }));
    b.box(w, h * 0.42, d, [0, h * 0.72, 0], { color: STEEL, bevel: 0.8, front: [0.94, 0.8] }).box(w * 0.8, 1, d * 1.1, [0, h * 0.97, 0], { color: RUST, bevel: 0.3 }).cylinder(0.25, 11, [w * 0.3, h + 5, 1], { color: DARK, sides: 6 }).cylinder(0.18, 7, [-w * 0.32, h + 3, 0], { color: DARK, sides: 6 });
    g.box(w * 0.88, 2.2, 0.3, [0, h * 0.76, -d / 2 + 0.1], { color: 0xd8e8b0 }).box(0.3, 1.6, d * 0.6, [w / 2, h * 0.76, 0], { color: WARM }).box(0.3, 1.6, d * 0.6, [-w / 2, h * 0.76, 0], { color: WARM }).box(0.7, 0.7, 0.7, [w * 0.3, h + 10.6, 1], { color: RED });
    for (let i = 0; i < 7; i++) b.box(0.4, 2.6, 0.5, [(i - 3) * 3.7, h * 0.76, -d / 2 - 0.05], { color: DARK, bevel: 0 });
    return { metal: b.build(), glow: g.build() };
  },
  boiler() {
    const { w, d, h } = BUILDINGS.boiler;
    const b = new ShapeBuilder(6).box(w, 5, d, [0, 2.5, 0], { color: 0x59625f, bevel: 0.6 });
    const g = new ShapeBuilder();
    both((s) => {
      b.cylinder(4, d * 0.92, [s * 4.6, 8, 0], { color: s > 0 ? RUST : 0x8f5b39, sides: 18, rot: [Math.PI / 2, 0, 0] });
      for (const z of [-6, 0, 6]) b.cylinder(4.3, 0.8, [s * 4.6, 8, z], { color: DARK, sides: 18, rot: [Math.PI / 2, 0, 0] });
      b.cylinder(1.5, 16, [s * 5, h + 4, -5], { color: 0x4d5552, sides: 12, cone: 0.85 }).cylinder(1.8, 0.9, [s * 5, h + 11.6, -5], { color: OCHRE, sides: 12 });
      g.cylinder(2.4, 0.3, [s * 4.6, 8, d * 0.47], { color: 0xff7a20, sides: 14, rot: [Math.PI / 2, 0, 0] });
      for (let i = 0; i < 3; i++) g.box(0.3, 0.7, 1.8, [s * (w / 2 + 0.05), 3, (i - 1) * 5], { color: 0xff9a40 });
    });
    return { metal: b.build(), glow: g.build() };
  },
  siege() {
    // Two long barrels that point over the bow
    const { w, d, h } = BUILDINGS.siege;
    const b = new ShapeBuilder(5).cylinder(w / 2, 2.4, [0, 1.2, 0], { color: DARK, sides: 18 }).box(w * 0.8, h - 3, d * 0.62, [0, h / 2 + 1, 1], { color: STEEL, bevel: 0.7, front: [0.8, 0.7], top: [0.86, 0.86] }).box(w * 0.5, 1.2, d * 0.4, [0, h + 0.2, 1.6], { color: RUST, bevel: 0.2 });
    both((s) => b.cylinder(0.95, 21, [s * 2, h + 5, -10], { color: 0x4b5452, sides: 12, rot: [-Math.PI / 2 + 0.62, 0, 0] }).cylinder(1.35, 3, [s * 2, h + 10.4, -17.6], { color: DARK, sides: 12, rot: [-Math.PI / 2 + 0.62, 0, 0] }));
    return { metal: b.build(), glow: new ShapeBuilder().box(2.4, 0.6, 0.3, [0, h * 0.7, d * 0.33 + 1], { color: RED }).build() };
  },
  candle() {
    // A bell as tall as a skyscraper: a wide skirt over seven engines, a waist, and a nose of dark glass
    const { h } = BUILDINGS.candle;
    const b = new ShapeBuilder(10);
    const g = new ShapeBuilder();
    const wall: readonly (readonly [number, number])[] = [[17.4, 8], [19.6, 10], [18.6, 22], [16.2, 36], [14, 52], [12.6, 68], [11.4, 84], [9.4, 98], [6.4, 110], [2.6, 119], [0, h]];
    b.lathe(wall, [0, 0, 0], { color: PALE, sides: 28, paint: (i, k) => (i === 0 ? DARK : i === 9 ? DARK : i === 3 ? RUST : i === 6 && k % 7 < 3 ? RUST : k % 7 === 0 ? 0x8a928a : (i + k) % 3 ? 0xb0b6aa : 0xa3a99e) });
    b.lathe([[17.4, 8], [12, 11], [0, 11]], [0, 0, 0], { color: DEEP, sides: 28 });
    const bell = (x: number, z: number, r: number) => b.lathe([[r * 0.42, 6], [r * 0.6, 3.4], [r, 0], [r * 0.9, 0], [r * 0.5, 3.4], [0, 5]], [x, 5, z], { color: 0x4a5150, sides: 16 });
    bell(0, 0, 5);
    ring(6, 11.2, (x, z) => bell(x, z, 4.4));
    // Rings where its stages join, ribs, fins that are its feet, and cargo doors
    for (const [y, r] of [[23, 18.9], [52, 14.4], [84, 11.8]] as const) b.cylinder(r, 1.2, [0, y, 0], { color: 0x4d5653, sides: 28 });
    ring(4, 1, (x, z, a) => {
      b.box(2.2, 34, 10, [x * 20, 16, z * 20], { color: 0x59625f, rot: [0, a, 0], bevel: 0.5, top: [0.7, 0.25], lean: -3.4 }).box(4.6, 2, 7, [x * 21.6, 1, z * 21.6], { color: RUST, rot: [0, a, 0], bevel: 0.4 });
      g.box(0.7, 0.7, 0.7, [x * 23.6, 6, z * 23.6], { color: RED });
    }, Math.PI / 4);
    ring(4, 1, (x, z, a, i) => {
      b.box(8.4, 11, 1.4, [x * 16.6, 32, z * 16.6], { color: i ? 0x7f8883 : OCHRE, rot: [0, a, 0], nod: 0.16, bevel: 0.4 });
      for (let k = 0; k < 5; k++) g.box(1.7, 0.8, 0.3, [x * (12.9 - k * 0.5), 62 + k * 6.4, z * (12.9 - k * 0.5)], { color: k % 2 ? LAMP : WARM, rot: [0, a, 0] });
    });
    ring(12, 4.6, (x, z, a) => g.box(1.5, 2.6, 0.3, [x, 114.8, z], { color: 0xc8f0ff, rot: [0, a, 0], nod: -0.42 }));
    b.cylinder(0.3, 9, [0, h + 3.6, 0], { color: DARK, sides: 6 });
    return { metal: b.build(), glow: g.box(0.9, 0.9, 0.9, [0, h + 8.4, 0], { color: RED }).build() };
  },
  wagon() {
    const { w, d, h } = BUILDINGS.wagon;
    const b = new ShapeBuilder(6).box(w * 0.7, 1.4, d, [0, 1.6, 0], { color: DARK, bevel: 0.2 }).box(w, h - 2.6, d * 0.92, [0, h / 2 + 1.2, 0], { color: OCHRE, bevel: 0.4 });
    for (let i = 0; i < 5; i++) b.box(w + 0.4, h - 2.8, 0.7, [0, h / 2 + 1.2, (i - 2) * 5.4], { color: 0x6b4a36, bevel: 0.1 });
    for (const z of [-8.5, 8.5]) both((s) => b.axle(1.1, 0.8, [s * 2.6, 1.1, z], { color: 0x59625f, sides: 10 }));
    // Slits, with light behind them
    const g = new ShapeBuilder();
    both((s) => {
      for (let i = 0; i < 4; i++) g.box(0.2, 0.35, 2.8, [s * (w / 2 + 0.05), h - 2, (i - 1.5) * 5.4], { color: 0xffe0a0 });
    });
    return { metal: b.build(), glow: g.build() };
  },
  engine() {
    const { w, d, h } = BUILDINGS.engine;
    const b = new ShapeBuilder(6).box(w * 0.8, 1.8, d, [0, 1.8, 0], { color: DARK, bevel: 0.3 }).box(w, h - 4, d * 0.7, [0, h / 2 + 0.6, 3], { color: STEEL, bevel: 0.7, front: [0.9, 0.9] }).box(w * 0.9, 5, d * 0.3, [0, 5, -d * 0.33], { color: RUST, bevel: 0.8, front: [0.7, 0.6] }).box(w * 0.5, 1.6, d * 0.4, [0, h - 0.8, 4], { color: DARK, bevel: 0.3 });
    for (const z of [-10, -4, 4, 10]) both((s) => b.axle(1.4, 0.9, [s * 3, 1.4, z], { color: 0x59625f, sides: 10 }));
    return { metal: b.build(), glow: new ShapeBuilder().box(1.2, 1.2, 0.3, [2.4, 5.4, -d * 0.48], { color: 0xfff4d8 }).box(1.2, 1.2, 0.3, [-2.4, 5.4, -d * 0.48], { color: 0xfff4d8 }).box(w * 0.7, 1.4, 0.3, [0, h - 3.6, -d * 0.215], { color: WARM }).build() };
  },
  keel() {
    const { w, d, h } = BUILDINGS.keel;
    const b = new ShapeBuilder(8).box(w, h, d, [0, h / 2, 0], { color: 0x59625f, bevel: 0.5 });
    const g = new ShapeBuilder();
    // The floor of the hold: plates, rails for cargo, and yellow lines that lead inside
    for (let i = 0; i < 9; i++) b.box(w - 7, 0.16, d / 9 - 0.7, [0, h + 0.02, (i - 4) * (d / 9)], { color: i % 2 ? 0x4f5754 : 0x59615d, bevel: 0 });
    both((s) => {
      b.box(0.6, 0.2, d - 4, [s * 8, h + 0.06, 0], { color: 0xc89a3c, bevel: 0 });
      for (let i = 0; i < 10; i++) g.box(0.5, 0.15, 1.6, [s * 15.6, h + 0.14, (i - 4.5) * 11.4], { color: LAMP });
      // Skids below it
      b.box(5, 3, d * 0.9, [s * 12, -1, 0], { color: DARK, bevel: 0.8 });
    });
    return { metal: b.build(), glow: g.build() };
  },
  flank() {
    // A wall of the hold; its outer side is the hull. It is the same on both sides, so either may look inwards.
    const { w, d, h } = BUILDINGS.flank;
    const b = new ShapeBuilder(9).box(w * 0.7, h, d, [0, h / 2, 0], { color: 0x8c948b, bevel: 0.4 });
    const g = new ShapeBuilder();
    for (let i = 0; i < 9; i++) b.box(w, h - 1, 2, [0, h / 2, (i - 4) * 13], { color: i % 2 ? 0x646d69 : 0x59625f, bevel: 0.3 });
    both((s) => {
      b.box(0.5, 3, d, [s * w * 0.4, h * 0.36, 0], { color: RUST, bevel: 0.1 }).cylinder(0.5, d * 0.96, [s * w * 0.44, h * 0.72, 0], { color: OCHRE, sides: 7, rot: [Math.PI / 2, 0, 0] });
      for (let i = 0; i < 8; i++) g.box(0.2, 1.1, 3.4, [s * w * 0.37, h * 0.84, (i - 3.5) * 13], { color: i === 3 ? RED : WARM });
    });
    return { metal: b.build(), glow: g.build() };
  },
  roof() {
    const { w, d, h } = BUILDINGS.roof;
    const b = new ShapeBuilder(9).box(w, h, d, [0, h / 2, 0], { color: 0x7f8883, bevel: 1.2, top: [0.8, 0.96] }).box(w * 0.3, 3, d * 0.8, [0, h + 1, 4], { color: 0x59625f, bevel: 0.6, top: [0.7, 0.96] });
    const g = new ShapeBuilder();
    for (let i = 0; i < 8; i++) {
      b.box(w * 0.9, 1.2, 1.4, [0, -0.4, (i - 3.5) * 14], { color: DARK, bevel: 0.1 });
      g.box(9, 0.3, 1, [0, -0.2, (i - 3.5) * 14 + 5], { color: 0xffe8c0 });
    }
    // An old name nobody has painted over, and two fins
    b.box(16, 0.3, 7, [-9, h + 0.1, -30], { color: 0xc8a03c, bevel: 0 });
    both((s) => b.box(1.6, 17, 22, [s * 17, h + 7, d / 2 - 14], { color: RUST, bevel: 0.4, top: [0.6, 0.5], lean: 5, rot: [0, 0, s * -0.2] }));
    return { metal: b.build(), glow: g.box(0.8, 0.8, 0.8, [19, h + 16, d / 2 - 8], { color: RED }).box(0.8, 0.8, 0.8, [-19, h + 16, d / 2 - 8], { color: RED }).build() };
  },
  prow() {
    const { w, d, h } = BUILDINGS.prow;
    const b = new ShapeBuilder(9).box(w, h - 3, d * 0.5, [0, h / 2, d * 0.25], { color: 0x8c948b, bevel: 1.2, top: [0.86, 1] }).box(w * 0.94, h * 0.78, d * 0.62, [0, h * 0.44, -d * 0.2], { color: 0x8c948b, bevel: 1.6, front: [0.5, 0.5], top: [0.8, 0.8] });
    const g = new ShapeBuilder();
    b.box(w * 0.42, 8, d * 0.5, [0, h - 2, -2], { color: 0x59625f, bevel: 0.8, front: [0.7, 0.5], top: [0.8, 0.8] }).box(w * 0.97, 3, d * 0.2, [0, h * 0.5, d * 0.1], { color: RUST, bevel: 0.3 });
    g.box(w * 0.34, 2, 0.6, [0, h - 0.6, -d * 0.2], { color: 0xffe0a0, rot: [-0.5, 0, 0] });
    // The bulkhead at the end of the hold, with a door for people
    b.box(12, 14, 0.8, [0, 11, d / 2 + 0.1], { color: DARK, bevel: 0.2 }).box(3, 5, 0.5, [10, 6.6, d / 2 + 0.4], { color: OCHRE, bevel: 0.1 });
    g.box(2.2, 0.5, 0.3, [10, 9.8, d / 2 + 0.6], { color: 0x90ffb0 }).box(8, 0.5, 0.3, [0, 19, d / 2 + 0.6], { color: LAMP });
    both((s) => g.box(1.4, 1.4, 0.4, [s * 9, 9, -d * 0.5], { color: 0xfff4d8 }));
    return { metal: b.build(), glow: g.build() };
  },
  nacelle() {
    const { w, d, h } = BUILDINGS.nacelle;
    const b = new ShapeBuilder(7).box(w * 0.8, h * 0.6, d, [0, h * 0.62, 0], { color: STEEL, bevel: 1.2, front: [0.8, 0.7] }).box(w * 0.86, 2, d * 0.5, [0, h * 0.8, 0], { color: RUST, bevel: 0.3 });
    for (const z of [-6.5, 6.5]) b.lathe([[3.4, 6], [4.4, 3], [5.6, 0], [5, 0], [3.4, 3.2], [0, 4]], [0, 0.4, z], { color: 0x4a5150, sides: 16 });
    return { metal: b.build(), glow: new ShapeBuilder().cylinder(2.6, 0.3, [0, 3, -6.5], { color: 0x9fd0ff, sides: 14 }).cylinder(2.6, 0.3, [0, 3, 6.5], { color: 0x9fd0ff, sides: 14 }).box(0.5, 0.8, 3, [w * 0.41, h * 0.6, 0], { color: LAMP }).box(0.5, 0.8, 3, [-w * 0.41, h * 0.6, 0], { color: LAMP }).build() };
  },
  span() {
    // A plate girder road for something that weighs as much as a town
    const { w, d, h } = BUILDINGS.span;
    const b = new ShapeBuilder(8).box(w, 1.6, d, [0, h - 0.8, 0], { color: 0x646d69, bevel: 0.2 });
    const g = new ShapeBuilder();
    for (let i = -3; i <= 3; i++) b.box(1.6, h, d, [i * 10, h / 2 - 1.6, 0], { color: i % 2 ? 0x4b5452 : RUST, bevel: 0.1 });
    for (let i = -2; i <= 2; i++) b.box(w, 2.6, 1.2, [0, h - 3.6, i * 8], { color: 0x59625f, bevel: 0.1 });
    both((s) => {
      b.box(1, 2.6, d, [s * (w / 2 - 0.6), h + 1.2, 0], { color: OCHRE, bevel: 0.1 }).box(8, 0.2, d - 1, [s * 27, h + 0.04, 0], { color: 0x4b5452, bevel: 0 });
      for (let i = -1; i <= 1; i++) g.box(0.6, 0.6, 0.6, [s * (w / 2 - 0.6), h + 2.9, i * 11], { color: LAMP });
    });
    return { metal: b.build(), glow: g.build() };
  },
  trestle() {
    const { w, d, h } = BUILDINGS.trestle;
    const b = new ShapeBuilder(8).box(w, 3, d, [0, h - 1.5, 0], { color: 0x59625f, bevel: 0.4 }).box(w * 0.9, 5, d * 1.3, [0, 1, 0], { color: 0x6c7470, bevel: 0.5 });
    for (let i = 0; i < 4; i++) b.box(5, h, d * 0.8, [(i - 1.5) * 16, h / 2, 0], { color: i % 2 ? 0x7c857e : 0x8e968d, bevel: 0.6, top: [0.76, 0.8] });
    for (let i = 0; i < 3; i++) both((s) => b.box(1.2, Math.hypot(16, h * 0.42), 1.2, [(i - 1) * 16, h * 0.56, s * 0.6], { color: RUST, rot: [0, 0, s * Math.atan2(16, h * 0.42)], bevel: 0 }));
    return { metal: b.build(), glow: new ShapeBuilder().box(1.6, 0.8, 0.4, [0, h * 0.8, d * 0.45], { color: RED }).build() };
  },
} satisfies Record<string, () => Parts>;
