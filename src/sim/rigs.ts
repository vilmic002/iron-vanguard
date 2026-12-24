import type { Arena, Building, BuildingKind, BuildingSpec } from './arena';
import { BUILDINGS, covers } from './arena';
import type { Battle } from './battle';
import type { Site } from './crew';
import { alive, type Unit } from './unit';
import { distance2d, wrapAngle, type Vec2, type Vec3 } from './vec';

/** Something huge that moves as a whole and carries whoever stands on it: a harvester, a ship that takes off, a train. */
export interface Pose extends Vec3 { heading: number }
/** Where a part sits, seen from the middle of its rig: `x` to the right, `z` to the back, `y` above its foot */
export interface Spot { of: { id: string } & Pose; x: number; y: number; z: number; yaw: number }
export interface RigPart { b: Building; spot: Spot }
export interface Rig extends Pose {
  id: string;
  parts: RigPart[];
  /** Only for the eye: how far its nose has dropped */
  pitch: number;
  /** Height of the ground on which it stood in the beginning */
  y0: number;
  /** Fire below its engines, 0..1 */
  thrust: number;
  /** How far its ramp has been raised, 0..1 */
  shut: number;
  /** It has left the map. */
  gone: boolean;
  /** Places of work that move along */
  sites: { site: Site; x: number; z: number }[];
}

/** A place on a rig, in the coordinates of the map */
export const placeOn = (r: Pose, x: number, z: number): Vec2 => {
  const [cos, sin] = [Math.cos(r.heading), Math.sin(r.heading)];
  return { x: r.x + x * cos + z * sin, z: r.z + z * cos - x * sin };
};
/** A place on the map, seen from a rig */
export const seenFrom = (r: Pose, p: Vec2): Vec2 => {
  const [cos, sin] = [Math.cos(r.heading), Math.sin(r.heading)];
  const [dx, dz] = [p.x - r.x, p.z - r.z];
  return { x: dx * cos - dz * sin, z: dx * sin + dz * cos };
};

type Part = readonly [kind: BuildingKind, x: number, y: number, z: number, o?: Omit<BuildingSpec, 'kind' | 'x' | 'z' | 'top' | 'yaw'> & { yaw?: number }];
/** The buildings of a rig, each given by its place on it */
export function rigged(id: string, pose: Pose, parts: readonly Part[]): BuildingSpec[] {
  const of = { id, ...pose };
  return parts.map(([kind, x, y, z, o = {}]) => {
    const { yaw = 0, ...rest } = o;
    const at = placeOn(pose, x, z);
    return { kind, ...at, ...rest, yaw: pose.heading + yaw, top: pose.y + y + BUILDINGS[kind].h * (o.tall ?? 1), rig: { of, x, y, z, yaw } };
  });
}

/** All rigs of a map; called when it is built. */
export function assemble(buildings: readonly Building[], specs: readonly BuildingSpec[]): Rig[] {
  const rigs = new Map<string, Rig>();
  specs.forEach((s, i) => {
    if (!s.rig) return;
    const { of } = s.rig;
    if (!rigs.has(of.id)) rigs.set(of.id, { id: of.id, x: of.x, y: of.y, z: of.z, heading: of.heading, parts: [], pitch: 0, y0: of.y, thrust: 0, shut: 0, gone: false, sites: [] });
    rigs.get(of.id)!.parts.push({ b: buildings[i]!, spot: s.rig });
  });
  return [...rigs.values()];
}

export const rigOf = (arena: Arena, id: string): Rig => arena.rigs.find((r) => r.id === id)!;
/** The floors of a rig: whoever stands on one of them goes along. */
const floors = (r: Rig) => r.parts.filter((p) => p.b.bridge && !p.b.dead).map((p) => p.b);
/** Whether somebody stands on a rig, or is in the air just above it */
export function aboard(r: Rig, m: Vec3, list = floors(r)): boolean {
  return list.some((o) => m.y > o.y + o.h - 1.4 && m.y < o.y + o.h + 45 && covers(o, m.x, m.z, 0.5));
}

/** Seconds after which the squares of the arena learn where the parts are; until then they lie within the margin of the old ones. */
const SORT = 4;
const sorted = new WeakMap<Rig, Pose>();

