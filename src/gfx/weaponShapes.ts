import type { Hardpoint } from '../sim/chassis';
import { barrelLength } from '../sim/unit';
import { WEAPONS, type WeaponId, type WeaponSpec } from '../sim/weapons';
import { beamColor } from './Effects';
import type { Paint } from './mechShapes';
import type { ShapeBuilder } from './shapes';

export const METAL = 0x5c6066;
export const DARK = 0x26282b;
export const BLACK = 0x101113;
const BRASS = 0xa06a38;

/** Metal, lights and paint of the machine that carries the weapon */
interface Kit {
  b: ShapeBuilder;
  g: ShapeBuilder;
  p: Paint;
  /** Length of the barrel, where the shots leave */
  l: number;
  w: WeaponSpec;
}
/** Drawn around its hardpoint, pointing to -Z. `wide` is what it needs across, so that several of them fit side by side. */
interface Model {
  wide: number;
  draw(k: Kit): void;
}

/** Points around the barrel */
const around = (n: number, r: number, turn = 0) => Array.from({ length: n }, (_, i) => [Math.cos(turn + (i / n) * Math.PI * 2) * r, Math.sin(turn + (i / n) * Math.PI * 2) * r] as const);
const breech = ({ b, p }: Kit, size: number, length = 1) => b.box(size, size, length, [0, 0, 0.1], { color: p.second });

const shade = (color: number, k: number) => ((((color >> 16) & 255) * k) << 16) | ((((color >> 8) & 255) * k) << 8) | ((color & 255) * k);
/** Dark glass deep in the muzzle with a small spark in its middle; the weapon is loud enough when it fires. */
const lens = ({ b, g, l }: Kit, r: number, color: number, x = 0, y = 0, z = -l) => {
  b.barrel(r, 0.03, [x, y, z], { color: BLACK, sides: 14 });
  g.barrel(r * 0.72, 0.015, [x, y, z - 0.03], { color: shade(color, 0.32), sides: 12 }).barrel(r * 0.3, 0.012, [x, y, z - 0.045], { color: shade(color, 0.9), sides: 8 });
};

