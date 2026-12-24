import type { Paint } from './mechShapes';
import type { ShapeBuilder } from './shapes';

/**
 * Walkers of the plain: a riveted boiler on the legs of an ordinary mech, with a firebox, a stack and a lookout's hut.
 * They take the place of the torso and the arms of a chassis; its hardpoints stay where they are, so shots still leave the barrels.
 */

const IRON = 0x3c3a36;
const BLACK = 0x1c1a18;
const BRASS = 0x9a7a40;
const FIRE = 0xff7a28;
const LAMP = 0xffd890;

type Torso = (b: ShapeBuilder, g: ShapeBuilder, p: Paint) => void;
type Arm = (b: ShapeBuilder, side: number, p: Paint) => void;

/** Mouth of the stack in torso space, where the smoke comes out */
export const STACKS: Record<string, { x: number; y: number; z: number }> = { sakal: { x: 0.95, y: 6.1, z: 0.9 }, kolos: { x: 1.5, y: 8.6, z: 1.3 } };

/** Barrel of a boiler that lies along Z, with bands and rows of rivets */
function boiler(b: ShapeBuilder, r: number, from: number, to: number, y: number, p: Paint): void {
  const [length, middle] = [to - from, (from + to) / 2];
  b.barrel(r, length, [0, y, to], { color: p.main, sides: 18 });
  for (let i = 0; i < 4; i++) b.barrel(r + 0.09, 0.2, [0, y, from + 0.25 + (i / 3) * (length - 0.3)], { color: IRON, sides: 18 });
  for (let i = 0; i < 3; i++) for (let k = 0; k < 10; k++) {
    const a = (k / 10) * Math.PI * 2;
    b.box(0.12, 0.12, 0.12, [Math.sin(a) * (r + 0.04), y + Math.cos(a) * (r + 0.04), from + 0.6 + (i / 3) * (length - 0.3)], { color: IRON, bevel: 0 });
  }
  // The dome for the steam, and a walkway along both sides
  b.cylinder(r * 0.34, r * 0.5, [0, y + r * 1.12, middle - length * 0.08], { color: BRASS, sides: 12 });
  for (const s of [-1, 1]) b.box(0.5, 0.1, length * 0.9, [s * (r + 0.2), y - r * 0.1, middle], { color: p.second, bevel: 0.02 });
}

/** Door of the firebox, hot around its edges */
function firebox(b: ShapeBuilder, g: ShapeBuilder, r: number, y: number, z: number): void {
  b.barrel(r * 0.98, 0.3, [0, y, z], { color: IRON, sides: 18 }).barrel(r * 0.56, 0.24, [0, y, z - 0.26], { color: BLACK, sides: 14 }).box(r * 1.1, 0.12, 0.12, [0, y, z - 0.52], { color: BRASS, bevel: 0.02 });
  for (let i = -1; i <= 1; i++) g.box(r * 0.5, 0.09, 0.06, [0, y + i * r * 0.24 - r * 0.02 + 0.1, z - 0.53], { color: FIRE });
}

function stack(b: ShapeBuilder, at: { x: number; y: number; z: number }, foot: number, r: number): void {
  const h = at.y - foot;
  b.cylinder(r, h, [at.x, foot + h / 2, at.z], { color: BLACK, sides: 12, cone: 0.86 }).cylinder(r * 1.35, 0.35, [at.x, at.y - 0.18, at.z], { color: IRON, sides: 12 }).cylinder(r * 1.1, 0.16, [at.x, foot + h * 0.45, at.z], { color: BRASS, sides: 12 });
}

/** A hut of planks and plates with narrow windows */
function hut(b: ShapeBuilder, g: ShapeBuilder, w: number, h: number, d: number, y: number, z: number, p: Paint): void {
  b.box(w, h, d, [0, y + h / 2, z], { color: p.second, bevel: 0.06 }).box(w + 0.5, 0.16, d + 0.6, [0, y + h + 0.06, z], { color: IRON, bevel: 0.04, top: [0.9, 0.9] });
  for (const s of [-1, 1]) {
    g.box(w * 0.3, h * 0.22, 0.06, [s * w * 0.23, y + h * 0.62, z - d / 2 - 0.03], { color: LAMP });
    b.box(0.06, h * 0.3, d * 0.5, [s * (w / 2 + 0.03), y + h * 0.6, z], { color: BLACK, bevel: 0 });
  }
}

