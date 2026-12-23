import type { Building, Pool } from './arena';
import type { Battle } from './battle';
import { covers } from './arena';
import type { SectionId } from './chassis';
import { standing } from './infantry';
import { alive, solid, type Unit } from './unit';
import { distance2d, towards, type Vec3 } from './vec';

/** A plate in the floor that keeps doors open as long as something heavy rests on it. */
export interface Plate {
  building: Building;
  /** Tag of the doors; those with several plates need all of them. */
  door: string;
  down: boolean;
}

/** It keeps the power that an energy weapon gives it for a while. Doors open while all relays of theirs have power. */
export interface Relay {
  building: Building;
  door: string;
  time: number;
  left: number;
  /** All of them had power at once: they stay on. */
  latched: boolean;
}

/** A lift or a ferry: it goes from one place to the next and takes along whatever stands on it. */
export interface Platform {
  building: Building;
  stops: readonly Vec3[];
  at: number;
  speed: number;
  moving: boolean;
}

export interface Weather {
  /** How strong it is now, 0..1 */
  force: number;
  /** Seconds of calm and of storm that follow one another; the first blow comes after `wait`. */
  calm: number;
  blow: number;
  wait: number;
  /** How far one sees at its worst */
  sight: number;
  /** Seconds since it began */
  clock: number;
}
export const weather = (o: Partial<Weather> = {}): Weather => ({ force: 0, calm: 60, blow: 35, wait: 25, sight: 120, clock: 0, ...o });

/** Seconds in which it rises and falls */
const RISE = 6;

export function stepWeather(b: Battle, dt: number): void {
  const w = b.weather;
  if (!w) return;
  w.clock += dt;
  const t = w.clock - w.wait;
  const at = t < 0 ? Infinity : t % (w.calm + w.blow);
  const goal = at < w.blow ? 1 : 0;
  const before = w.force;
  w.force = Math.max(0, Math.min(1, w.force + (goal ? dt : -dt) / RISE));
  if (before === 0 && w.force > 0) b.report({ type: 'notice', text: 'A STORM IS COMING' });
  b.arena.haze = w.force < 0.02 ? Infinity : w.sight + (1 - w.force) ** 2 * 900;
}

export function stepPlates(b: Battle): void {
  if (!b.plates.length) return;
  const heavy = b.units.filter((u) => solid(u) && u.chassis.kind === 'mech' && !u.mech.airborne);
  for (const p of b.plates) {
    const { building: o } = p;
    const down = heavy.some((u) => Math.abs(u.mech.y - o.y) < 3 && covers(o, u.mech.x, u.mech.z, 0)) || b.arena.buildings.some((x) => x.kind === 'block' && Math.abs(x.y - o.y) < 3 && covers(o, x.x, x.z, 0));
    if (down !== p.down) {
      p.down = down;
      b.report({ type: 'plate', building: o, down });
    }
  }
  for (const door of new Set(b.plates.map((p) => p.door))) b.moveDoors(door, b.plates.every((p) => p.door !== door || p.down));
}

/** How far the legs of a unit stand in water or molten rock, in metres */
export const wading = (b: Battle, u: Unit): { deep: number; pool: Pool } | null => {
  const pool = b.arena.pools.length ? b.arena.pool(u.mech.x, u.mech.z) : null;
  if (!pool || pool.level <= u.mech.y) return null;
  return { deep: pool.level - u.mech.y, pool };
};

/** Seconds under water until the cabin leaks, where one is not meant to dive */
const AIR = 7;

export function stepPools(b: Battle, dt: number): void {
  const { arena } = b;
  for (const p of arena.pools) {
    if (p.level === p.goal) continue;
    const before = p.level;
    p.level = p.level < p.goal ? Math.min(p.goal, p.level + p.rate * dt) : Math.max(p.goal, p.level - p.rate * dt);
    // Ways open and close with the level.
    if (Math.floor(before) !== Math.floor(p.level) || p.level === p.goal) arena.invalidatePaths();
  }
  if (!arena.pools.length) return;
  for (const u of b.units) {
    if (!alive(u) || u.hologram !== null) continue;
    const w = wading(b, u);
    if (!w || u.chassis.kind === 'air' || u.chassis.kind === 'turret') {
      u.drowning = 0;
      continue;
    }
    if (w.pool.kind === 'lava') {
      if (u.mech.airborne) continue;
      u.heat += dt * 17;
      b.scorch(u, dt * (u.player ? 2.4 : 6));
      continue;
    }
    u.heat = Math.max(0, u.heat - dt * 5 * Math.min(1, w.deep / 5));
    const over = !w.pool.dive && w.deep > u.chassis.height * 0.92;
    u.drowning = over ? u.drowning + dt : Math.max(0, u.drowning - dt * 2);
    if (u.drowning > (u.player ? AIR : 2.5)) b.scorch(u, dt * (u.player ? 9 : 30), 'ct');
  }
  for (const s of b.infantry.squads) {
    if (s.aboard || standing(s) === 0) continue;
    for (const p of s.soldiers) {
      if (p.down !== null || p.y > -1e3 && arena.depth(p.x, p.z) < 2.2) continue;
      // Engineers can swim, soldiers with packs cannot; molten rock spares nobody.
      if (s.pace && arena.pool(p.x, p.z)?.kind === 'water') continue;
      p.down = 5;
    }
  }
}

export function stepRelays(b: Battle, dt: number): void {
  for (const r of b.relays) if (!r.latched) r.left = Math.max(0, r.left - dt);
  for (const door of new Set(b.relays.map((r) => r.door))) {
    const group = b.relays.filter((r) => r.door === door);
    if (group[0]!.latched || group.some((r) => r.left <= 0)) continue;
    for (const r of group) r.latched = true;
    b.moveDoors(door, true);
    b.report({ type: 'notice', text: 'POWER RESTORED' });
  }
}

