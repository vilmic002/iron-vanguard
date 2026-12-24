import { MINES } from './abilities';
import { witness } from './alert';
import type { Building } from './arena';
import type { Battle } from './battle';
import { alive, createVehicle, hitSection, sectionAlive, type Team, type Unit } from './unit';
import { bearing, clamp, createRandom, distance2d, towards, wrapAngle, type Vec2, type Vec3 } from './vec';
import type { WeaponSpec } from './weapons';

export interface Mine extends Vec3 {
  age: number;
  /** Who has laid it: machines and people of that side know where it lies and step over it. */
  team: Team;
  /** Seconds until it goes off after something struck it */
  fuse?: number;
  /** Who set it off with a shot */
  by?: Unit;
}

/** Part of a mission: mines across a road or in a narrow place. There is always a way round. */
export interface Field extends Vec2 {
  /** Direction of the road, and how far the mines reach along it and across it */
  yaw: number;
  long: number;
  wide: number;
}

/**
 * Mines and what comes with them. A shot this near to one sets it off; explosions do it as far as they reach.
 * Mines do not set each other off, otherwise one shot would clear a whole field.
 */
export const FIELD = {
  struck: 1.5, spacing: 9.5, step: 1.6, heard: 350,
  /** They lie under loose earth among dry scrub: how far the bare eye sees the earth, and how far night vision and the thermal view see the mines, also with the zoom */
  bare: 26, night: 100, thermal: 140, scoped: 260,
  /** While a scan runs, they are marked in the view this far. They never come onto the map or the radar. */
  scan: 220,
  /** A second blast at about the same place within so many seconds makes guards less curious. */
  same: 45, bored: 180,
  /** Seconds that guards take to get there and look around */
  patience: 50,
} as const;
/** Damage of a buried mine right under the feet. Heavy machines set it off with all of their weight: for each of them one takes most of the armor of a leg, and the second one the leg. */
const bite = (u: Unit) => 6 + u.chassis.tons * 0.75;
/** Fuel that blows up hurts whoever stands beside it. */
export const FUEL = { radius: 16, damage: 26 } as const;

/** Horizontal distance from a place to the walls of a building, 0 inside */
export function wallGap(b: Building, p: Vec2): number {
  const [dx, dz] = [p.x - b.x, p.z - b.z];
  return Math.hypot(Math.max(0, Math.abs(dx * b.cos - dz * b.sin) - b.w / 2), Math.max(0, Math.abs(dx * b.sin + dz * b.cos) - b.d / 2));
}

export class Minefields {
  /** Blasts that guards have heard */
  private heard: (Vec2 & { at: number })[] = [];
  private warned = false;
  /** Dry plants over the fields, and how often they have changed */
  readonly scrub: (Vec3 & { size: number; turn: number })[] = [];
  changes = 0;
  /** Stands for whoever has laid the mines of the enemy */
  private sapper: Unit | null = null;

  /** Lay a field of the enemy. Mines that would lie in a wall or in water are left out. */
  lay(b: Battle, f: Field): void {
    const [sin, cos] = [Math.sin(f.yaw), Math.cos(f.yaw)];
    const { spacing } = FIELD;
    const [n, m] = [Math.max(1, Math.round(f.long / spacing)), Math.max(1, Math.round(f.wide / spacing))];
    for (let i = 0; i <= n; i++) {
      for (let j = 0; j <= m; j++) {
        // Every second row is shifted, and nothing lies exactly in line.
        const along = (i - n / 2) * spacing + (b.random() - 0.5) * 2.4;
        const side = (j - m / 2 + (i % 2) * 0.5) * spacing + (b.random() - 0.5) * 2.4;
        const [x, z] = [f.x - sin * along + cos * side, f.z - cos * along - sin * side];
        const y = b.arena.terrain.height(x, z);
        if (!b.arena.inside(x, z) || b.arena.obstacle(x, z, y, 1.5) || b.arena.pool(x, z)) continue;
        b.mines.push({ x, y, z, age: 99, team: 1 });
      }
    }
    // Laid anew in the same place, it is the same scrub.
    if (this.scrub.some((p) => distance2d(p, f) < 14)) return;
    this.grow(b, f);
    // The same grows where no mines are, or the scrub itself would give them away.
    const turn = f.x * 0.7 + f.z;
    for (const k of [0, 1]) this.grow(b, { ...f, x: f.x + Math.sin(turn + k * 2.5) * 105, z: f.z + Math.cos(turn + k * 2.5) * 105, long: f.long * 0.5, wide: f.wide * 0.6 });
  }