export const BOILER_TORSO: Partial<Record<string, Torso>> = {
  // A light one: a small boiler with a hut behind it, like a cart that has learnt to walk
  sakal(b, g, p) {
    b.box(1.7, 0.9, 1.6, [0, 0.45, 0], { color: IRON }).box(2.6, 0.3, 3.2, [0, 0.98, 0.1], { color: p.second, bevel: 0.05 });
    boiler(b, 1.25, -1.9, 1.3, 2.4, p);
    firebox(b, g, 1.25, 2.4, -1.86);
    hut(b, g, 1.9, 1.5, 1.3, 3.5, 0.5, p);
    stack(b, STACKS.sakal!, 3.2, 0.24);
    b.axle(0.4, 4.4, [0, 2.3, 0], { color: IRON }).box(1.9, 1.3, 0.9, [0, 1.9, 1.9], { color: p.accent, bevel: 0.08 });
    g.box(0.34, 0.34, 0.1, [-0.9, 1.35, -1.98], { color: LAMP });
  },
  // A heavy one: a locomotive's boiler high above the ground, armour nailed on where it was needed
  kolos(b, g, p) {
    b.box(2.6, 1.1, 2.4, [0, 0.5, 0], { color: IRON }).box(4.2, 0.4, 4.8, [0, 1.2, 0.1], { color: p.second, bevel: 0.08 });
    boiler(b, 2.05, -2.6, 2.1, 3.3, p);
    firebox(b, g, 2.05, 3.3, -2.55);
    hut(b, g, 2.7, 1.8, 1.9, 5.2, 0.35, p);
    stack(b, STACKS.kolos!, 4.6, 0.36);
    stack(b, { x: -1.5, y: 7.4, z: 1.3 }, 4.6, 0.3);
    b.axle(0.62, 6.4, [0, 3.1, 0], { color: IRON, sides: 14 })
      // Coal behind, and plates before the lower half of the boiler
      .box(3.2, 1.9, 1.3, [0, 2.5, 2.8], { color: p.second, bevel: 0.1 }).box(2.8, 0.5, 1.0, [0, 3.6, 2.8], { color: BLACK, bevel: 0.2 });
    for (const s of [-1, 1]) {
      b.box(1.7, 1.5, 0.22, [s * 1.05, 1.95, -2.95], { color: s > 0 ? p.main : p.accent, rot: [-0.18, s * 0.16, 0], bevel: 0.04 }).cylinder(0.12, 3.8, [s * 2.2, 3.4, 1.2], { color: BRASS, sides: 7, rot: [Math.PI / 2, 0, 0] });
      g.box(0.44, 0.44, 0.1, [s * 1.7, 1.5, -2.5], { color: LAMP });
    }
  },
};

/** Shoulder of cast iron, a piston for a forearm, and a shield of plate before the gun */
const arm = (r: number, x: number, shoulder: number, gun: number): Arm => (b, s, p) => {
  b.axle(r * 1.15, r * 1.5, [s * x, shoulder, 0], { color: IRON, sides: 14 }).axle(r * 0.5, r * 1.9, [s * x, shoulder, 0], { color: BRASS, sides: 10 })
    .cylinder(r * 0.42, shoulder - gun, [s * x, (shoulder + gun) / 2, 0.1], { color: IRON, sides: 9 })
    .box(r * 1.7, r * 1.7, r * 3, [s * x, gun, 0.2], { color: p.main, bevel: 0.08 }).box(r * 2.6, r * 2.9, 0.16, [s * x, gun + r * 0.2, -r * 1.5], { color: p.second, rot: [-0.12, 0, 0], bevel: 0.04 });
};
export const BOILER_ARM: Partial<Record<string, Arm>> = { sakal: arm(0.52, 2.5, 2.4, 0.85), kolos: arm(0.8, 3.6, 3.2, 0.8) };
