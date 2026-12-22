import type { BuildingKind, BuildingSpec } from './arena';
import { BUILDINGS } from './arena';
import { DECK, HILL, PAVEMENT, QUAY, VIADUCT, cityHeight, cityPlan, toKerb, toLine } from './streets';
import { createRandom, type Vec2 } from './vec';

type Quarter = 'old' | 'homes' | 'works' | 'docks' | 'offices';
const quarter = (x: number, z: number): Quarter => {
  if (x > 610) return 'docks';
  if (Math.hypot(x - HILL.x, z - HILL.z) < 300) return 'old';
  if (x < -375) return 'works';
  if (z < 110 && x > 130) return 'offices';
  return 'homes';
};

interface Plot {
  kind: BuildingKind;
  /** Width along the street, depth and height in metres */
  w: number;
  d: number;
  h: number;
}

/** A turned rectangle on the ground */
interface Lot {
  x: number;
  z: number;
  /** Half of width and depth */
  u: number;
  v: number;
  cos: number;
  sin: number;
}
/** Whether two turned rectangles overlap: there is no line between them along any of their sides. */
function overlap(a: Lot, b: Lot): boolean {
  const [dx, dz] = [b.x - a.x, b.z - a.z];
  for (const [p, q] of [[a, b], [b, a]] as const) {
    for (const [ax, az, own] of [[p.cos, -p.sin, p.u], [p.sin, p.cos, p.v]] as const) {
      const other = q.u * Math.abs(q.cos * ax - q.sin * az) + q.v * Math.abs(q.sin * ax + q.cos * az);
      if (Math.abs(dx * ax + dz * az) > own + other - 0.15) return false;
    }
  }
  return true;
}

/**
 * Houses along all streets, turned like the street in front of them, then sheds and annexes in the yards behind.
 * `open` are places kept free, with their radius.
 */
