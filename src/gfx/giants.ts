import { BUILDINGS } from '../sim/arena';
import type { Parts } from './Buildings';
import { ShapeBuilder } from './shapes';

/** The large structures of Verdigris. What moves on them is drawn by Machines. */

const STEEL = 0x8e9690;
const PALE = 0xb9bfb2;
const RUST = 0x9a5a34;
const OCHRE = 0xb07a44;
const DARK = 0x3c4344;
const LAMP = 0xffc070;
const RED = 0xff2a14;

const TAU = Math.PI * 2;
const ring = (n: number, r: number, visit: (x: number, z: number, a: number, i: number) => void, turn = 0) => {
  for (let i = 0; i < n; i++) {
    const a = turn + (i / n) * TAU;
    visit(Math.sin(a) * r, Math.cos(a) * r, a, i);
  }
};
/** Two steps of the same colour, so that plates can be told apart */
const plated = (a: number, b: number, every = 3) => (i: number, k: number) => ((i * 5 + k) % every === 0 ? b : a);

/** The two wheels on top of a transmitter and the emitter between them; Machines puts them on the mast. */
export const WHEEL = { radius: 40, inner: 21, tip: 46 } as const;

/** An open wheel of girders: two chords, posts and braces between them, and some plates of armour in its sides */
function truss(b: ShapeBuilder, n: number, r: number, y: number, high: number, thick: number, plates: (side: number) => number | null): void {
  const long = 2 * r * Math.tan(Math.PI / n);
  const deep = thick * 4.4;
  ring(n, r, (x, z, a, i) => {
    for (const up of [0, high]) {
      b.box(long, thick, thick, [x, y + up, z], { color: 0x5d6766, rot: [0, a, 0], bevel: 0.08 });
      const k = (r - deep) / r;
      b.box(long * k, thick * 0.8, thick * 0.8, [x * k, y + up, z * k], { color: 0x4b5454, rot: [0, a, 0], bevel: 0.05 });
      for (const s of [-0.5, -0.17, 0.17]) b.box(thick * 0.5, thick * 0.5, deep, [x * (1 - deep / 2 / r) + Math.cos(a) * s * long, y + up, z * (1 - deep / 2 / r) - Math.sin(a) * s * long], { color: 0x434c4c, rot: [0, a + 0.3, 0], bevel: 0 });
    }
    const parts = 4;
    for (let k = 0; k <= parts; k++) {
      const s = (k / parts - 0.5) * long;
      const [px, pz] = [x + Math.cos(a) * s, z - Math.sin(a) * s];
      b.box(thick * (k % parts ? 0.55 : 1.25), high, thick * 0.6, [px, y + high / 2, pz], { color: k % parts ? 0x687270 : 0x7f8985, rot: [0, a, 0], bevel: 0.04 });
      if (k === parts) continue;
      const half = long / parts;
      b.box(thick * 0.4, Math.hypot(high, half), thick * 0.4, [x + Math.cos(a) * (s + half / 2), y + high / 2, z - Math.sin(a) * (s + half / 2)], { color: 0x4b5454, rot: [0, a, 0], lie: Math.atan2(half, high) * (k % 2 ? 1 : -1), bevel: 0 });
    }
    const color = plates(i);
    if (color !== null) b.box(long * 0.46, high * 0.82, thick * 0.5, [x * 1.006 + Math.cos(a) * long * 0.12, y + high / 2, z * 1.006 - Math.sin(a) * long * 0.12], { color, rot: [0, a, 0], bevel: 0.15 });
  });
}

