import { BUILDINGS } from '../sim/arena';
import { createRandom } from '../sim/vec';
import type { Parts } from './Buildings';
import { ShapeBuilder } from './shapes';

/** Houses of the plain: whitewash, straw and grey timber. */

const LIME = 0xc9c1ae;
const STRAW = 0x9c8248;
const THATCH = 0x6e5f42;
const TIMBER = 0x5c5146;
const DARK = 0x2e2924;
const WARM = 0xffc070;

/** A roof with two slopes, its ridge along X */
const roof = (b: ShapeBuilder, w: number, d: number, y: number, h: number, color: number) => b.box(w, h, d, [0, y + h / 2, 0], { color, top: [0.94, 0.05], bevel: 0.12 });

export const FARM = {
  cottage() {
    const { w, d, h } = BUILDINGS.cottage;
    const wall = h * 0.46;
    const b = new ShapeBuilder(9).box(w, wall + 2, d, [0, wall / 2 - 1, 0], { color: LIME, bevel: 0.1 }).box(w + 0.2, 0.9, d + 0.2, [0, 0.4, 0], { color: 0x8a8272, bevel: 0.05 });
    roof(b, w + 1.6, d + 2, wall - 0.2, h - wall, THATCH);
    b.box(1.3, h * 0.42, 1.3, [w * 0.2, h * 0.9, 0], { color: 0x7c5a48, bevel: 0.08 }).box(1.5, 2.5, 0.2, [0, 1.25, -d / 2 - 0.05], { color: TIMBER, bevel: 0.03 });
    const g = new ShapeBuilder();
    for (const s of [-1, 1]) for (const f of [-1, 1]) {
      b.box(1.7, 1.6, 0.14, [s * w * 0.3, wall * 0.55, f * (d / 2 + 0.04)], { color: DARK, bevel: 0.02 });
      if (s * f > 0) g.box(1.2, 1.1, 0.1, [s * w * 0.3, wall * 0.55, f * (d / 2 + 0.1)], { color: WARM });
    }
    return { metal: b.build(), glow: g.build() };
  },
  barn() {
    const { w, d, h } = BUILDINGS.barn;
    const wall = h * 0.5;
    const b = new ShapeBuilder(9).box(w, wall + 2, d, [0, wall / 2 - 1, 0], { color: TIMBER, bevel: 0.1 });
    for (let i = 0; i < 9; i++) for (const f of [-1, 1]) b.box(0.22, wall, 0.2, [(i - 4) * (w / 9), wall / 2, f * (d / 2 + 0.05)], { color: i % 2 ? 0x4c4339 : 0x6b5f52, bevel: 0 });
    b.box(w * 0.26, wall * 0.86, 0.3, [0, wall * 0.43, -d / 2 - 0.08], { color: DARK, bevel: 0.03 });
    roof(b, w + 1.4, d + 2, wall - 0.2, h - wall, 0x57493a);
    return { metal: b.build() };
  },
  rick() {
    const { w, h } = BUILDINGS.rick;
    const b = new ShapeBuilder(5).cylinder(w * 0.42, h * 0.6 + 1, [0, h * 0.3 - 0.5, 0], { color: STRAW, sides: 11, cone: 1.14 }).cylinder(w * 0.52, h * 0.44, [0, h * 0.78, 0], { color: 0x87703f, sides: 11, cone: 0.08 });
    return { metal: b.cylinder(0.1, h * 0.3, [0, h * 1.02, 0], { color: TIMBER, sides: 5 }).build() };
  },
  // The body only; its sails turn and are drawn by `Mills`.
  mill() {
    const { w, h } = BUILDINGS.mill;
    const b = new ShapeBuilder(9).cylinder(w * 0.5, h * 0.8 + 2, [0, h * 0.4 - 1, 0], { color: LIME, sides: 12, cone: 0.66 }).cylinder(w * 0.62, 0.5, [0, h * 0.3, 0], { color: TIMBER, sides: 12 })
      .cylinder(w * 0.37, h * 0.2, [0, h * 0.9, 0], { color: THATCH, sides: 12, cone: 0.2 }).barrel(0.45, 3, [0, MILL.hub, -w * 0.2], { color: DARK, sides: 8 });
    const g = new ShapeBuilder().box(1.1, 1.5, 0.3, [0, h * 0.5, -w * 0.4], { color: WARM });
    return { metal: b.box(1.9, 3.2, 0.5, [0, 1.6, -w * 0.48], { color: TIMBER, bevel: 0.04 }).build(), glow: g.build() };
  },
  // A chapel of wood with a slim tower
  chapel() {
    const { w, d, h } = BUILDINGS.chapel;
    const wall = h * 0.26;
    const b = new ShapeBuilder(9).box(w, wall + 2, d, [0, wall / 2 - 1, 0], { color: LIME, bevel: 0.1 });
    // Its ridge runs along Z.
    b.box(w + 1.4, h * 0.2, d + 1, [0, wall + h * 0.1, 0], { color: 0x4a4640, top: [0.05, 0.95], bevel: 0.1 });
    b.box(w * 0.5, h * 0.62, w * 0.5, [0, h * 0.31, -d / 2 + 1], { color: LIME, bevel: 0.1 }).box(w * 0.62, h * 0.38, w * 0.62, [0, h * 0.8, -d / 2 + 1], { color: 0x3c3a38, top: [0.04, 0.04], bevel: 0.05 })
      .box(1.8, 3, 0.3, [0, 1.5, -d / 2 - w * 0.25 + 0.95], { color: TIMBER, bevel: 0.03 });
    const g = new ShapeBuilder();
    for (const s of [-1, 1]) for (let i = 0; i < 3; i++) g.box(0.12, 2.4, 1, [s * (w / 2 + 0.05), wall * 0.55, (i - 0.6) * d * 0.24], { color: WARM });
    return { metal: b.build(), glow: g.build() };
  },
} satisfies Record<string, () => Parts>;

/** Height of the axle of a mill and length of its sails */
export const MILL = { hub: 17.4, sail: 11 } as const;

/** Four sails around the origin, in the XY plane: lattice with cloth that is torn here and there */
export function sails(): ReturnType<ShapeBuilder['build']> {
  const random = createRandom(4);
  const b = new ShapeBuilder(5);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    const put = (along: number, across: number, w: number, h: number, color: number) => b.box(w, h, 0.14, [-Math.sin(a) * along + Math.cos(a) * across, Math.cos(a) * along + Math.sin(a) * across, 0], { color, rot: [0, 0, a], bevel: 0 });
    put(MILL.sail / 2, 0, 0.34, MILL.sail, TIMBER);
    for (let k = 0; k < 6; k++) {
      put(2.6 + k * 1.5, 1.1, 2.2, 0.12, TIMBER);
      if (random() < 0.75) put(3.3 + k * 1.5, 1.15, 2, 1.36, k % 2 ? 0xb5aa90 : 0xa79c84);
    }
  }
  return b.build();
}
