import type { BuildingSpec } from './arena';
import type { Battle } from './battle';
import type { VehicleId } from './chassis';
import { at, atop, drive } from './stages';
import type { Unit } from './unit';
import type { Vec2 } from './vec';

type Side = 'north' | 'south' | 'east' | 'west';
export interface Fort extends Vec2 {
  tag: string;
  /** Half of the length of a side, from the middle to the middle of a wall */
  half: number;
  gates: readonly Side[];
}

const TOWER = 22;
const GATE = 36;

/** Walls with a tower at each corner and gates in some of the sides. A sneaking mech can climb over them. */
export function ramparts(f: Fort): BuildingSpec[] {
  const list: BuildingSpec[] = [];
  const own = { team: 1, tag: f.tag } as const;
  for (const i of [-1, 1]) for (const j of [-1, 1]) list.push(at('bastion', f.x + i * f.half, f.z + j * f.half, own));
  const run = 2 * f.half - TOWER;
  for (const side of ['north', 'south', 'east', 'west'] as const) {
    const turned = side === 'east' || side === 'west';
    const off = side === 'north' || side === 'west' ? -f.half : f.half;
    const put = (kind: 'rampart' | 'gate', along: number, wide: number) => {
      const [x, z] = turned ? [f.x + off, f.z + along] : [f.x + along, f.z + off];
      list.push(at(kind, x, z, kind === 'gate' ? { team: 1, tag: `${f.tag}-gate`, turned, tall: 0.62 } : { ...own, wide, deep: 1, turned }));
    };
    const gate = f.gates.includes(side);
    const stretch = gate ? (run - GATE) / 2 : run;
    const n = Math.max(1, Math.round(stretch / 48));
    for (const s of gate ? [-1, 1] : [0]) for (let k = 0; k < n; k++) put('rampart', s * (GATE / 2 + stretch / 2) + ((k + 0.5) / n - 0.5) * stretch, stretch / n / 48);
    if (gate) put('gate', 0, 1);
  }
  return list;
}

/** Watch of a fort: machines that walk around the yard and outside the walls, towers on the corners, and squads at the gates. */
export function garrison(b: Battle, f: Fort, o: { inside: VehicleId[]; outside: VehicleId[]; towers: number; squads: number; sight: number }): Unit[] {
  const ring = (r: number, turn: number): Vec2[] => {
    const way = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => ({ x: f.x + i! * r, z: f.z + j! * r }));
    return [...way.slice(turn % 4), ...way.slice(0, turn % 4)];
  };
  const list: Unit[] = [];
  const corners = ring(f.half, Math.floor(b.random() * 4));
  for (let i = 0; i < o.towers; i++) list.push(atop(b, i % 2 ? 'flak' : 'turret', corners[i % 4]!, { tag: f.tag, sight: o.sight + 60 }));
  o.inside.forEach((kind, i) => {
    const way = ring(f.half * 0.62, i);
    const u = b.addVehicle(1, kind, way[0]!, { tag: f.tag, sight: o.sight });
    drive(u, way, 0.25);
    list.push(u);
  });
  o.outside.forEach((kind, i) => {
    const way = ring(f.half + 34, i * 2);
    const u = b.addVehicle(1, kind, way[0]!, { tag: f.tag, sight: o.sight });
    drive(u, i % 2 ? [...way].reverse() : way, 0.3);
    list.push(u);
  });
  for (let i = 0; i < o.squads; i++) {
    const way = ring(f.half * 0.4, i);
    b.addSquad(1, way[0]!, { tag: f.tag, route: [...way, ...way, ...way] });
  }
  return list;
}