/** Everything that turns on a transmitter; the origin is the middle of its bearing on top of the mast. */
export function wheels(): { outer: Parts; inner: Parts; emitter: Parts } {
  const { radius: R, inner: Q, tip } = WHEEL;
  const outer = new ShapeBuilder(7);
  const outerGlow = new ShapeBuilder();
  truss(outer, 12, R, 3, 7, 0.9, (i) => (i % 4 === 0 ? RUST : i % 4 === 2 ? 0x8a938d : null));
  outer.lathe([[4.6, -5], [6.6, -3.4], [6.6, -0.6], [5, 0.4]], [0, 0, 0], { color: STEEL, sides: 18, paint: plated(STEEL, 0x737b76, 4) });
  // Six pairs of spokes rise from the bearing to both chords of the rim.
  ring(6, 1, (x, z, a) => {
    const spoke = (r0: number, y0: number, r1: number, y1: number, w: number, color: number) => outer.box(w, w, Math.hypot(r1 - r0, y1 - y0), [(x * (r0 + r1)) / 2, (y0 + y1) / 2, (z * (r0 + r1)) / 2], { color, nod: -Math.atan2(y1 - y0, r1 - r0), rot: [0, a, 0], bevel: 0.08 });
    spoke(5.5, -3.4, R - 0.6, 3, 1.5, 0x606a68);
    spoke(24, 1.6, R - 0.6, 9.6, 0.8, 0x4b5454);
    for (const r of [14, 24, 32]) outer.box(0.5, 0.5, 2 * r * Math.tan(Math.PI / 12) * 1.9, [Math.sin(a + Math.PI / 6) * r * 0.9, -3.4 + ((r - 5.5) / (R - 6)) * 6.4, Math.cos(a + Math.PI / 6) * r * 0.9], { color: 0x4b5454, rot: [0, a + Math.PI / 6 + Math.PI / 2, 0], bevel: 0 });
    outer.box(3.4, 3, 4.6, [x * (R - 3), 1.2, z * (R - 3)], { color: OCHRE, rot: [0, a, 0], bevel: 0.4 });
    outerGlow.box(1.6, 0.4, 0.3, [x * (R + 0.7), 6.4, z * (R + 0.7)], { color: LAMP, rot: [0, a, 0] });
  });

  // The inner wheel turns against it, carries the coils and four fins that stand up like petals.
  const inner = new ShapeBuilder(6);
  const innerGlow = new ShapeBuilder();
  truss(inner, 8, Q, 10.5, 4, 0.7, (i) => (i % 2 ? 0x9aa39a : null));
  inner.lathe([[3.4, 1], [4.8, 2.4], [4.8, 6], [3.6, 7.4]], [0, 0, 0], { color: 0x7d8680, sides: 16, paint: plated(0x7d8680, OCHRE, 5) });
  ring(4, 1, (x, z, a) => {
    inner.box(1.1, 1.1, 18.5, [x * 12, 8.6, z * 12], { color: 0x606a68, nod: -0.34, rot: [0, a, 0], bevel: 0.08 });
    inner.box(5.6, 14, 1, [x * (Q - 1), 21, z * (Q - 1)], { color: PALE, nod: 0.26, rot: [0, a, 0], top: [0.45, 1], bevel: 0.2 }).box(6.2, 1, 1.4, [x * (Q - 2.2), 16, z * (Q - 2.2)], { color: RUST, nod: 0.26, rot: [0, a, 0] });
    innerGlow.box(0.5, 9, 0.3, [x * (Q - 2), 21, z * (Q - 2)], { color: 0x8ffff0, nod: 0.26, rot: [0, a, 0] });
  });

  // The emitter stands still: a stack of rings that grow narrower, a needle, and a thinner antenna beside it.
  const emitter = new ShapeBuilder(5).cylinder(2.4, 16, [0, 11, 0], { color: 0x59625f, sides: 12 });
  const emitterGlow = new ShapeBuilder();
  for (let i = 0; i < 5; i++) {
    emitter.lathe([[1.5, 0], [4.4 - i * 0.5, 0.7], [4.4 - i * 0.5, 1.5], [1.5, 2.2]], [0, 13 + i * 3, 0], { color: i % 2 ? 0xa9683c : STEEL, sides: 16 });
    emitterGlow.cylinder(3.1 - i * 0.4, 0.4, [0, 15.6 + i * 3, 0], { color: 0x9ffff2, sides: 14 });
  }
  emitter.cylinder(0.75, tip - 28, [0, (tip + 28) / 2, 0], { color: DARK, sides: 8, cone: 0.35 }).cylinder(0.22, 34, [3.4, 26, 1.2], { color: DARK, sides: 5 }).cylinder(0.3, 13, [-2.6, 17, -2.2], { color: 0x6b746f, sides: 5 });
  return { outer: { metal: outer.build(), glow: outerGlow.build() }, inner: { metal: inner.build(), glow: innerGlow.build() }, emitter: { metal: emitter.build(), glow: emitterGlow.build() } };
}