export function cityBlocks(open: readonly (Vec2 & { radius: number })[]): BuildingSpec[] {
  const random = createRandom(4711);
  const some = (a: number, b: number) => a + random() * (b - a);
  const pick = <T>(of: readonly T[]) => of[Math.floor(random() * of.length)]!;
  const list: BuildingSpec[] = [];
  const cells = new Map<number, Lot[]>();
  const key = (x: number, z: number) => Math.floor(x / 40) * 1000 + Math.floor(z / 40);

  const plot = (q: Quarter, broad: boolean): Plot => {
    const roll = random();
    if (q === 'old') {
      if (roll < 0.3) return { kind: 'towerA', w: some(20, 28), d: some(20, 27), h: some(52, 100) };
      if (roll < 0.62) return { kind: 'towerB', w: some(17, 26), d: some(18, 28), h: some(30, 62) };
      return { kind: roll < 0.8 ? 'blockB' : 'blockA', w: some(16, 30), d: some(14, 20), h: some(17, 32) };
    }
    if (q === 'offices') {
      if (roll < 0.22) return { kind: 'towerA', w: some(24, 32), d: some(24, 30), h: some(45, 84) };
      if (roll < 0.45) return { kind: 'towerB', w: some(20, 30), d: some(20, 28), h: some(26, 52) };
      return { kind: 'blockB', w: some(24, 42), d: some(16, 24), h: some(12, 26) };
    }
    if (q === 'works') {
      if (roll < 0.62) return { kind: 'factory', w: some(34, 56), d: some(24, 36), h: some(11, 19) };
      if (roll < 0.72) return { kind: 'stack', w: 9, d: 9, h: some(44, 80) };
      if (roll < 0.86) return { kind: 'fuel', w: some(13, 19), d: some(13, 19), h: some(10, 16) };
      return { kind: 'hangar', w: some(30, 40), d: some(24, 32), h: some(11, 16) };
    }
    if (q === 'docks') {
      if (roll < 0.35) return { kind: 'hangar', w: some(34, 48), d: some(24, 32), h: some(12, 17) };
      return { kind: 'crates', w: 13, d: 6.5, h: pick([6, 6, 12, 12, 17]) };
    }
    if (roll < 0.1) return { kind: 'ruin', w: some(24, 38), d: some(13, 17), h: some(14, 28) };
    if (roll < 0.14) return { kind: 'towerB', w: 22, d: 24, h: some(36, 54) };
    if (roll < 0.34) return { kind: 'blockB', w: some(16, 26), d: some(13, 18), h: some(10, 17) };
    return { kind: 'blockA', w: some(20, broad ? 44 : 34), d: some(12, 16), h: some(12, broad ? 32 : 24) };
  };

  const put = (p: Plot, x: number, z: number, yaw: number, kerb: number, rise: number): boolean => {
    const lot: Lot = { x, z, u: p.w / 2, v: p.d / 2, cos: Math.cos(yaw), sin: Math.sin(yaw) };
    const reach = Math.hypot(lot.u, lot.v);
    if (x + reach > QUAY - 3 || open.some((o) => Math.hypot(x - o.x, z - o.z) < o.radius + reach * 0.75)) return false;
    let [low, high] = [Infinity, -Infinity];
    for (const i of [-1, 0, 1]) {
      for (const j of [-1, 0, 1]) {
        const [a, b] = [i * lot.u, j * lot.v];
        const [px, pz] = [x + a * lot.cos + b * lot.sin, z + b * lot.cos - a * lot.sin];
        if (toKerb(px, pz) < kerb) return false;
        const h = cityHeight(px, pz, 0.3);
        low = Math.min(low, h);
        high = Math.max(high, h);
      }
    }
    // Neither in the canal nor across a retaining wall
    if (low < 3 || high - low > rise || toLine(VIADUCT, x, z).distance < reach + 10) return false;
    for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) if (cells.get(key(x + i * 40, z + j * 40))?.some((o) => overlap(o, lot))) return false;
    cells.set(key(x, z), [...(cells.get(key(x, z)) ?? []), lot]);
    const b = BUILDINGS[p.kind];
    list.push({ kind: p.kind, x, z, yaw, wide: p.w / b.w, deep: p.d / b.d, tall: p.h / b.h });
    return true;
  };

  for (const { half, line } of cityPlan().streets) {
    for (const side of [1, -1]) {
      let need = random() * 12;
      let next = plot(quarter(line[0]!.x, line[0]!.z), half > 9);
      let tries = 0;
      for (let k = 1; k < line.length; k++) {
        const [a, b] = [line[k - 1]!, line[k]!];
        const l = Math.hypot(b.x - a.x, b.z - a.z);
        if (l < 0.1) continue;
        const [tx, tz] = [(b.x - a.x) / l, (b.z - a.z) / l];
        for (let s = 0; s < l; s += 3) {
          need -= Math.min(3, l - s);
          if (need > 0) continue;
          const [x, z] = [a.x + tx * s, a.z + tz * s];
          const off = half + PAVEMENT + next.d / 2 + (next.kind === 'stack' || next.kind === 'fuel' ? 6 : 0.4);
          // The front of a house is its +Z side and looks at the street.
          const [nx, nz] = [-tz * side, tx * side];
          if (put(next, x + nx * off, z + nz * off, Math.atan2(-nx, -nz), PAVEMENT - 0.6, 5)) {
            const width = next.w;
            next = plot(quarter(x + nx * 20, z + nz * 20), half > 9);
            need = (width + next.w) / 2 + (random() < 0.8 ? 0.4 : some(6, 14));
            tries = 0;
          } else if (++tries % 5 === 0) {
            next = plot(quarter(x + nx * 20, z + nz * 20), half > 9);
            next.w *= 0.8;
          }
        }
      }
    }
  }
  // What stands in the yards
  for (let gx = -780; gx < QUAY; gx += 19) {
    for (let gz = -740; gz < 750; gz += 19) {
      const [x, z] = [gx + some(-5, 5), gz + some(-5, 5)];
      const kerb = toKerb(x, z);
      if (kerb < 14 || kerb > 60) continue;
      const q = quarter(x, z);
      const yaw = Math.round(random() * 3) * 0.4;
      if (q === 'docks') put({ kind: 'crates', w: 13, d: 6.5, h: pick([6, 12, 17]) }, x, z, random() < 0.5 ? 0 : 1.5708, 5, 3);
      else if (q === 'works') put(random() < 0.35 ? { kind: 'factory', w: 30, d: 22, h: some(10, 15) } : random() < 0.5 ? { kind: 'fuel', w: 14, d: 14, h: 11 } : { kind: 'crates', w: 13, d: 6, h: 6 }, x, z, yaw, 6, 4);
      else if (random() < 0.3) put(q === 'homes' ? { kind: 'shed', w: 9, d: 6.5, h: 4.6 } : { kind: 'blockB', w: 16, d: 14, h: some(9, 20) }, x, z, yaw, 6, 4);
    }
  }
  for (const z of [-560, -330, -120, 250, 420, 600]) list.push({ kind: 'crane', x: QUAY - 12, z, tall: some(0.8, 1.15) });
  return [...list, ...viaduct()];
}

/** Carriageway on piers. Shooting a pier brings down the spans that rest on it. */
function viaduct(): BuildingSpec[] {
  const list: BuildingSpec[] = [];
  const span = 5;
  for (let k = 0; k + 1 < VIADUCT.length; k += span) {
    const [a, b] = [VIADUCT[k]!, VIADUCT[Math.min(VIADUCT.length - 1, k + span)]!];
    const yaw = Math.atan2(a.x - b.x, a.z - b.z);
    const l = Math.hypot(a.x - b.x, a.z - b.z);
    const [x, z] = [(a.x + b.x) / 2, (a.z + b.z) / 2];
    list.push({ kind: 'deck', x, z, yaw, top: DECK, deep: (l + 2.4) / BUILDINGS.deck.d, wide: 1, tall: 1 });
    const ground = cityHeight(a.x, a.z, 0.3);
    if (k > 0 && DECK - ground > 9) list.push({ kind: 'pier', x: a.x, z: a.z, yaw, tall: (DECK - 2.2 - ground) / BUILDINGS.pier.h, wide: 1, deep: 1 });
  }
  return list;
}
