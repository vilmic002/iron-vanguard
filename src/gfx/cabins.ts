import { Euler, Quaternion, Vector3 } from 'three';
import type { ChassisId } from '../sim/chassis';
import type { Cabin } from './layouts';
import type { Paint } from './mechShapes';
import { ShapeBuilder } from './shapes';

export type V3 = readonly [number, number, number];
/** A place in the view: half of its width is 1 and half of its height 0.5, whatever the distance */
type Spot = readonly [number, number];

const BLACK = 0x15171a;
const METAL = 0x5c6066;

/** A needle that shows how the mech is doing */
export interface Dial {
  at: V3;
  r: number;
  shows: 'heat' | 'speed';
}

export interface CabinParts {
  /** The room itself: walls, window frames, dashboard */
  room: ShapeBuilder;
  /** What the pilot sees of the own mech through the window, in the paint of the mech */
  hull: ShapeBuilder;
  lamps: ShapeBuilder;
  dials: Dial[];
  /** Places of the three warning lights: heat, damage, missiles */
  signals: V3[];
}

/** A beam between two points. */
export function strut(b: ShapeBuilder, from: V3, to: V3, width: number, depth: number, color: number): void {
  const a = new Vector3(...from);
  const d = new Vector3(...to).sub(a);
  const length = d.length();
  const e = new Euler().setFromQuaternion(new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), d.clone().normalize()));
  const m = a.addScaledVector(d, 0.5);
  b.box(width, length, depth, [m.x, m.y, m.z], { color, rot: [e.x, e.y, e.z], bevel: Math.min(width, depth) * 0.22 });
}

/** The point that appears at a place in the view, at some distance */
const at = (x: number, y: number, distance: number): V3 => [x * distance, y * distance, -distance];

/** A colour made lighter or darker */
function tone(color: number, k: number): number {
  const part = (shift: number) => Math.min(255, Math.round(((color >> shift) & 255) * k)) << shift;
  return part(16) | part(8) | part(0);
}

/** Right half of an outline, from below to the top, completed to both sides. */
function whole(half: readonly Spot[]): Spot[] {
  const left = half.map(([x, y]) => [-x, y] as const).reverse();
  return [...half, ...(half.at(-1)![0] === 0 ? left.slice(1) : left)];
}

interface Wall {
  /** Right half of the window, from below to the top */
  window: readonly Spot[];
  /** Beam around the window: width and depth */
  frame: readonly [number, number];
  /** Thickness of the armour outside of the frame, as a share of the view that it takes */
  reveal?: number;
  /** Beams that run from the corners of the window towards the pilot */
  ribs?: number;
}

/** Walls and roof that open from the window towards the pilot, so that the cabin closes around him. */
function shell(b: ShapeBuilder, { window, frame, reveal = 0, ribs = 0 }: Wall, cabin: Cabin): void {
  const line = whole(window);
  const rings = [[1, 1], [1.1, 0.92], [1.32, 0.82], [1.9, 0.45]] as const;
  line.forEach((p, i) => {
    const q = line[i + 1];
    if (!q) return;
    rings.forEach(([k, d], r) => {
      const next = rings[r + 1];
      if (next) b.sheet([at(p[0] * k, p[1] * k, d), at(q[0] * k, q[1] * k, d), at(q[0] * next[0], q[1] * next[0], next[1]), at(p[0] * next[0], p[1] * next[0], next[1])], r === 1 ? tone(cabin.frame, 0.72) : tone(cabin.panel, r ? 1.1 : 1.5));
    });
    if (reveal) {
      const k = 1 - reveal;
      b.sheet([at(...p, 1), at(...q, 1), at(q[0] * k, q[1] * k, 1.4), at(p[0] * k, p[1] * k, 1.4)], tone(cabin.panel, 0.8));
      strut(b, at(p[0] * k, p[1] * k, 1.4), at(q[0] * k, q[1] * k, 1.4), 0.02, 0.05, BLACK);
    }
    strut(b, at(...p, 0.99), at(...q, 0.99), ...frame, cabin.frame);
    // Dark seal between the frame and the glass
    strut(b, at(p[0] * 0.985, p[1] * 0.985, 1.01), at(q[0] * 0.985, q[1] * 0.985, 1.01), frame[0] * 0.5, frame[1], BLACK);
  });
  if (ribs) for (const p of line.slice(1, -1)) strut(b, at(p[0], p[1], 0.97), at(p[0] * 1.32, p[1] * 1.32, 0.81), ribs, ribs, tone(cabin.frame, 0.9));
}

