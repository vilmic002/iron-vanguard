import { smoothstep } from './terrain';
import { clamp, type Vec2 } from './vec';

/** Half the width of the carriageway in metres, and the way of its middle, sampled every few metres. */
export interface Street {
  half: number;
  line: Vec2[];
}

/** The square on the hill, around which the old town lies in rings. */
export const HILL = { x: -80, z: -330 } as const;
const HEIGHTS = { x: 425, z: -400 } as const;
/** Quay in the east; beyond it lies the sea. */
export const QUAY = 706;
/** Height of the water in canal and harbour, of the low town, and of the carriageway of the viaduct */
export const WATER = 0.8;
const LOW = 4;
export const DECK = 24;
/** Pavement between the kerb and the houses */
export const PAVEMENT = 3.4;

/** A smooth curve through some points, with a point about every six metres. */
function curve(points: readonly (readonly [number, number])[], closed = false): Vec2[] {
  const n = points.length;
  const at = (i: number) => points[closed ? (i + n) % n : clamp(i, 0, n - 1)]!;
  const line: Vec2[] = [];
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    const steps = Math.max(1, Math.round(Math.hypot(c[0] - b[0], c[1] - b[1]) / 6));
    for (let k = 0; k < steps; k++) {
      const t = k / steps;
      const f = (j: 0 | 1) => 0.5 * (2 * b[j] + (c[j] - a[j]) * t + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * t * t + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * t ** 3);
      line.push({ x: f(0), z: f(1) });
    }
  }
  const last = at(closed ? n : n - 1);
  line.push({ x: last[0], z: last[1] });
  return line;
}
const ring = (r: number, wobble: number) => curve(Array.from({ length: 16 }, (_, i) => {
  const a = (i / 16) * Math.PI * 2;
  const k = r + Math.sin(a * 3 + r) * wobble;
  return [HILL.x + Math.cos(a) * k, HILL.z + Math.sin(a) * k] as const;
}), true);

const CANAL = curve([[-1100, 230], [-820, 205], [-560, 150], [-280, 205], [10, 190], [290, 125], [540, 165], [900, 185]]);
const canalAt = (x: number) => {
  const i = CANAL.findIndex((p) => p.x > x);
  return CANAL[Math.max(0, i)]!.z;
};
const bank = (side: number) => curve(Array.from({ length: 18 }, (_, i) => {
  const x = -790 + (i * 1395) / 17;
  return [x, canalAt(x) + side * 33] as const;
}));
const toHill = (p: Vec2) => Math.hypot(p.x - HILL.x, p.z - HILL.z);

/** Elevated road from the second terrace of the hill to a ramp in the south. */
export const VIADUCT = curve([[-262, -196], [-338, -70], [-372, 90], [-352, 260], [-300, 420], [-262, 548]]);
export const RAMP = curve([[-262, 548], [-240, 610], [-214, 700]]);