/** Put a rig somewhere else, with everything that stands on it. */
export function moveRig(b: Battle, r: Rig, to: Pose): void {
  const [dy, turn] = [to.y - r.y, wrapAngle(to.heading - r.heading)];
  if (!dy && !turn && to.x === r.x && to.z === r.z) return;
  const list = floors(r);
  const before = { x: r.x, y: r.y, z: r.z, heading: r.heading };
  const hangs = b.hook.hangsOn(r.id, b.player.mech);
  const riders = b.units.filter((u) => u.chassis.kind !== 'air' && ((u.player && hangs) || aboard(r, u.mech, list)));
  const squads = b.infantry.squads.filter((s) => !s.aboard && list.some((o) => covers(o, s.x, s.z, 0.5)) && s.soldiers.some((p) => p.y > r.y + 1.5));
  Object.assign(r, { x: to.x, y: to.y, z: to.z, heading: to.heading });
  const shift = (p: Vec2) => Object.assign(p, placeOn(r, ...pair(seenFrom(before, p))));
  for (const u of riders) {
    shift(u.mech);
    u.mech.y += dy;
    u.mech.heading = wrapAngle(u.mech.heading + turn);
    if (u.ai?.post) u.ai.post = shift({ ...u.ai.post });
  }
  for (const s of squads) {
    shift(s);
    s.route = s.route.map((p) => shift({ ...p }));
    for (const p of s.soldiers) {
      shift(p);
      p.y += dy;
    }
  }
  b.hook.ride(r.id, shift, dy, b.player.mech.vault);
  for (const s of r.sites) Object.assign(s.site, placeOn(r, s.x, s.z));
  const old = sorted.get(r);
  const sort = !old || distance2d(old, r) > SORT || Math.abs(wrapAngle(old.heading - r.heading)) > 0.04;
  if (sort) sorted.set(r, { ...to });
  for (const { b: o, spot } of r.parts) {
    if (o.dead) continue;
    const yaw = r.heading + spot.yaw;
    Object.assign(o, placeOn(r, spot.x, spot.z), { y: r.y + spot.y, yaw, cos: Math.cos(yaw), sin: Math.sin(yaw) });
    if (sort) b.arena.sort(o);
  }
}
const pair = (p: Vec2): [number, number] => [p.x, p.z];

/** Whoever stands in its way is pushed aside, and hurt. Returns those it has touched. */
export function plough(b: Battle, r: Rig, wide: number, long: number, dt: number, damage: number): Unit[] {
  const hit: Unit[] = [];
  for (const u of b.units) {
    if (!alive(u) || u.chassis.kind === 'air' || u.mech.y > r.y + 5) continue;
    const at = seenFrom(r, u.mech);
    const [px, pz] = [wide / 2 + u.chassis.radius - Math.abs(at.x), long / 2 + u.chassis.radius - Math.abs(at.z)];
    if (px <= 0 || pz <= 0) continue;
    hit.push(u);
    // To the nearer side, so that nobody is pushed along in front of it for ever.
    const side = Math.sign(at.x || 1) * Math.min(px, 14 * dt);
    const to = placeOn(r, at.x + side, at.z);
    Object.assign(u.mech, to);
    if (!u.mech.airborne) u.mech.y = Math.max(b.arena.terrain.height(to.x, to.z), b.arena.footing(to.x, to.z) < r.y + 5 ? b.arena.footing(to.x, to.z) : -Infinity);
    b.scorch(u, damage * dt);
  }
  return hit;
}

/** A way through corners that a long thing can follow: it is cut into short pieces, and the corners are rounded. */
export class Track {
  private readonly points: Vec2[] = [];
  private readonly at: number[] = [0];

  constructor(corners: readonly Vec2[], round: number) {
    let from = corners[0]!;
    this.points.push({ ...from });
    corners.forEach((c, i) => {
      if (!i) return;
      const next = corners[i + 1];
      if (!next) return this.line(from, c);
      const [l, m] = [distance2d(from, c), distance2d(c, next)];
      const r = Math.min(round, l * 0.9, m / 2);
      const [a, e] = [mix(c, from, r / l), mix(c, next, r / m)];
      this.line(from, a);
      for (let k = 1; k <= 16; k++) this.add(mix(mix(a, c, k / 16), mix(c, e, k / 16), k / 16));
      from = e;
    });
  }

  private line(a: Vec2, b: Vec2): void {
    const n = Math.max(1, Math.round(distance2d(a, b) / 12));
    for (let k = 1; k <= n; k++) this.add(mix(a, b, k / n));
  }

  private add(p: Vec2): void {
    this.at.push(this.at.at(-1)! + distance2d(p, this.points.at(-1)!));
    this.points.push(p);
  }

  get length(): number {
    return this.at.at(-1)!;
  }

  point(s: number): Vec2 {
    const last = this.points.length - 1;
    // Beyond its ends it goes straight on.
    if (s <= 0) return mix(this.points[0]!, this.points[1]!, s / this.at[1]!);
    if (s >= this.length) return mix(this.points[last - 1]!, this.points[last]!, 1 + (s - this.length) / (this.at[last]! - this.at[last - 1]!));
    let i = 1;
    while (this.at[i]! < s) i++;
    return mix(this.points[i - 1]!, this.points[i]!, (s - this.at[i - 1]!) / (this.at[i]! - this.at[i - 1]!));
  }

  /** Where a thing of a certain length is, and where it looks, once its middle has come so far */
  pose(s: number, long: number): Vec2 & { heading: number } {
    const [front, back] = [this.point(s + long / 2), this.point(s - long / 2)];
    return { x: (front.x + back.x) / 2, z: (front.z + back.z) / 2, heading: Math.atan2(back.x - front.x, back.z - front.z) };
  }

  /** How far along the point nearest to a place is */
  nearest(p: Vec2): number {
    // Every eighth point first, then those around the best of them
    let [best, least] = [0, Infinity];
    const look = (from: number, to: number, by: number) => {
      for (let i = Math.max(0, from); i <= Math.min(this.points.length - 1, to); i += by) {
        const d = distance2d(this.points[i]!, p);
        if (d < least) [best, least] = [i, d];
      }
    };
    look(0, this.points.length, 8);
    look(best - 8, best + 8, 1);
    return this.at[best]!;
  }
}
const mix = (a: Vec2, b: Vec2, k: number): Vec2 => ({ x: a.x + (b.x - a.x) * k, z: a.z + (b.z - a.z) * k });