/** Every weapon has a front of its own, because a mount hides its back. */
const GUNS: Partial<Record<WeaponId, Model>> = {
  // One thin barrel, two rings, and a thick one with cooling fins
  laserS: { wide: 0.4, draw(k) {
    breech(k, 0.36).barrel(0.1, k.l, [0, 0, 0], { color: METAL }).barrel(0.16, 0.26, [0, 0, -k.l + 0.24], { color: DARK });
    lens(k, 0.13, beamColor(k.w));
  } },
  laserM: { wide: 0.46, draw(k) {
    breech(k, 0.44).barrel(0.14, k.l, [0, 0, 0], { color: METAL }).box(0.12, 0.14, k.l * 0.62, [0, 0.2, -k.l * 0.42], { color: k.p.second });
    for (const at of [0.44, 0.64, 0.98]) k.b.barrel(0.21, 0.16, [0, 0, -k.l * at + 0.14], { color: DARK });
    lens(k, 0.18, beamColor(k.w));
  } },
  laserL: { wide: 0.86, draw(k) {
    breech(k, 0.7).barrel(0.22, k.l, [0, 0, 0], { color: METAL }).barrel(0.3, 0.4, [0, 0, -k.l + 0.38], { color: DARK, cone: 1.18 });
    for (let i = 0; i < 7; i++) k.b.barrel(0.4, 0.07, [0, 0, -0.78 - i * 0.17], { color: i % 2 ? METAL : DARK, sides: 14 });
    lens(k, 0.31, beamColor(k.w));
  } },
  pulse: { wide: 0.8, draw(k) {
    breech(k, 0.66);
    for (const [x, y] of around(3, 0.2, Math.PI / 2)) {
      k.b.barrel(0.1, k.l, [x, y, 0], { color: METAL, sides: 8 }).barrel(0.14, 0.3, [x, y, -k.l + 0.28], { color: DARK, sides: 10 });
      lens(k, 0.12, beamColor(k.w), x, y);
    }
    k.b.barrel(0.38, 0.22, [0, 0, -0.78], { color: DARK, sides: 6 }).barrel(0.34, 0.14, [0, 0, -k.l * 0.68], { color: DARK, sides: 6 });
  } },
  // An open fork with the beam between its arms
  beam: { wide: 0.8, draw(k) {
    breech(k, 0.7).barrel(0.26, 0.4, [0, 0, -0.6], { color: DARK });
    for (const s of [-1, 1]) k.b.box(0.13, 0.36, k.l - 0.5, [s * 0.3, 0, -k.l / 2 - 0.25], { color: k.p.main, front: [1, 0.5] }).box(0.2, 0.16, 0.4, [s * 0.22, 0, -k.l + 0.2], { color: DARK });
    k.g.barrel(0.07, k.l - 0.9, [0, 0, -0.9], { color: shade(beamColor(k.w), 0.6), sides: 8 });
  } },
  // A round chamber behind a flared muzzle
  plasma: { wide: 0.96, draw(k) {
    breech(k, 0.7).barrel(0.44, 0.34, [0, 0, -0.7], { color: k.p.second, sides: 16, cone: 0.9 }).barrel(0.44, 0.34, [0, 0, -1.2], { color: k.p.second, sides: 16, cone: 0.6 })
      .barrel(0.21, k.l - 0.3, [0, 0, 0], { color: METAL }).barrel(0.25, 0.6, [0, 0, -k.l + 0.58], { color: DARK, cone: 1.65, sides: 14 });
    k.g.barrel(0.42, 0.18, [0, 0, -1.03], { color: 0x3a6890, sides: 16 });
    lens(k, 0.38, 0x90d0ff);
  } },
  // The bearings of six barrels, which are drawn by `barrels` because they turn
  laserR: { wide: 1, draw({ b, p, l }) {
    b.box(0.8, 0.72, 1, [0, 0, 0.1], { color: p.second }).barrel(0.44, 0.4, [0, 0, -0.42], { color: p.main, sides: 14 });
    for (const at of [0.46, 0.9]) for (const [x, y] of around(8, 0.4)) b.box(0.32 * (Math.abs(y) / 0.4) + 0.06, 0.32 * (Math.abs(x) / 0.4) + 0.06, 0.13, [x, y, -l * at], { color: DARK, bevel: 0.02 });
    for (const s of [-1, 1]) b.box(0.08, 0.16, l * 0.5, [s * 0.42, 0, -l * 0.68], { color: p.second });
  } },
  prism: { wide: 1.2, draw({ b, g, p, l }) {
    b.box(0.9, 0.7, 1.4, [0, 0, 0.1], { color: p.main }).barrel(0.2, l * 0.7, [0, 0, 0], { color: METAL }).box(1.2, 0.5, 0.7, [0, 0, -l * 0.7], { color: DARK });
    [0xff4040, 0xffc040, 0x50ff60, 0x40b0ff, 0xb060ff].forEach((color, i) => g.box(0.15, 0.24, 0.06, [(i - 2) * 0.21, 0, -l * 0.7 - 0.35], { color: shade(color, 0.42) }));
  } },
  arc: { wide: 0.72, draw({ b, g, p, l }) {
    b.box(0.5, 0.5, 1, [0, 0, 0.1], { color: p.second }).barrel(0.12, l, [0, 0, 0], { color: METAL });
    for (let i = 0; i < 4; i++) b.barrel(0.36 - i * 0.045, 0.11, [0, 0, -l * (0.32 + i * 0.16)], { color: BRASS });
    g.barrel(0.17, 0.3, [0, 0, -l], { color: 0x4a7098, sides: 8 });
  } },
  flame: { wide: 0.56, draw({ b, g, p, l }) {
    b.box(0.46, 0.46, 1.1, [0, 0, 0.1], { color: p.second }).barrel(0.11, l, [0, 0.06, 0], { color: METAL }).barrel(0.14, l * 0.4, [0, -0.2, -0.55], { color: 0xb04a30 }).barrel(0.16, 0.42, [0, 0.06, -l + 0.4], { color: DARK, cone: 1.5 });
    g.barrel(0.06, 0.1, [0, -0.13, -l + 0.1], { color: 0xffa040, sides: 6 });
  } },
  // Two cold bottles beside a thin nozzle
  cryo: { wide: 0.96, draw(k) {
    const { b, g, l } = k;
    b.box(0.8, 0.6, 1.2, [0, 0, 0.1], { color: DARK }).barrel(0.12, l, [0, 0, 0], { color: METAL }).barrel(0.13, 0.4, [0, 0, -l + 0.4], { color: DARK, cone: 1.8 });
    lens(k, 0.21, 0x90e4ff);
    for (const s of [-1, 1]) {
      b.barrel(0.19, l * 0.42, [s * 0.29, 0, -0.55], { color: 0xc8d8e0 }).barrel(0.19, 0.16, [s * 0.29, 0, -0.55 - l * 0.42], { color: 0xc8d8e0, cone: 0.4 });
      g.barrel(0.2, 0.07, [s * 0.29, 0, -0.95], { color: 0x4a7e90 });
    }
  } },
  // A wide open mouth
  vortex: { wide: 1.12, draw({ b, g, p, l }) {
    b.box(0.8, 0.74, 1.2, [0, 0, 0.1], { color: p.main }).barrel(0.3, l * 0.7, [0, 0, 0], { color: METAL }).barrel(0.38, l * 0.42, [0, 0, -l * 0.58], { color: DARK, cone: 1.42, sides: 18 });
    for (const [x, y] of around(4, 0.42, Math.PI / 4)) b.box(0.1, 0.1, l * 0.5, [x * 0.9, y * 0.9, -l * 0.55], { color: p.second });
    b.barrel(0.5, 0.03, [0, 0, -l], { color: BLACK, sides: 18 });
    g.barrel(0.42, 0.015, [0, 0, -l - 0.03], { color: 0x24103e, sides: 18 }).barrel(0.25, 0.015, [0, 0, -l - 0.045], { color: 0x4c2288, sides: 14 }).barrel(0.1, 0.015, [0, 0, -l - 0.06], { color: 0xb080f0, sides: 10 });
  } },
  // Dishes that grow towards the front
  pulsar: { wide: 1.02, draw({ b, g, p, l }) {
    b.box(0.7, 0.66, 1.2, [0, 0, 0.1], { color: p.main }).barrel(0.13, l, [0, 0, 0], { color: METAL });
    [0.24, 0.35, 0.47].forEach((r, i) => {
      const z = -l * (0.42 + i * 0.26);
      b.barrel(r * 0.6, 0.2, [0, 0, z + 0.2], { color: DARK, cone: 1 / 0.6, sides: 16 });
      g.barrel(r * 0.92, 0.03, [0, 0, z], { color: i === 2 ? 0x8a6428 : 0x6a4a20, sides: 16 });
    });
  } },

  // Five thin barrels that turn
  gun: { wide: 0.46, draw(k) {
    breech(k, 0.44);
    for (const [x, y] of around(5, 0.12)) k.b.barrel(0.05, k.l, [x, y, 0], { color: METAL, sides: 6 });
    k.b.barrel(0.19, 0.12, [0, 0, -k.l * 0.92], { color: DARK }).barrel(0.2, 0.2, [0, 0, -k.l * 0.42], { color: DARK });
  } },
  // Three thick ones in a sleeve, with a box of rounds beside them
  gunH: { wide: 0.92, draw(k) {
    breech(k, 0.6);
    for (const [x, y] of around(3, 0.16, Math.PI / 2)) k.b.barrel(0.1, k.l, [x, y, 0], { color: METAL, sides: 8 });
    k.b.barrel(0.31, k.l * 0.36, [0, 0, -0.5], { color: DARK, sides: 10 }).barrel(0.3, 0.16, [0, 0, -k.l * 0.86], { color: DARK, sides: 10 })
      .box(0.3, 0.5, 0.7, [0.42, -0.02, -0.95], { color: k.p.second }).box(0.16, 0.1, 0.5, [0.28, 0.24, -0.95], { color: 0xc8a030 });
  } },
  // Twin barrels
  cannonL: { wide: 0.8, draw(k) {
    breech(k, 0.64).box(0.66, 0.4, k.l * 0.3, [0, 0, -k.l * 0.36], { color: DARK });
    for (const s of [-1, 1]) k.b.barrel(0.1, k.l, [s * 0.2, 0, 0], { color: METAL }).box(0.26, 0.24, 0.34, [s * 0.2, 0, -k.l + 0.15], { color: DARK }).barrel(0.07, 0.02, [s * 0.2, 0, -k.l - 0.02], { color: BLACK, sides: 8 });
  } },
  // One very thick barrel with a broad brake
  cannonH: { wide: 0.96, draw(k) {
    breech(k, 0.78).barrel(0.27, k.l, [0, 0, 0], { color: METAL, sides: 14 }).barrel(0.39, k.l * 0.42, [0, 0, -0.4], { color: k.p.second, sides: 14, cone: 0.86 }).box(0.92, 0.48, 0.24, [0, 0, -k.l + 0.42], { color: DARK })
      .box(0.92, 0.48, 0.2, [0, 0, -k.l + 0.08], { color: DARK }).barrel(0.2, 0.03, [0, 0, -k.l], { color: BLACK });
  } },
  // Four short wide mouths
  scatter: { wide: 0.86, draw(k) {
    breech(k, 0.66).box(0.82, 0.78, 0.34, [0, 0, -k.l * 0.42], { color: DARK });
    for (const [x, y] of around(4, 0.27, Math.PI / 4)) k.b.barrel(0.17, k.l * 0.78, [x, y, 0], { color: METAL, sides: 10 }).barrel(0.12, 0.02, [x, y, -k.l * 0.78], { color: BLACK, sides: 8 });
  } },
  // A tube through square coils
  gauss: { wide: 0.84, draw(k) {
    breech(k, 0.78).barrel(0.15, k.l, [0, 0, 0], { color: METAL });
    for (let i = 0; i < 4; i++) k.b.box(0.78 - i * 0.07, 0.72 - i * 0.07, 0.24, [0, 0, -k.l * (0.31 + i * 0.2)], { color: i % 2 ? DARK : k.p.main });
    for (let i = 0; i < 3; i++) k.g.barrel(0.19, 0.16, [0, 0, -k.l * (0.38 + i * 0.2)], { color: 0x305c9c, sides: 8 });
  } },
  // Two open rails, longer than any other barrel but one
  lance: { wide: 0.96, draw({ b, g, p, l }) {
    b.box(0.9, 0.78, 1.5, [0, 0, 0.1], { color: p.main });
    for (const s of [-1, 1]) b.box(0.18, 0.56, l * 1.5, [s * 0.26, 0, -l * 0.75], { color: METAL, front: [1, 0.3] });
    for (const at of [0.3, 0.72]) b.box(0.86, 0.74, 0.18, [0, 0, -l * at], { color: DARK });
    g.box(0.14, 0.14, l * 1.35, [0, 0, -l * 0.75], { color: 0x90e0ff });
  } },
  rifle: { wide: 0.6, draw(k) {
    breech(k, 0.56, 1.2).barrel(0.1, k.l * 1.1, [0, 0, 0], { color: METAL }).barrel(0.2, k.l * 0.72, [0, 0, -k.l * 0.95], { color: DARK, sides: 12 }).box(0.14, 0.16, 0.7, [0, 0.33, -0.75], { color: DARK });
  } },
  sniper: { wide: 0.7, draw(k) {
    breech(k, 0.68, 1.2).barrel(0.14, k.l * 1.55, [0, 0, 0], { color: METAL }).barrel(0.25, k.l * 0.42, [0, 0, -0.3], { color: DARK }).box(0.5, 0.2, 0.5, [0, 0, -k.l * 1.5], { color: DARK }).box(0.2, 0.22, 0.9, [0, 0.36, -0.9], { color: DARK });
    k.g.barrel(0.08, 0.04, [0, 0.36, -1.36], { color: 0xff4030, sides: 8 });
  } },
  disc: { wide: 1.2, draw({ b, p, l }) {
    b.box(1.2, 0.4, l - 0.2, [0, -0.04, -l / 2], { color: p.main, bevel: 0.1 }).cylinder(0.5, 0.36, [0, 0.24, -1.0], { color: DARK, sides: 16 }).cylinder(0.3, 0.1, [0, 0.44, -1.0], { color: METAL, sides: 12 }).box(1.0, 0.13, 0.12, [0, -0.04, -l + 0.12], { color: BLACK });
  } },
  // A short pipe with a bottle of thermite on top
  thermite: { wide: 0.84, draw(k) {
    breech(k, 0.7).barrel(0.27, k.l * 0.8, [0, 0, 0], { color: METAL, sides: 12 }).barrel(0.31, 0.5, [0, 0, -k.l * 0.8 + 0.48], { color: DARK, cone: 1.25, sides: 12 }).axle(0.17, 0.72, [0, 0.27, -1.05], { color: 0xc06028 });
    lens(k, 0.36, 0xff8a30, 0, 0, -k.l * 0.8);
  } },

  saber: { wide: 0.6, draw({ b, g, p }) {
    b.box(0.62, 0.62, 1.1, [0, 0, 0.1], { color: p.second }).box(0.34, 0.86, 0.36, [0, 0, -0.6], { color: DARK }).barrel(0.16, 0.7, [0, 0, -0.5], { color: METAL }).box(0.13, 0.13, 4.6, [0, -0.3, -3], { color: METAL, bevel: 0.03 });
    g.box(0.1, 0.5, 5.2, [0, 0, -3.6], { color: 0x58d0ff, top: [1, 0.96], bevel: 0.03 }).box(0.05, 0.22, 5.6, [0, 0, -3.75], { color: 0xffffff, bevel: 0.02 });
  } },
  saw: { wide: 0.8, draw({ b, p }) {
    b.box(0.8, 0.9, 1.4, [0, 0, 0], { color: p.second }).box(0.5, 0.36, 0.6, [0, 0.6, -0.2], { color: 0xd8a020 }).barrel(0.09, 0.9, [0.3, 0.5, 0.5], { color: BLACK })
      .box(0.16, 0.78, 4.2, [0, 0, -2.7], { color: METAL, bevel: 0.05 }).axle(0.46, 0.18, [0, 0, -4.7], { color: METAL });
    // Teeth all around the bar
    for (let i = 0; i < 9; i++) for (const s of [-1, 1]) b.box(0.24, 0.24, 0.26, [0, s * 0.47, -0.95 - i * 0.44], { color: i % 2 ? 0xc8c8c0 : BLACK, rot: [0.7, 0, 0], bevel: 0.02 });
  } },
  hammer: { wide: 1.5, draw({ b, g, p }) {
    b.box(0.7, 0.7, 1.2, [0, 0, 0], { color: p.second }).barrel(0.2, 3, [0, 0, -0.4], { color: METAL }).box(1.5, 2.3, 1.5, [0, 0, -3.7], { color: DARK, bevel: 0.16 })
      .box(1.6, 0.34, 1.6, [0, 0.7, -3.7], { color: p.accent, bevel: 0.06 }).box(1.6, 0.34, 1.6, [0, -0.7, -3.7], { color: p.accent, bevel: 0.06 }).box(1.2, 1.9, 0.4, [0, 0, -4.6], { color: METAL, bevel: 0.1 });
    g.box(1.54, 0.12, 1.54, [0, 0, -3.7], { color: 0xff8030 });
  } },
};