function build(): Street[] {
  const list: Street[] = [];
  const add = (half: number, line: Vec2[]) => line.length > 3 && list.push({ half, line });
  // Avenues
  add(12, curve([[70, 900], [55, 640], [-15, 400], [25, 230], [30, 90], [-20, -60], [-62, -190], [-80, -285]]));
  add(12, curve([[640, -760], [612, -480], [586, -220], [600, 0], [612, 260], [590, 520], [560, 800]]));
  add(11, curve([[196, -210], [330, -150], [450, -45], [598, 20]]));
  add(10, curve([[215, -395], [330, -470], [470, -520], [612, -510]]));
  add(11, curve([[-372, -300], [-520, -270], [-660, -190], [-800, -170]]));
  add(9, bank(-1));
  add(9, bank(1));
  // Under the viaduct
  add(12, curve([[-372, -60], [-376, 90], [-352, 260], [-300, 420], [-280, 500]]));
  // Two more bridges
  add(9, curve([[-585, 90], [-592, 170], [-580, 280]]));
  add(8, curve([[282, 40], [292, 130], [286, 220]]));
  // Rings and spokes of the old town
  add(9, ring(182, 5));
  add(10, ring(302, 9));
  for (const [a, bend] of [[0.55, 0.12], [-0.5, -0.1], [-1.45, 0.14], [-2.35, -0.12], [2.75, 0.1], [2.1, -0.08]] as const) {
    add(8, curve([50, 120, 182, 245, 302].map((r) => [HILL.x + Math.cos(a + bend * Math.sin(r / 70)) * r, HILL.z + Math.sin(a + bend * Math.sin(r / 70)) * r] as const)));
  }
  // Quarters with a grid of their own, each turned and spaced differently, and only as far as `inside` holds
  const grid = (at: Vec2, turn: number, us: readonly number[], vs: readonly number[], half: number, bow: number, inside: (p: Vec2) => boolean) => {
    const [c, s] = [Math.cos(turn), Math.sin(turn)];
    for (const [lines, across] of [[us, false], [vs, true]] as const) {
      lines.forEach((k, i) => {
        let part: Vec2[] = [];
        for (let l = -780; l <= 780; l += 6) {
          const m = k + Math.sin(l / 130 + i * 1.7) * bow;
          const [u, v] = across ? [l, m] : [m, l];
          const p = { x: at.x + u * c + v * s, z: at.z - u * s + v * c };
          if (inside(p)) part.push(p);
          else {
            add(half + (i % 3 === 1 ? 1.5 : 0), part);
            part = [];
          }
        }
        add(half + (i % 3 === 1 ? 1.5 : 0), part);
      });
    }
  };
  const south = (p: Vec2) => p.z > canalAt(p.x) + 33 && p.z < 760;
  grid({ x: 330, z: 480 }, 0.3, [-240, -150, -75, 15, 110, 190, 300], [-200, -120, -20, 60, 165, 250], 7.5, 7, (p) => south(p) && p.x > 20 + Math.max(0, p.z - 420) * 0.12 && p.x < 598);
  grid({ x: -160, z: 500 }, -0.24, [-120, -50, 30, 90], [-220, -140, -45, 55, 140, 215], 7, 5, (p) => south(p) && p.x < 20 && p.x > -290 + Math.max(0, 420 - p.z) * -0.25 && (p.z < 540 || p.x > -205));
  grid({ x: -560, z: 470 }, 0.12, [-190, -80, 50, 150], [-210, -90, 40, 160], 9, 12, (p) => south(p) && p.x > -800 && p.x < -335 + Math.max(0, p.z - 260) * 0.25);
  const north = (p: Vec2) => p.z < canalAt(p.x) - 33 && p.z > -740 && toHill(p) > 300;
  grid({ x: 400, z: -250 }, -0.38, [-190, -110, -25, 60, 150, 230], [-300, -215, -120, -40, 60, 150, 240, 330], 8, 6, (p) => north(p) && p.x > 150 && p.x < 592);
  grid({ x: 60, z: 40 }, 0.16, [-330, -240, -160, -20, 60, 150], [-60, 40], 7.5, 4, (p) => north(p) && p.x <= 150 && p.x > -380 && p.z > -110);
  grid({ x: -600, z: -300 }, 0.1, [-160, -40, 90, 180], [-330, -200, -60, 90, 210, 320], 9, 9, (p) => north(p) && p.x > -800 && p.x < -372);
  grid({ x: -60, z: -680 }, -0.13, [-270, -180, -110, -20, 80, 170, 260], [-60, 10, 60], 7, 8, (p) => north(p) && p.x > -372 && p.x <= 230 && p.z < -500);
  return list;
}

/** Everything about streets as pictures seen from above. */
interface Plan {
  streets: Street[];
  /** Distance to the nearest kerb: negative on the carriageway */
  edge: Float32Array;
  /** Distance to the middle of the nearest street */
  middle: Float32Array;
  /** Distance to the kerb of the second nearest street, which tells crossings */
  second: Float32Array;
}
const CELL = 2;
export const PLAN = { cells: 1009, cell: CELL, half: 1008 } as const;
let plan: Plan | null = null;

export function cityPlan(): Plan {
  if (plan) return plan;
  const n = PLAN.cells;
  const streets = build();
  const [edge, middle, second] = [new Float32Array(n * n).fill(99), new Float32Array(n * n).fill(99), new Float32Array(n * n).fill(99)];
  const own = new Float32Array(n * n).fill(99);
  const touched: number[] = [];
  for (const { half, line } of streets) {
    // Distances to this street first, so that its own parts do not count as a crossing
    touched.length = 0;
    const far = half + 34;
    for (let k = 1; k < line.length; k++) {
      const [a, b] = [line[k - 1]!, line[k]!];
      const [dx, dz] = [b.x - a.x, b.z - a.z];
      const l = dx * dx + dz * dz || 1;
      const cell = (v: number) => clamp(Math.round((v + PLAN.half) / CELL), 0, n - 1);
      for (let j = cell(Math.min(a.z, b.z) - far); j <= cell(Math.max(a.z, b.z) + far); j++) {
        for (let i = cell(Math.min(a.x, b.x) - far); i <= cell(Math.max(a.x, b.x) + far); i++) {
          const [x, z] = [i * CELL - PLAN.half, j * CELL - PLAN.half];
          const t = clamp(((x - a.x) * dx + (z - a.z) * dz) / l, 0, 1);
          const d = Math.hypot(x - a.x - dx * t, z - a.z - dz * t);
          const c = j * n + i;
          if (own[c] === 99) touched.push(c);
          if (d < own[c]!) own[c] = d;
        }
      }
    }
    for (const c of touched) {
      const d = own[c]!;
      own[c] = 99;
      if (d - half < edge[c]!) {
        second[c] = edge[c]!;
        edge[c] = d - half;
        middle[c] = d;
      } else if (d - half < second[c]!) second[c] = d - half;
    }
  }
  return (plan = { streets, edge, middle, second });
}