  /** Scrub grows over the field and thins out around it, so that it does not show where each mine lies. */
  private grow(b: Battle, f: Field): void {
    const { arena } = b;
    const random = createRandom(Math.round(f.x * 7 + f.z * 13));
    const [sin, cos] = [Math.sin(f.yaw), Math.cos(f.yaw)];
    const [l, w] = [f.long / 2 + 20, f.wide / 2 + 20];
    for (let i = 0; i < (l * w * 4) / 13; i++) {
      const [along, side] = [(random() * 2 - 1) * l, (random() * 2 - 1) * w];
      const edge = Math.hypot(along / l, side / w);
      if (random() < edge ** 3) continue;
      const [x, z] = [f.x - sin * along + cos * side, f.z - cos * along - sin * side];
      const y = arena.terrain.height(x, z);
      if (!arena.inside(x, z) || arena.terrain.track(x, z) > 0.3 || arena.obstacle(x, z, y, 1.5) || arena.pool(x, z)) continue;
      this.scrub.push({ x, y, z, size: 0.8 + random() ** 2 * 1.3, turn: random() * 6.28 });
    }
    this.changes++;
  }

  /** A shot passes or lands: mines that it strikes go off in a moment. */
  struck(b: Battle, at: Vec3, radius: number, by: Unit): void {
    for (const m of b.mines) if (m.fuse === undefined && m.age > 1.2 && Math.abs(m.y - at.y) < radius + 1.5 && distance2d(m, at) < radius) Object.assign(m, { fuse: 0.03 + b.random() * 0.25, by });
  }

  /** A beam that passes right over a mine meets it as well, though it only ends behind it. */
  swept(b: Battle, from: Vec3, to: Vec3, by: Unit): void {
    if (!b.mines.length) return;
    const { dir, distance } = towards(from, to);
    for (const m of b.mines) {
      if (m.fuse !== undefined || m.age <= 1.2) continue;
      const t = clamp((m.x - from.x) * dir.x + (m.y + 0.3 - from.y) * dir.y + (m.z - from.z) * dir.z, 0, distance);
      if (Math.hypot(from.x + dir.x * t - m.x, from.y + dir.y * t - m.y - 0.3, from.z + dir.z * t - m.z) < FIELD.struck) Object.assign(m, { fuse: 0.03, by });
    }
  }

  step(b: Battle, dt: number): void {
    if (!b.mines.length) return;
    const { player } = b;
    for (const m of b.mines) {
      m.age += dt;
      if (m.fuse !== undefined) {
        if ((m.fuse -= dt) <= 0) this.blow(b, m);
        continue;
      }
      if (m.age < 1.2) continue;
      // Friends of the player follow in his tracks. Only he has to watch his step.
      const steps = (u: Unit) => u.team !== m.team && (m.team === 0 || u.player) && alive(u) && u.hologram === null && u.chassis.kind !== 'air' && !u.mech.airborne
        && Math.abs(u.mech.y - m.y) < 4 && distance2d(u.mech, m) < (m.team === 0 ? MINES.trigger : FIELD.step) + u.chassis.radius;
      const victim = b.units.find(steps);
      if (!victim) continue;
      // It stops whoever runs over it.
      if (m.team === 1) victim.mech.speed *= 0.2;
      this.blow(b, m);
    }
    b.mines = b.mines.filter((m) => m.age < (m.team === 0 ? MINES.time : Infinity));
    if (this.warned || !b.mines.some((m) => m.team === 1 && distance2d(m, player.mech) < 85)) return;
    this.warned = true;
    if (b.arena.terrain.biome === 'verdigris') b.radio('Mines ahead, buried where the salt blooms. Thermal and night vision show them, and so does a scan. Go round them, or set them off with a shot.');
    else b.radio('Mines ahead, buried under the scrub. Thermal and night vision show them, and so does a scan. Go round them, or set them off with a shot. Every guard around will hear that and come to look.');
  }