type Spot = { x: number; y: number; z: number };

/** A gun or an arm weapon that has `room` metres across */
export function gunShape(b: ShapeBuilder, g: ShapeBuilder, id: WeaponId, at: Spot, p: Paint, room = Infinity): void {
  const model = GUNS[id]!;
  const w = WEAPONS[id];
  const k = Math.min(1, room / model.wide);
  b.from(at, k);
  g.from(at, k);
  model.draw({ b, g, p, w, l: barrelLength(w) });
  b.from();
  g.from();
}

/** Six barrels that turn around the origin, and the skin that shines when they are hot; as thick as the gun around them */
export function barrels(id: WeaponId, b: ShapeBuilder, heat: ShapeBuilder, room = Infinity): void {
  const l = barrelLength(WEAPONS[id]);
  const k = Math.min(1, room / GUNS[id]!.wide);
  b.from({ x: 0, y: 0, z: 0 }, k);
  heat.from({ x: 0, y: 0, z: 0 }, k);
  b.barrel(0.12, l * 0.94, [0, 0, 0], { color: DARK, sides: 8 });
  for (const [x, y] of around(6, 0.23)) {
    b.barrel(0.085, l * 0.93, [x, y, -0.1], { color: METAL, sides: 8 }).barrel(0.1, 0.2, [x, y, -l + 0.16], { color: 0xc09038, sides: 8 }).barrel(0.055, 0.02, [x, y, -l - 0.035], { color: BLACK, sides: 6 });
    heat.barrel(0.106, l * 0.34, [x, y, -l * 0.67], { color: 0xff5a18, sides: 8 }).barrel(0.092, l * 0.3, [x, y, -l * 0.4], { color: 0x702008, sides: 8 });
  }
  b.from();
  heat.from();
}