export function charge(b: Battle, o: Building): void {
  const r = b.relays.find((x) => x.building === o);
  if (!r || r.latched) return;
  if (r.left <= 0) b.report({ type: 'plate', building: o, down: true });
  r.left = r.time;
}

/** Send a platform to its next place, or to a certain one. */
export function sendPlatform(b: Battle, p: Platform, to = (p.at + 1) % p.stops.length): void {
  if (p.moving || to === p.at) return;
  p.at = to;
  p.moving = true;
  b.report({ type: 'notice', text: 'PLATFORM MOVING' });
}

export function stepPlatforms(b: Battle, dt: number): void {
  for (const p of b.platforms) {
    if (!p.moving) continue;
    const { building: o } = p;
    const goal = p.stops[p.at]!;
    const { dir, distance } = towards(o, goal);
    const step = Math.min(distance, p.speed * dt);
    const [dx, dy, dz] = [dir.x * step, dir.y * step, dir.z * step];
    const top = o.y + o.h;
    for (const u of b.units) {
      if (u.chassis.kind === 'air' || Math.abs(u.mech.y - top) > 1.2 || !covers(o, u.mech.x, u.mech.z, 0)) continue;
      u.mech.x += dx;
      u.mech.y = top + dy;
      u.mech.z += dz;
    }
    for (const x of b.arena.buildings) {
      if (x.kind !== 'block' || Math.abs(x.y - top) > 1 || !covers(o, x.x, x.z, 0)) continue;
      Object.assign(x, { x: x.x + dx, y: top + dy, z: x.z + dz });
      b.arena.sort(x);
      b.report({ type: 'moved', building: x });
    }
    for (const s of b.infantry.squads) if (!s.aboard && distance2d(s, o) < 14) for (const q of [s, ...s.soldiers]) Object.assign(q, { x: q.x + dx, z: q.z + dz });
    Object.assign(o, { x: o.x + dx, y: o.y + dy, z: o.z + dz });
    b.arena.sort(o);
    b.report({ type: 'moved', building: o });
    if (distance > step + 1e-3) continue;
    p.moving = false;
    b.report({ type: 'thud', at: { x: o.x, y: o.y, z: o.z }, weight: 0.3 });
    b.arena.invalidatePaths();
  }
}

/** Ice on water and a crust on molten rock, made with the cryo projector. They carry a mech for a while. */
export const FLOE = { time: 40, space: 7.5, most: 26 } as const;
export function freeze(b: Battle, from: Vec3, dir: Vec3, range: number): void {
  if (dir.y > -0.02) return;
  for (let t = 4; t < range; t += 3) {
    const [x, y, z] = [from.x + dir.x * t, from.y + dir.y * t, from.z + dir.z * t];
    const p = b.arena.pool(x, z);
    if (!p || y > p.level || p.level - b.arena.terrain.height(x, z) < 1) {
      if (y < b.arena.terrain.height(x, z)) return;
      continue;
    }
    const old = b.floes.find((f) => Math.hypot(f.building.x - x, f.building.z - z) < FLOE.space);
    if (old) {
      old.left = FLOE.time;
      return;
    }
    if (b.floes.length >= FLOE.most) return;
    b.floes.push({ building: b.arena.add('floe', x, z, p.level - 1.2, 'floe'), left: FLOE.time, pool: p });
    b.report({ type: 'hook', at: { x, y: p.level, z }, what: 'ice' });
    return;
  }
}

export function stepFloes(b: Battle, dt: number): void {
  if (!b.floes.length) return;
  for (const f of b.floes) {
    f.left -= dt * (f.pool.kind === 'lava' ? 1.6 : 1);
    f.building.y = f.pool.level - 1.2;
    if (f.left <= 0 || f.building.dead) {
      f.building.dead = true;
      f.left = 0;
    }
  }
  b.floes = b.floes.filter((f) => f.left > 0);
}

/** A point that draws everybody in */
export interface Vortex extends Vec3 { left: number; owner: Unit }
export const VORTEX = { time: 3.4, radius: 42, pull: 17, damage: 5 } as const;
export function stepVortices(b: Battle, dt: number): void {
  for (const v of b.vortices) {
    v.left -= dt;
    for (const u of b.units) {
      if (!alive(u) || u.team === v.owner.team || u.chassis.kind === 'turret') continue;
      const d = distance2d(u.mech, v);
      if (d > VORTEX.radius || d < 2) continue;
      const k = (VORTEX.pull * (1 - d / VORTEX.radius) + 3) * dt * Math.min(1, 45 / u.chassis.tons);
      b.shift(u, ((v.x - u.mech.x) / d) * k, ((v.z - u.mech.z) / d) * k);
      if (d < 12) b.scorch(u, VORTEX.damage * dt, 'ct', v.owner);
    }
  }
  b.vortices = b.vortices.filter((v) => v.left > 0);
}

/** Burning metal that sticks to a machine and eats through it */
export interface Ember { unit: Unit; section: SectionId; left: number; owner: Unit }
export const EMBER = { time: 7, damage: 1.7 } as const;
export function stepEmbers(b: Battle, dt: number): void {
  for (const e of b.embers) {
    e.left -= dt;
    if (!alive(e.unit)) e.left = 0;
    else {
      e.unit.heat = Math.min(e.unit.heatCap * 0.98, e.unit.heat + dt * 0.8);
      b.scorch(e.unit, EMBER.damage * dt * e.owner.power, (e.unit.sections[e.section]?.core ?? 0) > 0 ? e.section : 'ct', e.owner);
    }
  }
  b.embers = b.embers.filter((e) => e.left > 0);
}