  private blow(b: Battle, m: Mine): void {
    m.age = Infinity;
    const by = m.team === 0 || m.by?.player ? b.player : (this.sapper ??= Object.assign(createVehicle(b.newId(), 1, 'scout', b.arena, m, 0), { name: 'Mine' }));
    b.report({ type: 'mine', at: { x: m.x, y: m.y, z: m.z } });
    burst(b, { x: m.x, y: m.y + 0.5, z: m.z }, MINES.blast, m.team === 1 ? bite : MINES.damage, by, 'mines');
    const left = this.scrub.filter((p) => distance2d(p, m) > 4.5);
    if (left.length < this.scrub.length) {
      this.scrub.splice(0, this.scrub.length, ...left);
      this.changes++;
    }
    // Guards go to the mine. Nobody learns from it where the player is.
    const again = this.heard.some((h) => b.time - h.at < FIELD.bored && distance2d(h, m) < FIELD.same);
    this.heard.push({ x: m.x, z: m.z, at: b.time });
    b.disturb(m, FIELD.heard, again ? 0.15 : 0.5, again ? 16 : FIELD.patience);
    if (!again) witness(b, m, null);
  }
}

/** An explosion on the ground that spares nobody, neither friend nor foe. It tears mostly at the legs. */
export function burst(b: Battle, at: Vec3, radius: number, damage: number | ((u: Unit) => number), by: Unit, source: 'mines' | null): void {
  const spec = { shot: 'mortar', blast: radius } as WeaponSpec;
  b.infantry.hit(b, at, spec, by, true);
  b.arena.woods?.blast(at, radius, typeof damage === 'number' ? damage : MINES.damage, by, null);
  for (const u of b.units) {
    if (!alive(u) || u.hologram !== null) continue;
    const gap = Math.max(0, towards(at, { x: u.mech.x, y: clamp(at.y, u.mech.y, u.mech.y + u.chassis.height), z: u.mech.z }).distance - u.chassis.radius);
    if (gap >= radius) continue;
    const share = (typeof damage === 'number' ? damage : damage(u)) * (1 - gap / radius);
    if (source && by.player && u.team === 1) {
      b.record.damage[source] = (b.record.damage[source] ?? 0) + share;
      b.record.hits[source] = (b.record.hits[source] ?? 0) + 1;
    }
    b.startled(u, at);
    if (u.chassis.kind !== 'mech' || u.fallen !== null) {
      b.hurt(u, hitSection(u, at, b.random), share, by);
      continue;
    }
    const left = Math.sin(wrapAngle(bearing(u.mech, at) - u.mech.heading)) > 0;
    const leg = left ? 'll' : 'rl';
    b.hurt(u, sectionAlive(u, leg) ? leg : left ? 'rl' : 'll', share * 0.8, by);
    if (alive(u)) b.hurt(u, hitSection(u, { ...at, y: u.mech.y + u.chassis.height * 0.6 }, b.random), share * 0.2, by);
  }
}

/** How strongly bombs and shells from above tear at buildings. Thick walls are for breaching rounds. */
const RAZE = { strike: 5, shells: 3, thick: 0.3 } as const;
const THICK = new Set(['rampart', 'bastion', 'deck', 'pier', 'floe', 'crack']);

/** Damage that one bomb or shell does to a building, 0 out of its reach */
export function razes(o: Building, at: Vec2, kind: 'strike' | 'shells', damage: number, radius: number): number {
  const gap = wallGap(o, at);
  if (o.dead || (gap > 0 && (o.team === 0 || THICK.has(o.kind))) || gap >= radius * 0.8) return 0;
  return damage * RAZE[kind] * (THICK.has(o.kind) ? RAZE.thick : 1) * (1 - gap / (radius * 0.8));
}