/** Cover at the end of an arm: guns stick out of its dark opening, and without any it is closed. */
export function cuff(b: ShapeBuilder, h: Hardpoint, wide: number, empty: boolean, p: Paint): void {
  b.from(h.at);
  b.box(wide + 0.14, 0.72, 0.9, [0, 0, -0.32], { color: p.second, bevel: 0.09 }).box(wide - 0.06, 0.54, 0.1, [0, 0, -0.75], { color: empty ? p.main : BLACK, bevel: 0.03 });
  if (empty) for (const s of [-1, 1]) for (const v of [-1, 1]) b.barrel(0.045, 0.05, [s * (wide / 2 - 0.14), v * 0.17, -0.79], { color: METAL, sides: 6 });
  b.from();
}

/** Width of a launcher for the cells of its hardpoint. Each cell is half a metre high. */
const RACK = { 1: 1.1, 2: 1.45, 3: 1.76 } as const;
export const RACK_CELL = 0.5;
const FACE = -0.95;

/** Launchers of one hardpoint share a box that is always equally large. Armor covers what they leave free. */
export function rackShape(b: ShapeBuilder, h: Hardpoint, list: readonly { id: WeaponId; at: Spot }[], p: Paint): void {
  if (!list.length) return;
  const wide = RACK[h.size];
  const tall = h.size * RACK_CELL;
  b.from(h.at);
  b.box(wide + 0.16, tall + 0.16, 2.1, [0, 0, FACE + 1.09], { color: p.main, bevel: 0.1 }).box(wide + 0.24, 0.12, 1.2, [0, tall / 2 + 0.06, 0.2], { color: p.second }).box(wide - 0.3, tall * 0.7, 0.2, [0, 0, FACE + 2.16], { color: DARK });
  for (const s of [-1, 1]) b.box(0.1, tall * 0.62, 1.3, [s * (wide / 2 + 0.09), 0, 0.1], { color: p.second });
  // Covers above and below
  const used = list.reduce((n, w) => n + WEAPONS[w.id].size, 0);
  const free = ((h.size - used) * RACK_CELL) / 2;
  if (free > 0) for (const s of [-1, 1]) b.box(wide - 0.04, free - 0.05, 0.12, [0, s * (tall / 2 - free / 2), FACE], { color: p.second, bevel: 0.04 });
  for (const { id, at } of list) {
    const w = WEAPONS[id];
    b.from({ ...at, z: at.z + FACE });
    front(b, id, w, wide - 0.06, w.size * RACK_CELL - 0.04, p);
  }
  b.from();
}