/** A thin frame in the glass itself, farther away than the window. */
function mullion(b: ShapeBuilder, half: readonly Spot[], distance: number, width: number, color: number): void {
  const line = whole(half);
  line.forEach((p, i) => {
    const q = line[i + 1];
    if (q) strut(b, at(...p, distance), at(...q, distance), width * distance, width * distance * 1.6, color);
  });
}

/** Face of the dashboard below an outline, with a padded edge against the light. `top` is the right half, from the side to the middle. */
function dashboard(b: ShapeBuilder, top: readonly Spot[], pad: number, cabin: Cabin, edge = BLACK): void {
  const line = whole(top);
  line.forEach((p, i) => {
    const q = line[i + 1];
    if (!q) return;
    b.sheet([at(...p, 1.05), at(...q, 1.05), [q[0] * 1.05, -0.75, -1], [p[0] * 1.05, -0.75, -1]], cabin.panel, [0, 0.4, 0]);
    strut(b, at(...p, 1.03), at(...q, 1.03), pad, pad * 2.2, edge);
    // Thin edge of metal below the padding
    strut(b, at(p[0], p[1] - pad * 0.62, 1.02), at(q[0], q[1] - pad * 0.62, 1.02), 0.007, pad * 1.6, cabin.frame);
  });
}

/** Carries the near edge of the nose on behind the dashboard, so that no ground shows between the two. `edge` goes from the left to the right. */
function tuck(b: ShapeBuilder, edge: readonly Spot[], distance: number, color: number): void {
  edge.forEach((p, i) => {
    const q = edge[i + 1];
    if (q) b.sheet([at(...p, distance), at(...q, distance), at(q[0], q[1] - 0.2, 1.1), at(p[0], p[1] - 0.2, 1.1)], color);
  });
}

/** A round gauge facing the pilot; the needle is a part of its own that moves. */
function gauge(b: ShapeBuilder, lamps: ShapeBuilder, dials: Dial[], shows: Dial['shows'], [x, y, z]: V3, r: number, rim: number, glow: number): void {
  b.cylinder(r, 0.03, [x, y, z], { color: rim, sides: 18, rot: [Math.PI / 2, 0, 0] }).cylinder(r * 0.84, 0.034, [x, y, z + 0.002], { color: BLACK, sides: 18, rot: [Math.PI / 2, 0, 0] });
  for (let i = -4; i <= 4; i++) lamps.box(r * (i % 2 ? 0.05 : 0.08), r * (i % 2 ? 0.12 : 0.2), 0.002, [x + Math.sin(i * 0.55) * r * 0.66, y + Math.cos(i * 0.55) * r * 0.66, z + 0.02], { color: shows === 'heat' && i >= 3 ? 0xff3820 : glow, rot: [0, 0, -i * 0.55] });
  dials.push({ at: [x, y, z + 0.022], r, shows });
}

/** A row of small switches, some of them lit. */
function switches(b: ShapeBuilder, lamps: ShapeBuilder, [x, y, z]: V3, count: number, step: number, glow: number): void {
  for (let i = 0; i < count; i++) {
    const sx = x + (i - (count - 1) / 2) * step;
    b.box(step * 0.6, 0.01, 0.022, [sx, y, z], { color: BLACK, bevel: 0.002 });
    if (i % 3 === 1) lamps.box(step * 0.42, 0.005, 0.006, [sx, y + 0.004, z + 0.012], { color: i === 1 ? glow : 0xffa030, bevel: 0.001 });
    else b.cylinder(0.0035, 0.018, [sx, y + 0.011, z], { color: 0xc8c8c0, sides: 6, rot: [i % 2 ? 0.4 : -0.4, 0, 0] });
  }
}

type Build = (p: CabinParts, cabin: Cabin, paint: Paint) => void;
const SIDES = [-1, 1] as const;