/** Distance to the nearest kerb; negative on a street. */
export function toKerb(x: number, z: number): number {
  const { edge } = cityPlan();
  const n = PLAN.cells;
  const fx = clamp((x + PLAN.half) / CELL, 0, n - 1.001);
  const fz = clamp((z + PLAN.half) / CELL, 0, n - 1.001);
  const [i, j] = [Math.floor(fx), Math.floor(fz)];
  const [u, v] = [fx - i, fz - j];
  const k = j * n + i;
  return (edge[k]! * (1 - u) + edge[k + 1]! * u) * (1 - v) + (edge[k + n]! * (1 - u) + edge[k + n + 1]! * u) * v;
}

export function toLine(line: readonly Vec2[], x: number, z: number): { distance: number; at: number } {
  let distance = Infinity;
  let at = 0;
  for (let k = 1; k < line.length; k++) {
    const [a, b] = [line[k - 1]!, line[k]!];
    const [dx, dz] = [b.x - a.x, b.z - a.z];
    const t = clamp(((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1), 0, 1);
    const d = Math.hypot(x - a.x - dx * t, z - a.z - dz * t);
    if (d < distance) [distance, at] = [d, k - 1 + t];
  }
  return { distance, at: at / (line.length - 1) };
}

/** Height that falls from knot to knot: pairs of radius and height. */
function slope(r: number, knots: readonly (readonly [number, number])[]): number {
  for (let i = 1; i < knots.length; i++) {
    const [[r0, h0], [r1, h1]] = [knots[i - 1]!, knots[i]!];
    if (r < r1) return h0 + (h1 - h0) * smoothstep(r0, r1, r);
  }
  return knots.at(-1)![1];
}

/** Ground of the city: retaining walls between the terraces of the hills, and streets that climb them. */
export function cityHeight(x: number, z: number, rough: number): number {
  const kerb = toKerb(x, z);
  const r = Math.hypot(x - HILL.x, z - HILL.z);
  const q = Math.hypot(x - HEIGHTS.x, (z - HEIGHTS.z) * 1.25);
  const wave = Math.sin(Math.atan2(z - HILL.z, x - HILL.x) * 5) * 7;
  const road = slope(r, [[66, 29], [160, 20], [206, 20], [280, 9], [322, 9], [420, 0]]) + slope(q, [[60, 13], [190, 0]]);
  const drop = (at: number, h: number, v: number) => (1 - smoothstep(at - 3, at + 4, v)) * h;
  const lots = drop(112, 9, r) + drop(240 + wave, 11, r) + drop(350 + wave, 9, r) + drop(82, 7, q) + drop(150, 6, q);
  const onRoad = 1 - smoothstep(1, 7, kerb);
  let h = LOW + lots + (road - lots) * onRoad;
  // Canal with quay walls; streets cross it on dams
  if (x < QUAY) {
    const canal = Math.abs(z - canalAt(x));
    h -= (1 - smoothstep(15, 20, canal)) * 7.5 * smoothstep(5, 9, kerb);
  }
  if (Math.abs(x + 238) < 60 && z > 520 && z < 720) {
    const { distance, at } = toLine(RAMP, x, z);
    h += (LOW + (DECK - LOW) * (1 - at) - h) * (1 - smoothstep(8, 13, distance)) * smoothstep(543, 550, z);
  }
  // Hills around the city, the sea in the east
  const out = smoothstep(800, 990, Math.max(-x, Math.abs(z)));
  const sea = smoothstep(QUAY, QUAY + 8, x);
  return (h + out * rough * 130) * (1 - sea) - sea * 4;
}