/** What a launcher shows to the enemy. The mouths lie at z = 0. */
function front(b: ShapeBuilder, id: WeaponId, w: WeaponSpec, wide: number, tall: number, p: Paint): void {
  if (id !== 'mortar') b.box(wide, tall, 0.1, [0, 0, 0.02], { color: DARK, bevel: 0.02 });
  if (id === 'buster') {
    // One warhead as large as the box
    const r = tall * 0.42;
    b.barrel(r + 0.08, 0.3, [0, 0, 0.1], { color: METAL, sides: 18 }).barrel(r, 0.45, [0, 0, 0], { color: 0xb8932c, sides: 16 }).barrel(r, 0.55, [0, 0, -0.45], { color: 0xb8932c, sides: 16, cone: 0.35 }).barrel(r * 0.35, 0.16, [0, 0, -1], { color: DARK, sides: 10 });
    return;
  }
  if (id === 'torpedo') {
    const r = Math.min(tall, wide / 2) * 0.4;
    for (const s of [-1, 1]) b.barrel(r + 0.06, 0.9, [(s * wide) / 4, 0, 0.1], { color: p.main, sides: 14 }).barrel(r, 0.12, [(s * wide) / 4, 0, -0.76], { color: 0x3a6a80, sides: 14 }).barrel(r, 0.26, [(s * wide) / 4, 0, -0.88], { color: 0x3a6a80, sides: 14, cone: 0.45 });
    return;
  }
  if (id === 'mortar') {
    // Three stubby tubes that point upwards
    b.box(wide, tall, 0.1, [0, 0, 0.08], { color: BLACK, bevel: 0.02 });
    for (const s of [-1, 0, 1]) b.cylinder(0.19, 1.5, [s * wide * 0.31, 0.24, -0.2], { color: METAL, sides: 12, rot: [-0.7, 0, 0] }).cylinder(0.23, 0.22, [s * wide * 0.31, 0.72, -0.6], { color: DARK, sides: 12, rot: [-0.7, 0, 0] }).cylinder(0.15, 0.03, [s * wide * 0.31, 0.83, -0.69], { color: BLACK, sides: 10, rot: [-0.7, 0, 0] });
    return;
  }
  // Rows of tubes, as wide as the number allows
  const n = w.salvo;
  const pitch = (cols: number) => Math.min(wide / (cols + (id === 'swarm' ? 0.5 : 0)), tall / Math.ceil(n / cols));
  const cols = Array.from({ length: n }, (_, i) => i + 1).reduce((a, c) => (n % c === 0 && pitch(c) > pitch(a) + 1e-6 ? c : a), 1);
  const rows = n / cols;
  const d = pitch(cols);
  const [dx, dy] = [Math.min(wide / (cols + (id === 'swarm' ? 0.5 : 0)), d * 1.25), Math.min(tall / rows, d * 1.25)];
  const r = d * 0.42;
  for (let i = 0; i < n; i++) {
    const row = Math.floor(i / cols);
    const x = ((i % cols) - (cols - 1) / 2) * dx + (id === 'swarm' ? (row % 2 ? 0.25 : -0.25) * dx : 0);
    const y = (row - (rows - 1) / 2) * dy;
    // Rockets sit deep in open pipes, guided missiles look out, swarms lie in a honeycomb.
    if (id === 'rockets6') b.barrel(r, 0.14, [x, y, 0], { color: METAL, sides: 10 }).barrel(r * 0.78, 0.02, [x, y, -0.13], { color: BLACK, sides: 10 }).barrel(r * 0.42, 0.05, [x, y, -0.13], { color: 0xb04a30, sides: 6, cone: 0.4 });
    else if (id === 'swarm') b.barrel(r, 0.1, [x, y, 0], { color: BLACK, sides: 6 }).barrel(r * 0.6, 0.14, [x, y, -0.06], { color: 0xd08830, sides: 6, cone: 0.3 });
    else b.barrel(r, 0.06, [x, y, -0.01], { color: BLACK, sides: 10 }).barrel(r * 0.72, 0.26, [x, y, -0.05], { color: 0xc4c0b0, sides: 8, cone: 0.25 });
  }
}