const BUILD: Record<ChassisId, Build> = {
  // Nightjar, an arrowhead of flat facets: a hooded slit whose brow and dashboard come to a point, and the sharp nose ahead
  lelek({ room, hull, lamps, signals }, cabin, paint) {
    shell(room, { window: [[0.9, -0.5], [1.0, -0.06], [0.7, 0.355], [0.34, 0.385], [0, 0.415]], frame: [0.05, 0.09], ribs: 0.03 }, cabin);
    dashboard(room, [[1.3, -0.03], [0.96, -0.1], [0.72, -0.168], [0.36, -0.18], [0, -0.192]], 0.022, cabin);
    for (const s of SIDES) {
      // Facets of the nose, and the edge of the hood that hangs over the window
      hull.sheet([at(0, -0.128, 3.4), at(0, -0.17, 1.35), at(s * 0.3, -0.25, 1.35)], paint.main).sheet([at(0, -0.128, 3.4), at(s * 0.3, -0.25, 1.35), at(s * 0.7, -0.24, 1.5)], tone(paint.main, 0.86))
        .sheet([at(0, -0.1295, 2.9), at(0, -0.169, 1.34), at(s * 0.09, -0.193, 1.34)], paint.second);
      tuck(hull, [[0, -0.17], [s * 0.3, -0.25], [s * 0.7, -0.24]], 1.35, tone(paint.main, 0.86));
      tuck(hull, [[0, -0.169], [s * 0.09, -0.193]], 1.34, paint.second);
      hull.sheet([at(0, 0.4, 1.5), at(s * 0.36, 0.37, 1.5), at(s * 0.7, 0.34, 1.2), at(s * 0.7, 0.42, 1.2), at(0, 0.47, 1.5)], tone(paint.main, 0.7));
      // Padding along the brow in facets, with small red lights for a pilot who works in the dark
      for (let i = 0; i < 4; i++) room.box(0.16, 0.034, 0.05, [s * (0.1 + i * 0.165), 0.402 - i * 0.013, -0.95], { color: 0x201c1a, rot: [0, 0, -s * 0.08], bevel: 0.016 });
      for (let i = 0; i < 5; i++) lamps.box(0.006, 0.022, 0.004, [s * (0.93 - i * 0.052), -0.02 + i * 0.072, -0.93], { color: 0xff2818, rot: [0, 0, s * 0.62] });
      // Slanted plates bolted over the corners of the slit
      room.sheet([at(s * 1.0, -0.04, 0.95), at(s * 0.72, 0.345, 0.95), at(s * 0.86, 0.42, 0.9), at(s * 1.16, 0.02, 0.9)], tone(cabin.frame, 1.15));
      for (const [x, y] of [[0.985, 0.03], [0.9, 0.15], [0.81, 0.275], [0.77, 0.35]] as const) room.cylinder(0.008, 0.012, at(s * (x + 0.035), y + 0.015, 0.92), { color: METAL, sides: 6, rot: [Math.PI / 2, 0, 0] });
    }
    switches(room, lamps, [0.79, -0.24, -1.0], 5, 0.034, cabin.glow);
    room.box(0.17, 0.13, 0.03, [0.79, -0.35, -1.0], { color: tone(cabin.panel, 1.3), bevel: 0.008 });
    for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) {
      const lit = (i * 5 + j * 3) % 4 === 0;
      (lit ? lamps : room).box(0.026, 0.024, 0.012, [0.735 + i * 0.036, -0.313 - j * 0.034, -0.982], { color: lit ? (i ? cabin.glow : cabin.accent) : BLACK, bevel: 0.003 });
    }
    signals.push([0.17, -0.196, -0.96], [0.193, -0.196, -0.96], [0.216, -0.196, -0.96]);
  },

  // Lynx, a bird of prey: a bubble of glass with bows, bare tubes of a racing machine, and the long nose
  rys({ room, hull, lamps, dials, signals }, cabin, paint) {
    const bow: Spot[] = [[0.98, -0.5], [0.985, -0.12], [0.95, 0.08], [0.87, 0.26], [0.72, 0.4], [0.5, 0.49], [0.25, 0.53], [0, 0.54]];
    shell(room, { window: bow, frame: [0.042, 0.06] }, cabin);
    mullion(room, [[0.62, -0.24], [0.6, 0.02], [0.53, 0.2], [0.41, 0.32], [0.22, 0.392], [0, 0.41]], 1.9, 0.013, cabin.frame);
    strut(room, at(0, 0.41, 1.9), at(0, 0.56, 1), 0.035, 0.05, cabin.frame);
    dashboard(room, [[1.3, -0.36], [0.82, -0.33], [0.7, -0.225], [0.6, -0.186], [0.4, -0.172], [0.2, -0.176], [0, -0.182]], 0.02, cabin);
    // The nose: a rounded back that narrows to a probe
    const back: Spot[] = [[0.5, -0.3], [0.4, -0.2], [0.22, -0.152], [0, -0.138]];
    const tip = (x: number, y: number): V3 => at(x * 0.2, -0.12 + (y + 0.138) * 0.5, 4);
    const line = whole(back);
    line.forEach((p, i) => {
      const q = line[i + 1];
      if (q) hull.sheet([at(...p, 1.4), at(...q, 1.4), tip(...q), tip(...p)], i === 2 || i === 3 ? paint.second : paint.main);
      if (q) tuck(hull, [p, q], 1.4, i === 2 || i === 3 ? paint.second : paint.main);
    });
    strut(hull, at(0, -0.125, 3.9), at(0, -0.118, 5.4), 0.035, 0.035, METAL);
    for (const s of SIDES) {
      // Shoulders of the air intakes
      hull.hull(0.44, [[-2.1, -0.95], [-1.95, -0.42], [-1.2, -0.3], [-1.2, -0.95]], s * 1.42, { color: paint.main, bevel: 0.05, nose: 0.85 })
        .hull(0.06, [[-2.0, -0.7], [-1.9, -0.45], [-1.3, -0.36], [-1.3, -0.7]], s * 1.17, { color: paint.accent, bevel: 0.01 })
        .box(0.3, 0.3, 0.04, [s * 1.4, -0.66, -2.08], { color: BLACK });
      strut(room, [s * 1.02, -0.5, -0.93], [s * 0.72, -0.215, -1.06], 0.034, 0.034, cabin.accent);
      strut(room, [s * 0.72, -0.215, -1.06], [s * 0.985, 0.0, -0.96], 0.026, 0.026, cabin.accent);
      room.cylinder(0.03, 0.05, [s * 0.72, -0.215, -1.05], { color: METAL, sides: 10, rot: [Math.PI / 2, 0, 0] });
      gauge(room, lamps, dials, s < 0 ? 'heat' : 'speed', [s * 0.845, -0.29, -0.97], 0.06, 0xa8a69c, cabin.glow);
      // Tape on the bow
      for (let i = 0; i < 3; i++) room.box(0.05, 0.02, 0.02, at(s * (0.99 - i * 0.012), -0.02 + i * 0.045, 0.95), { color: cabin.accent, rot: [0, 0, s * (0.15 + i * 0.12)], bevel: 0.004 });
    }
    signals.push([-0.03, -0.18, -0.965], [0, -0.18, -0.965], [0.03, -0.18, -0.965]);
  },

  // Jackal, a fighter with a head between high shoulders: the visor of a helmet, chest plates below, collars at the sides
  sakal({ room, hull, lamps, dials, signals }, cabin, paint) {
    shell(room, { window: [[1.02, -0.5], [1.02, -0.14], [1.0, 0.1], [0.93, 0.31], [0.46, 0.43], [0.36, 0.46], [0, 0.46]], frame: [0.05, 0.09], ribs: 0.04 }, cabin);
    dashboard(room, [[1.3, -0.165], [0.88, -0.168], [0.44, -0.168], [0.37, -0.196], [0.3, -0.196], [0.24, -0.172], [0, -0.172]], 0.018, cabin);
    // Keel of the chest in the middle, plates beside it
    hull.hull(0.3, [[-2.1, -0.8], [-2.0, -0.29], [-1.35, -0.205], [-1.35, -0.8]], 0, { color: paint.accent, nose: 0.6, bevel: 0.04 });
    for (const s of SIDES) {
      hull.hull(0.86, [[-2.0, -0.8], [-1.85, -0.27], [-1.35, -0.2], [-1.35, -0.8]], s * 0.72, { color: paint.main, nose: 0.86, bevel: 0.05 })
        .box(0.3, 0.02, 0.24, [s * 0.72, -0.236, -1.62], { color: BLACK, rot: [-0.14, 0, 0] })
        // Collar beside the head, with its bolts
        .hull(0.16, [[-1.95, -0.7], [-1.8, -0.14], [-1.5, 0.03], [-1.1, 0.07], [-1.1, -0.7]], s * 1.6, { color: paint.second, bevel: 0.03 })
        .hull(0.03, [[-1.84, -0.5], [-1.75, -0.19], [-1.5, -0.05], [-1.5, -0.5]], s * 1.51, { color: paint.main, bevel: 0.006 });
      for (let i = 0; i < 4; i++) hull.cylinder(0.018, 0.02, [s * 1.51, -0.13 - i * 0.12, -1.7 + i * 0.01], { color: METAL, sides: 6, rot: [0, 0, Math.PI / 2] });
      gauge(room, lamps, dials, s < 0 ? 'heat' : 'speed', [s * 0.335, -0.252, -1.0], 0.04, cabin.frame, cabin.glow);
      room.box(0.045, 0.2, 0.02, [s * 0.345, -0.4, -1.02], { color: tone(cabin.panel, 1.35), bevel: 0.005 });
      for (let i = 0; i < 3; i++) lamps.box(0.022, 0.012, 0.004, [s * 0.345, -0.34 - i * 0.035, -1.006], { color: i === 1 ? 0xffa030 : cabin.glow });
      switches(room, lamps, [s * 0.645, -0.156, -0.99], 6, 0.05, cabin.glow);
    }
    // The brow of the head reaches over the visor
    hull.hull(1.2, [[-1.75, 0.775], [-1.7, 0.82], [-1.2, 0.76], [-1.2, 0.59]], 0, { color: paint.main, nose: 0.8, bevel: 0.02 });
    signals.push([-0.035, -0.187, -0.98], [0, -0.187, -0.98], [0.035, -0.187, -0.98]);
  },

  // Condor, a gun platform with a framed glasshouse: ribs run from a ring in the nose to the pilot, a wide deck ahead
  kondor({ room, hull, lamps, signals }, cabin, paint) {
    const ring: Spot[] = [[0.46, -0.24], [0.545, 0.03], [0.44, 0.29], [0.2, 0.392], [0, 0.4]];
    shell(room, { window: [[1.02, -0.5], [1.03, 0.14], [0.94, 0.4], [0.6, 0.55], [0, 0.56]], frame: [0.03, 0.06] }, cabin);
    mullion(room, ring, 2.1, 0.013, cabin.frame);
    // Lines of the glass from the ring to the window
    for (const s of SIDES) for (const [i, x, y] of [[0, 1.02, -0.32], [1, 1.03, 0.1], [2, 0.8, 0.5], [3, 0.36, 0.56]] as const) {
      const [rx, ry] = ring[i]!;
      strut(room, at(s * rx, ry, 2.1), at(s * x, y, 1), 0.017, 0.03, i % 2 ? cabin.frame : tone(cabin.frame, 0.8));
    }
    // Low in the middle and rising to the tall screens at the pillars
    dashboard(room, [[1.3, 0.0], [0.86, 0.005], [0.55, 0.0], [0.515, -0.15], [0.45, -0.2], [0.3, -0.216], [0, -0.218]], 0.016, cabin, 0x2a3036);
    // Deck of the nose with a walkway and coloured cheeks
    for (const s of SIDES) {
      hull.sheet([at(0, -0.155, 3), at(s * 0.17, -0.16, 3), at(s * 0.44, -0.225, 1.35), at(0, -0.2, 1.35)], paint.main)
        .sheet([at(s * 0.17, -0.16, 3), at(s * 0.2, -0.19, 2.9), at(s * 0.56, -0.3, 1.3), at(s * 0.44, -0.225, 1.35)], paint.accent)
        .sheet([at(0, -0.1545, 2.97), at(s * 0.045, -0.156, 2.97), at(s * 0.12, -0.2045, 1.34), at(0, -0.1985, 1.34)], paint.second);
      strut(hull, at(s * 0.17, -0.16, 3), at(s * 0.44, -0.225, 1.35), 0.03, 0.02, paint.second);
      tuck(hull, [[0, -0.2], [s * 0.44, -0.225]], 1.35, paint.main);
      tuck(hull, [[0, -0.1985], [s * 0.12, -0.2045]], 1.34, paint.second);
      tuck(hull, [[s * 0.44, -0.225], [s * 0.56, -0.3]], 1.33, paint.accent);
      // Reading lights at the pillars, and a grip
      room.cylinder(0.02, 0.06, [s * 0.9, 0.12, -0.96], { color: METAL, sides: 10, rot: [0.7, 0, s * 0.5] });
      lamps.cylinder(0.013, 0.004, [s * 0.895, 0.095, -0.94], { color: 0xfff0d0, sides: 10, rot: [0.7, 0, s * 0.5] });
      strut(room, [s * 0.985, 0.03, -0.93], [s * 0.97, 0.18, -0.92], 0.016, 0.016, cabin.accent);
      room.box(0.09, 0.06, 0.02, [s * 0.45, -0.24, -1.0], { color: tone(cabin.panel, 1.25), bevel: 0.006 });
      for (let i = 0; i < 3; i++) lamps.box(0.018, 0.009, 0.004, [s * (0.425 + i * 0.026), -0.23, -0.988], { color: i === 1 ? 0xffb040 : cabin.glow });
      for (let i = 0; i < 3; i++) room.cylinder(0.008, 0.02, [s * (0.425 + i * 0.026), -0.255, -0.985], { color: 0xc8ccd0, sides: 10, rot: [Math.PI / 2, 0, 0] });
    }
    signals.push([-0.05, -0.213, -0.965], [0, -0.213, -0.965], [0.05, -0.213, -0.965]);
  },

  // Colossus, a small head sunk behind a collar of armour: a slit through a thick wall, plates of the chest and the collar around it
  kolos({ room, hull, lamps, dials, signals }, cabin, paint) {
    shell(room, { window: [[0.965, -0.5], [0.965, 0.26], [0.89, 0.41], [0, 0.41]], frame: [0.052, 0.12], reveal: 0.028, ribs: 0.06 }, cabin);
    dashboard(room, [[1.3, -0.125], [0.38, -0.128], [0.36, -0.15], [0.3, -0.15], [0.28, -0.138], [0, -0.138]], 0.02, cabin, tone(cabin.panel, 0.7));
    hull.hull(0.34, [[-2.3, -0.9], [-2.2, -0.31], [-1.5, -0.2], [-1.5, -0.9]], 0, { color: paint.second, nose: 0.7, bevel: 0.05 });
    for (const s of SIDES) {
      hull.hull(1.1, [[-2.3, -0.9], [-2.05, -0.27], [-1.5, -0.185], [-1.5, -0.9]], s * 0.92, { color: paint.main, nose: 0.85, bevel: 0.08 })
        // The collar stands higher than the window, with an edge in the colour of the unit
        .hull(0.3, [[-2.2, -0.8], [-2.05, -0.08], [-1.75, 0.12], [-1.2, 0.18], [-1.2, -0.8]], s * 1.8, { color: paint.second, bevel: 0.06 })
        .hull(0.08, [[-2.1, -0.18], [-2.02, -0.07], [-1.76, 0.11], [-1.7, 0.04], [-1.94, -0.18]], s * 1.64, { color: paint.accent, bevel: 0.015 });
      for (let i = 0; i < 3; i++) hull.cylinder(0.035, 0.03, [s * 1.645, -0.26 - i * 0.14, -1.9], { color: METAL, sides: 6, rot: [0, 0, Math.PI / 2] });
      gauge(room, lamps, dials, s < 0 ? 'heat' : 'speed', [s * 0.33, -0.215, -0.97], 0.046, cabin.frame, cabin.glow);
      // Pipes in the corners, rivets along the walls
      strut(room, [s * 0.925, 0.3, -0.9], [s * 0.925, -0.12, -0.9], 0.03, 0.03, 0x6a3a24);
      for (const y of [0.22, 0.02]) room.box(0.05, 0.02, 0.045, [s * 0.925, y, -0.9], { color: METAL, bevel: 0.005 });
      for (let i = 0; i < 6; i++) room.cylinder(0.011, 0.014, at(s * 0.965, -0.2 + i * 0.085, 0.9), { color: 0x9a8c70, sides: 6, rot: [Math.PI / 2, 0, 0] });
      switches(room, lamps, [s * 0.62, -0.114, -0.985], 6, 0.052, cabin.glow);
    }
    for (let i = -8; i <= 8; i++) room.cylinder(0.011, 0.014, [i * 0.1, 0.425, -0.93], { color: 0x9a8c70, sides: 6, rot: [Math.PI / 2, 0, 0] });
    // Warning stripes under the brow
    for (let i = -9; i <= 9; i++) room.box(0.036, 0.018, 0.004, [i * 0.042, 0.378, -0.93], { color: i % 2 ? BLACK : cabin.accent, rot: [0, 0, 0.5], bevel: 0.001 });
    // A valve on the pipe at the right
    const valve = 0xa02818;
    room.cylinder(0.045, 0.014, [0.875, 0.12, -0.87], { color: valve, sides: 14, rot: [Math.PI / 2, 0, 0] }).cylinder(0.031, 0.018, [0.875, 0.12, -0.87], { color: BLACK, sides: 14, rot: [Math.PI / 2, 0, 0] })
      .box(0.08, 0.011, 0.014, [0.875, 0.12, -0.863], { color: valve, bevel: 0.002 }).box(0.011, 0.08, 0.014, [0.875, 0.12, -0.863], { color: valve, bevel: 0.002 });
    signals.push([-0.05, -0.139, -0.985], [0, -0.139, -0.985], [0.05, -0.139, -0.985]);
  },
};