export const GIANTS = {
  dais() {
    const { w, h } = BUILDINGS.dais;
    const r = (w / 2) * 1.09;
    const eighth = Math.PI / 8;
    const b = new ShapeBuilder(9);
    const g = new ShapeBuilder();
    // An octagon in two steps; it reaches deep, since the ground around is never quite level.
    b.lathe([[r + 5, -8], [r + 3.4, h * 0.46], [r - 1, h * 0.46], [r - 2.6, h], [0, h]], [0, 0, 0], { color: 0x6c7470, sides: 8, rot: [0, eighth, 0], paint: (i, k) => [0x5c6562, 0x7e8781, 0x6a7370, k % 2 ? 0x7c857e : 0x757e78][i]! });
    ring(8, r - 0.6, (x, z, a, i) => {
      b.box(24, 1.1, 1.6, [x * 0.97, h + 0.4, z * 0.97], { color: 0x515a57, rot: [0, a, 0] }).box(9, h * 0.6, 3, [x * 1.03, h * 0.42, z * 1.03], { color: i % 2 ? RUST : 0x4a5250, rot: [0, a, 0], bevel: 0.4 });
      g.box(6, 0.5, 0.3, [x * 1.063, h * 0.62, z * 1.063], { color: LAMP, rot: [0, a, 0] });
    });
    // Tanks, blocks and pipes along the edge
    ring(4, r * 0.76, (x, z, a, i) => {
      if (i % 2) b.cylinder(5.4, 8, [x, h + 4, z], { color: PALE, sides: 18 }).cylinder(5.4, 1.8, [x, h + 8.9, z], { color: 0x8c948b, sides: 18, cone: 0.45 }).cylinder(5.6, 0.7, [x, h + 5, z], { color: RUST, sides: 18 });
      else b.box(15, 7, 9, [x, h + 3.5, z], { color: 0x7d8680, rot: [0, a, 0], bevel: 0.6, top: [0.94, 0.8] }).box(8, 2.6, 5, [x, h + 8, z], { color: RUST, rot: [0, a, 0] });
      const [px, pz] = [Math.sin(a + 0.42) * r * 0.62, Math.cos(a + 0.42) * r * 0.62];
      b.cylinder(0.8, r * 0.6, [px * 0.72, h + 1.1, pz * 0.72], { color: OCHRE, sides: 8, nod: Math.PI / 2, rot: [0, a + 0.42, 0] });
    }, Math.PI / 4);
    return { metal: b.build(), glow: g.build() };
  },
  transmitter() {
    const { h } = BUILDINGS.transmitter;
    const b = new ShapeBuilder(7);
    const g = new ShapeBuilder();
    b.lathe([[13, -4], [12, 11], [9, 14], [8, 16]], [0, 0, 0], { color: 0x6f7873, sides: 16, paint: plated(0x737c77, 0x5e6763, 4) });
    // A ribbed column that grows thinner in sections
    for (let i = 0; i < 4; i++) {
      const y = 15 + i * 11.9;
      const s = 6.5 - i * 0.24;
      b.lathe([[s, y], [s - 0.2, y + 10.2], [s + 0.9, y + 10.6], [s + 0.9, y + 11.9], [s - 0.24, y + 11.9]], [0, 0, 0], { color: PALE, sides: 16, paint: (r, k) => (r === 1 || r === 2 ? 0x59625f : k % 4 === 0 ? 0x7f8883 : i === 2 ? 0x9c5f3a : (k + i) % 3 ? 0xa7ada2 : 0x979e94) });
      ring(8, s, (x, z, a) => b.box(0.7, 10.4, 1, [x, y + 5.2, z], { color: 0x59625f, rot: [0, a, 0], bevel: 0.05 }), 0.2);
      // Openings with machinery behind them
      if (i % 2) ring(4, s - 0.1, (x, z, a) => b.box(2.6, 5, 1.2, [x, y + 5.4, z], { color: 0x1d2324, rot: [0, a, 0], bevel: 0.1 }).box(3.4, 0.7, 1.7, [x, y + 8.4, z], { color: RUST, rot: [0, a, 0] }));
    }
    // Four struts brace its foot.
    ring(4, 1, (x, z, a) => {
      b.box(2.6, 42, 3, [x * 19.5, 25, z * 19.5], { color: 0x4f5855, nod: -0.66, rot: [0, a, 0], bevel: 0.4 }).box(7, 6, 8, [x * 32, 8, z * 32], { color: RUST, rot: [0, a, 0], bevel: 0.7, top: [0.7, 0.7] });
      g.box(0.8, 0.8, 0.8, [x * 32, 11.6, z * 32], { color: RED });
    });
    b.box(1.6, h - 22, 0.6, [0, h / 2 + 5, 6.8], { color: DARK }).lathe([[6, h - 7], [9.6, h - 4.6], [9.6, h - 3.4], [7, h - 3]], [0, 0, 0], { color: 0x4d5653, sides: 20 });
    for (const y of [26.5, 50.3]) ring(8, 7.6, (x, z, a) => g.box(1.5, 0.5, 0.2, [x, y, z], { color: LAMP, rot: [0, a, 0] }));
    return { metal: b.build(), glow: g.build() };
  },
  wheel: () => ({}),
  watch() {
    // A squat tower of concrete with a glazed crown
    const { h } = BUILDINGS.watch;
    const b = new ShapeBuilder(6).lathe([[5.4, -3], [3.6, h * 0.62], [5, h * 0.7], [5, h * 0.76], [4.7, h * 0.76], [4.3, h * 0.9], [5.6, h * 0.92], [4.4, h], [0, h]], [0, 0, 0], { color: 0x8b938b, sides: 8, paint: (i, k) => (i === 4 ? 0x20282a : i > 4 ? 0x59625f : k % 4 === 0 ? 0x747d77 : 0x8e968d) });
    const g = new ShapeBuilder();
    ring(8, 4.35, (x, z, a, i) => (i % 3 ? g.box(2.6, 1.5, 0.2, [x, h * 0.83, z], { color: 0xd8e8b0, rot: [0, a, 0] }) : b.box(1, h * 0.6, 1, [x * 1.02, h * 0.3, z * 1.02], { color: RUST, rot: [0, a, 0] })), Math.PI / 8);
    return { metal: b.cylinder(0.15, 7, [1.4, h + 3, 0], { color: DARK, sides: 5 }).build(), glow: g.build() };
  },
  spire() {
    const { h } = BUILDINGS.spire;
    const b = new ShapeBuilder(7);
    const g = new ShapeBuilder();
    b.lathe([[15, -4], [13.6, 7], [9.4, 9], [7.4, h * 0.5], [7, h * 0.72], [11.6, h * 0.82], [13, h * 0.86], [13, h * 0.93], [10, h * 0.97], [0, h * 0.97]], [0, 0, 0], { color: OCHRE, sides: 8, paint: (i, k) => (i === 6 ? DARK : i === 5 ? 0x6b4a34 : i < 2 ? 0x5d6562 : k % 2 ? RUST : OCHRE) });
    ring(8, 1, (x, z, a, i) => {
      b.box(1.2, h * 0.62, 1.4, [x * 8.4, h * 0.38, z * 8.4], { color: 0x6a4a36, rot: [0, a, 0], bevel: 0.1 });
      g.box(8.6, h * 0.045, 0.3, [x * 12.2, h * 0.895, z * 12.2], { color: 0xffd890, rot: [0, a, 0] });
      if (i % 2) for (let k = 0; k < 4; k++) g.box(1.6, 1, 0.3, [x * 7.8, h * (0.2 + k * 0.12), z * 7.8], { color: LAMP, rot: [0, a, 0] });
    }, Math.PI / 8);
    b.cylinder(0.5, 20, [2, h + 7, 1], { color: DARK, sides: 6, cone: 0.4 }).cylinder(0.3, 12, [-4, h + 3, -2], { color: DARK, sides: 6 }).lathe([[1, 0], [3.4, 1.4], [3.8, 2.6]], [-3, h * 0.97, 4], { color: PALE, sides: 14, rot: [0.5, 0, 0.3] }).lathe([[3.8, 2.6], [3.4, 1.4], [1, 0.1]], [-3, h * 0.97, 4], { color: PALE, sides: 14, rot: [0.5, 0, 0.3] });
    return { metal: b.build(), glow: g.build() };
  },
  dome() {
    const { w, h } = BUILDINGS.dome;
    const r = w / 2;
    const b = new ShapeBuilder(8);
    const g = new ShapeBuilder();
    b.lathe([[r + 2, -4], [r + 1.4, 4], [r, 5]], [0, 0, 0], { color: 0x5d6663, sides: 24 });
    const profile = Array.from({ length: 7 }, (_, i): readonly [number, number] => [Math.cos((i / 6) * 1.5) * r, 5 + Math.sin((i / 6) * 1.5) * (h - 5)]);
    b.lathe([...profile, [0, h]], [0, 0, 0], { color: STEEL, sides: 24, paint: (i, k) => (i === 1 || i === 4 ? 0x5a6562 : k % 6 === 0 ? 0x76807b : (i + k) % 3 ? 0x98a199 : 0x8b948d) });
    ring(12, r + 0.6, (x, z, a, i) => {
      if (i % 3) g.box(2, 0.8, 0.3, [x * 1.045, 2.6, z * 1.045], { color: LAMP, rot: [0, a, 0] });
      else b.box(5, 6.4, 3, [x, 2, z], { color: RUST, rot: [0, a, 0], bevel: 0.4 });
    });
    b.cylinder(1.6, 2.4, [0, h + 0.6, 0], { color: DARK, sides: 10 });
    return { metal: b.build(), glow: g.box(0.9, 0.9, 0.9, [0, h + 2.4, 0], { color: RED }).build() };
  },
  cooler() {
    const { w, h } = BUILDINGS.cooler;
    const r = w / 2;
    const b = new ShapeBuilder(6);
    b.lathe([[r, -3], [r * 0.84, h * 0.4], [r * 0.76, h * 0.68], [r * 0.8, h * 0.93], [r * 0.95, h * 0.94], [r * 0.95, h], [r * 0.72, h]], [0, 0, 0], { color: PALE, sides: 20, paint: (i, k) => (i > 2 ? 0x565f5b : k % 5 === 0 ? 0x7b847d : i === 1 ? 0x9da59a : 0xaab1a5) }).lathe([[r * 0.72, h], [r * 0.6, h * 0.8], [0, h * 0.8]], [0, 0, 0], { color: 0x23282a, sides: 20 });
    ring(5, r * 0.92, (x, z, a) => b.box(1.2, h * 0.36, 1.4, [x, h * 0.16, z], { color: RUST, rot: [0, a, 0] }));
    return { metal: b.build(), glow: new ShapeBuilder().box(0.7, 0.7, 0.7, [r * 0.95, h + 0.5, 0], { color: RED }).box(1.4, 0.7, 0.3, [0, 3.4, r * 0.97], { color: LAMP }).build() };
  },
  shelter() {
    // A long vault of rusty plates with two chimneys and a glazed front
    const { w, d, h } = BUILDINGS.shelter;
    const b = new ShapeBuilder(7);
    const g = new ShapeBuilder();
    const arch = (r: number): [number, number][] => Array.from({ length: 11 }, (_, i): [number, number] => [-Math.cos((i / 10) * Math.PI) * (d / 2) * r, Math.sin((i / 10) * Math.PI) * h * r]);
    const closed = (r: number) => [[-(d / 2) * r, -3] as [number, number], ...arch(r), [(d / 2) * r, -3] as [number, number]];
    b.hull(w - 2, closed(0.96), 0, { color: 0x8a5c3e, bevel: 0.3 });
    for (let i = -3; i <= 3; i++) b.hull(1.6, closed(1.02), i * (w / 7), { color: i % 2 ? 0x6b4a36 : 0x7a7f78, bevel: 0.2 });
    for (const s of [-1, 1]) {
      b.box(1.4, 8, 13, [(s * w) / 2, 3, 0], { color: DARK, bevel: 0.3 });
      g.box(0.3, 5, 8, [s * (w / 2 + 0.8), 3.6, 0], { color: 0xffcf80 });
      b.cylinder(2.6, 11, [w * 0.24, h + 2, s * 4], { color: 0x5b4638, sides: 14, cone: 0.88 }).cylinder(2.8, 1, [w * 0.24, h + 7.4, s * 4], { color: DARK, sides: 14 });
    }
    return { metal: b.build(), glow: g.box(0.7, 0.7, 0.7, [-w * 0.42, h + 0.8, 0], { color: RED }).build() };
  },
  sweeper() {
    const { h } = BUILDINGS.sweeper;
    const b = new ShapeBuilder(5).box(7, 4, 7, [0, 0.6, 0], { color: 0x5d6663, bevel: 0.4 });
    const wide = (y: number) => 2.7 - (y / h) * 1.7;
    for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) b.box(0.5, h, 0.5, [x * wide(h / 2), h / 2, z * wide(h / 2)], { color: 0x55605c, rot: [z * -0.037, 0, x * 0.037] });
    for (let y = 5; y < h - 3; y += 5) {
      const s = wide(y);
      for (const k of [-1, 1]) b.box(s * 2, 0.3, 0.3, [0, y, k * s], { color: 0x6d7772 }).box(0.3, 0.3, s * 2, [k * s, y, 0], { color: 0x6d7772 }).box(0.25, Math.hypot(5, s * 2), 0.25, [0, y + 2.5, k * s], { color: 0x55605c, rot: [0, 0, Math.atan2(s * 2, 5) * k] });
    }
    return { metal: b.box(4.6, 0.6, 4.6, [0, h, 0], { color: DARK }).build() };
  },
  pylon() {
    const { h } = BUILDINGS.pylon;
    const b = new ShapeBuilder(5).box(6, 3, 6, [0, 0, 0], { color: 0x5d6663, bevel: 0.3 });
    for (const s of [-1, 1]) b.box(0.8, h, 1, [s * 1.7, h / 2, 0], { color: 0x6b5a48, rot: [0, 0, s * 0.05] });
    for (let y = 7; y < h - 4; y += 7) b.box(3.4 - y * 0.03, 0.4, 0.5, [0, y, 0], { color: 0x55605c }).box(0.3, 7.6, 0.4, [0, y + 3.5, 0], { color: 0x55605c, rot: [0, 0, y % 2 ? 0.4 : -0.4] });
    for (const [y, l] of [[h - 1, 14], [h - 8, 18]] as const) {
      b.box(l, 0.8, 0.9, [0, y, 0], { color: 0x6b5a48 });
      for (const s of [-1, 1]) for (let k = 0; k < 3; k++) b.cylinder(0.6, 0.35, [s * (l / 2 - 0.5), y - 0.7 - k * 0.6, 0], { color: PALE, sides: 8 });
    }
    return { metal: b.build(), glow: new ShapeBuilder().box(0.6, 0.6, 0.6, [0, h + 0.6, 0], { color: RED }).build() };
  },
  feeder() {
    const { w, d, h } = BUILDINGS.feeder;
    const b = new ShapeBuilder(6).box(w, 6, d, [0, 0.4, 0], { color: 0x646d69, bevel: 0.7 }).box(w * 0.5, 8, d * 0.8, [-w * 0.2, 6.6, 0], { color: RUST, bevel: 0.7, top: [0.9, 0.9] });
    const g = new ShapeBuilder();
    // Coils between which the current jumps
    for (const s of [-1, 1]) {
      const [x, z] = [w * 0.24, s * d * 0.25];
      b.cylinder(1.5, h - 4, [x, h / 2, z], { color: DARK, sides: 12 });
      for (let i = 0; i < 6; i++) b.lathe([[1.4, 0], [3.1 - i * 0.22, 0.5], [3.1 - i * 0.22, 1.1], [1.4, 1.6]], [x, 5 + i * 2.3, z], { color: i % 2 ? 0xb9723c : 0x8d5630, sides: 16 });
      g.lathe([[0, 0], [1.7, 0.8], [2.1, 2], [1.7, 3.2], [0, 4]], [x, h - 3.6, z], { color: 0xb0ffe0, sides: 14 });
    }
    b.cylinder(1, 12, [-w * 0.36, 13, -d * 0.2], { color: 0x5b4638, sides: 10 });
    for (let i = 0; i < 3; i++) g.box(2.2, 1, 0.2, [-w * 0.33 + i * 3.4, 7, d * 0.405], { color: LAMP });
    return { metal: b.build(), glow: g.build() };
  },
} satisfies Record<string, () => Parts>;