/** Everything around the pilot that follows from the shape of the mech. The screens are added by `Cockpit`. */
export function cabinParts(chassis: ChassisId, cabin: Cabin, paint: Paint): CabinParts {
  const parts: CabinParts = { room: new ShapeBuilder(0.8), hull: new ShapeBuilder(2.4), lamps: new ShapeBuilder(), dials: [], signals: [] };
  BUILD[chassis](parts, cabin, paint);
  return parts;
}

/** Frame around a screen of width `w` and height `h` with its corners cut off, standing at the origin. `size` is smaller for the near screens, so that all frames look alike. */
export function bezel(w: number, h: number, size: number, chassis: ChassisId, cabin: Cabin): ShapeBuilder {
  const f = new ShapeBuilder(0.8);
  const [t, c] = [cabin.rim * size, cabin.cut * size];
  const [x, y] = [w / 2 + t / 2, h / 2 + t / 2];
  const k = c + t * 0.6;
  const line: V3[] = [[x, y - k, 0], [x - k, y, 0], [k - x, y, 0], [-x, y - k, 0], [-x, k - y, 0], [k - x, -y, 0], [x - k, -y, 0], [x, k - y, 0]];
  line.forEach((p, i) => strut(f, p, line[(i + 1) % 8]!, t, (cabin.trim === 'glass' ? 0.035 : cabin.trim === 'tube' ? 0.09 : 0.06) * size, i % 2 ? cabin.frame : tone(cabin.frame, 1.12)));
  // What the frame leaves open at the corners of the picture
  for (const i of SIDES) for (const j of SIDES) f.sheet([[i * w / 2, j * h / 2, 0.006], [i * (w / 2 - c), j * h / 2, 0.006], [i * w / 2, j * (h / 2 - c), 0.006]], BLACK, [0, 0, 1]);
  f.box(w + 0.02, h + 0.02, 0.12, [0, 0, -0.09], { color: cabin.panel, bevel: 0.01 });
  if (chassis === 'sakal' || chassis === 'kolos') {
    for (const i of SIDES) for (const j of SIDES) f.cylinder(0.007, 0.012, [i * (x - k * 0.4), j * (y - k * 0.4), chassis === 'kolos' ? 0.05 : 0.032], { color: 0xb0b0a8, sides: 6, rot: [Math.PI / 2, 0, 0] });
  }
  // The shape goes on behind the frame: fins that cool the tubes, a spine on the light screens
  if (chassis === 'kolos') for (const i of SIDES) for (let j = -2; j <= 2; j++) f.box(0.02, 0.012, 0.09, [i * (x + t * 0.55), j * h * 0.15, -0.01], { color: tone(cabin.frame, 0.7), bevel: 0.003 });
  if (chassis === 'rys') for (const i of SIDES) f.box(0.012, h * 0.4, 0.05, [i * (x + t * 0.5), 0, -0.005], { color: cabin.accent, bevel: 0.004 });
  if (chassis === 'lelek') for (const i of SIDES) f.box(0.01, h * 0.24, 0.03, [i * (x + t * 0.4), 0, 0.012], { color: BLACK, bevel: 0.002 });
  return f;
}
