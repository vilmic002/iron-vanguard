import type { Arena } from './arena';
import type { AiState } from './ai';
import { CHASSIS, SECTIONS, VEHICLES, type Chassis, type Hardpoint, type SectionId, type VehicleId } from './chassis';
import { batteries, isDevice, mechStats, type DeviceId, type Loadout, type ModuleId } from './loadout';
import { DUCK, createMech, type MechState, type Mobility } from './mech';
import { clamp, type Vec2, type Vec3 } from './vec';
import { WEAPONS, type WeaponId, type WeaponSpec } from './weapons';

export interface Section {
  armor: number;
  maxArmor: number;
  core: number;
  maxCore: number;
}

export interface Mount {
  slot: Hardpoint;
  /** Where its shots leave: more than one if weapons of the same kind share a hardpoint. All of them fire at once. */
  barrels: Vec3[];
  id: WeaponId;
  spec: WeaponSpec;
  cooldown: number;
  /** Shots of the current salvo still to be fired. */
  pending: number;
  timer: number;
  /** Strength of the current shot, 0..1 */
  level: number;
  /** How hot a cutting beam has become, 0..1 */
  warm: number;
}

export type Team = 0 | 1;
export type Order = 'free' | 'attack' | 'follow' | 'hold';

export interface Unit {
  id: number;
  team: Team;
  player: boolean;
  name: string;
  chassis: Chassis;
  loadout: Loadout | null;
  mobility: Mobility;
  mech: MechState;
  sections: Partial<Record<SectionId, Section>>;
  mounts: Mount[];
  modules: readonly ModuleId[];
  heat: number;
  heatCap: number;
  cooling: number;
  shutdown: boolean;
  /** Shut down by a shock pulse, until it runs again */
  shocked: boolean;
  /** Coolant left, 0..1 (0..2 with the extra tank). */
  coolant: number;
  target: Unit | null;
  /** Missile lock on the target, 0..1. */
  lock: number;
  aim: Vec3;
  /** Multiplier of the damage this unit deals. */
  power: number;
  tag: string;
  /** Seconds since destruction; null while alive. */
  deadFor: number | null;
  /** Seconds after its destruction at which a falling wreck met the ground; null before that */
  crashed: number | null;
  /** Out of the fight, but not a wreck: the pilot is gone or has given up, and the machine stays where it is. */
  disabled: boolean;
  /** Seconds since it lost both legs and fell; null while it stands. */
  fallen: number | null;
  /** A friend has seen its wreck. */
  noted: boolean;
  /** Seconds for which its cloak fails, after a hit or in water, smoke and fire */
  flicker: number;
  /** Where and how long ago its cloak hid it, null while it can be seen */
  vanished: (Vec2 & { age: number }) | null;
  /** Seconds that a fallen one has had nobody to shoot at, and who brought it down */
  idle: number;
  felledBy: Unit | null;
  /** Equipment used by hand: how far each piece is charged and seconds it still works. */
  devices: Partial<Record<DeviceId, { charge: number; active: number }>>;
  /** Damage the shield still takes */
  shield: number;
  /** The reactor runs at low power: slow, badly cooled, hard to notice. */
  silent: boolean;
  /** The headlight is on. */
  lamp: boolean;
  /** Light and heat of the last shots, 0..1. */
  flare: number;
  /** How far it is frozen, 0..1: slow, and its weapons load slowly */
  chill: number;
  /** Seconds under water that is too deep for it */
  drowning: number;
  /** Time until the interceptor can shoot again. */
  intercept: number;
  ai: AiState | null;
  /** A picture made of light: seconds left, or null for a real unit */
  hologram: number | null;
  /** Seconds for which a blow leaves it helpless, and seconds left of a leap towards a blow */
  stagger: number;
  lunge: number;
  /** Carries a squad that has not got out yet */
  cargo: boolean;
}

const ARMOR_PER_TON = 30;
const SHARE: Record<SectionId, number> = { head: 0.05, ct: 0.23, lt: 0.15, rt: 0.15, la: 0.1, ra: 0.1, ll: 0.11, rl: 0.11 };
const CORE: Record<SectionId, number> = { head: 0.16, ct: 0.62, lt: 0.42, rt: 0.42, la: 0.28, ra: 0.28, ll: 0.42, rl: 0.42 };

const section = (armor: number, core: number): Section => ({ armor, maxArmor: armor, core, maxCore: core });

const mount = (slot: Hardpoint, id: WeaponId, barrels: Vec3[] = [slot.at]): Mount =>
  ({ slot, barrels, id, spec: WEAPONS[id], cooldown: 0, pending: 0, timer: 0, level: 1, warm: 0 });

function base(id: number, team: Team, chassis: Chassis, mech: MechState) {
  return {
    id, team, player: false, chassis, mech, heat: 0, shutdown: false, shocked: false, target: null, lock: 0, power: 1, tag: '',
    deadFor: null, crashed: null, noted: false, flicker: 0, vanished: null, disabled: false, fallen: null, idle: 0, felledBy: null, intercept: 0, devices: {}, shield: 0, silent: false, lamp: false, flare: 0, chill: 0, drowning: 0, ai: null, hologram: null, stagger: 0, lunge: 0, cargo: false, aim: { x: mech.x, y: mech.y + 6, z: mech.z - 100 },
  };
}

export function createMechUnit(
  id: number, team: Team, loadout: Loadout, arena: Arena, at: Vec2, heading: number, coolingFactor: number,
): Unit {
  const chassis = CHASSIS[loadout.chassis];
  const stats = mechStats(loadout);
  const sections: Partial<Record<SectionId, Section>> = {};
  for (const s of SECTIONS) sections[s] = section(loadout.armor * ARMOR_PER_TON * SHARE[s], chassis.tons * CORE[s]);
  const mounts: Mount[] = [];
  for (const slot of chassis.hardpoints) {
    for (const { place, id: w, barrels } of batteries(slot, loadout.weapons)) mounts.push(mount({ ...slot, id: place }, w, barrels));
  }
  return {
    ...base(id, team, chassis, createMech(arena, at.x, at.z, heading)),
    name: chassis.name, loadout, mounts, sections, modules: loadout.modules, devices: Object.fromEntries(loadout.tools.filter(isDevice).map((d) => [d, { charge: 1, active: 0 }])),
    mobility: { chassis, maxSpeed: stats.speed, jetTime: stats.jetTime, jetThrust: stats.jetThrust * (arena.gravity / 14) ** 0.5 },
    heatCap: stats.heatCap, cooling: stats.cooling * coolingFactor,
    coolant: loadout.modules.includes('coolant') ? 2 : 1,
  };
}

export const VEHICLE_WEAPONS: Record<VehicleId, WeaponId[]> = {
  tank: ['cannonL', 'rockets6'], truck: ['guided10'], scout: ['gun'], turret: ['laserL', 'rockets6'], flak: ['cannonL', 'cannonL', 'guided10'], heli: ['gun', 'rockets6'], apc: ['gun'],
  drone: [], sub: ['torpedo'], warden: ['gunH'], mender: ['gun'], pillbox: ['cannonL', 'gunH'],
};
/** Head with the guns on top of a tower; `ct` is its base. Without the head it stands there harmless, without the base all of it falls. */
const TOWER_HEAD: Partial<Record<VehicleId, [armor: number, core: number]>> = { turret: [22, 10], flak: [23, 11] };
const VEHICLE_ARMOR: Record<VehicleId, [armor: number, core: number]> = { tank: [15, 8], truck: [10, 7], scout: [4, 4], apc: [9, 7], turret: [34, 14], flak: [28, 12], heli: [7, 6], drone: [0.5, 1.5], sub: [14, 9], warden: [24, 10], mender: [12, 8], pillbox: [70, 30] };

export function createVehicle(id: number, team: Team, kind: VehicleId, arena: Arena, at: Vec2, heading: number): Unit {
  const chassis = VEHICLES[kind];
  return {
    ...base(id, team, chassis, createMech(arena, at.x, at.z, heading)),
    name: chassis.name, loadout: null, modules: kind === 'flak' ? ['interceptor'] : [],
    sections: { ct: section(...VEHICLE_ARMOR[kind]), ...(TOWER_HEAD[kind] && { head: section(...TOWER_HEAD[kind]) }) },
    mounts: chassis.hardpoints.map((slot, i) => mount(slot, VEHICLE_WEAPONS[kind][i]!)),
    mobility: { chassis, maxSpeed: chassis.speed, jetTime: 0, jetThrust: 0 },
    heatCap: 60, cooling: 6, coolant: 0,
  };
}

export const alive = (u: Unit) => u.deadFor === null;
/** Whether shots and machines run into it. */
export const solid = (u: Unit) => alive(u) || u.disabled;
export const working = (u: Unit, id: DeviceId) => (u.devices[id]?.active ?? 0) > 0;
/** Hidden from everyone who is not close. */
export const cloaked = (u: Unit) => working(u, 'cloak') && u.flicker <= 0;
/** From how near a cloaked unit is noticed: whoever stands still can be much nearer than whoever runs. */
export const cloakReach = (u: Unit) => 14 + 31 * Math.min(1, Math.abs(u.mech.speed) / 22) * (u.silent ? 0.6 : 1);
export const sectionAlive = (u: Unit, s: SectionId) => (u.sections[s]?.core ?? 0) > 0;
export const mountAlive = (u: Unit, m: Mount) => sectionAlive(u, m.slot.section);
/** Height of the hips above the ground when the legs are gone, as a share of the usual one, and seconds of the fall */
const FALLEN = { hip: 0.3, time: 0.75 } as const;
/** How far it has fallen after losing both legs, 0..1 */
export const fall = (u: Unit) => (u.fallen === null ? 0 : Math.min(1, u.fallen / FALLEN.time) ** 2);
/** How much lower a sneaking or a fallen unit is, in metres */
export const lowered = (u: Unit) => u.chassis.hip * Math.max(u.mech.crouch * DUCK, fall(u) * (1 - FALLEN.hip));
/** Point to aim at: the middle of the torso. */
export const centre = (u: Unit): Vec3 => ({ x: u.mech.x, y: u.mech.y + u.chassis.height * 0.66 - lowered(u), z: u.mech.z });

/** Remaining armor and structure as a fraction. */
export function condition(u: Unit): number {
  let now = 0;
  let full = 0;
  for (const s of Object.values(u.sections)) {
    now += s.armor + s.core;
    full += s.maxArmor + s.maxCore;
  }
  return now / full;
}

/** World position of a point given in torso space. */
export function torsoPoint(u: Unit, local: Vec3): Vec3 {
  const m = u.mech;
  const cp = Math.cos(m.torsoPitch);
  const sp = Math.sin(m.torsoPitch);
  const yaw = m.heading + m.torsoYaw;
  const y = local.y * cp - local.z * sp;
  const z = local.y * sp + local.z * cp;
  return {
    x: m.x + local.x * Math.cos(yaw) + z * Math.sin(yaw),
    y: m.y + u.chassis.hip - lowered(u) + y,
    z: m.z - local.x * Math.sin(yaw) + z * Math.cos(yaw),
  };
}

const BARREL: Record<WeaponSpec['type'], number> = { energy: 2.2, ballistic: 2.5, missile: 0.9 };
/** Length of a weapon model in front of its hardpoint. Shared with the renderer. */
export const barrelLength = (w: WeaponSpec) => BARREL[w.type] * (0.65 + w.size * 0.22) * (w.barrel ?? 1);
export const muzzle = (u: Unit, m: Mount, at: Vec3 = m.barrels[0]!) => torsoPoint(u, { ...at, z: at.z - barrelLength(m.spec) });

/** Section hit by a shot that struck the unit at the given point. */
/** `exact` is for aimed shots, which hit the head whenever they go there. */
export function hitSection(u: Unit, at: Vec3, random: () => number, exact = false): SectionId {
  const m = u.mech;
  // The head of a tower begins where it turns.
  if (u.chassis.kind !== 'mech') return sectionAlive(u, 'head') && at.y - m.y > u.chassis.hip ? 'head' : 'ct';
  const share = clamp((at.y - m.y) / (u.chassis.height - lowered(u)), 0, 1);
  // Of a fallen one only the body is left to hit.
  const h = u.fallen === null ? share : 0.45 + share * 0.55;
  const legs = h < 0.45;
  const yaw = m.heading + (legs ? 0 : m.torsoYaw);
  const side = ((at.x - m.x) * Math.cos(yaw) - (at.z - m.z) * Math.sin(yaw)) / u.chassis.radius;
  let s: SectionId;
  if (legs) s = side < 0 ? 'll' : 'rl';
  else if (h > 0.84 && Math.abs(side) < 0.3 && (exact || random() < 0.35)) s = 'head';
  else if (Math.abs(side) > 0.72) s = side < 0 ? 'la' : 'ra';
  else if (Math.abs(side) > 0.32) s = side < 0 ? 'lt' : 'rt';
  else s = 'ct';
  // Shots at a missing part go on to what is behind it.
  if ((s === 'la' || s === 'ra') && !sectionAlive(u, s)) s = s === 'la' ? 'lt' : 'rt';
  if (s === 'll' && !sectionAlive(u, 'll')) s = 'rl';
  if (s === 'rl' && !sectionAlive(u, 'rl')) s = 'll';
  if ((s === 'lt' || s === 'rt' || s === 'head') && !sectionAlive(u, s)) s = 'ct';
  return s;
}

/** Distance along a ray to the hit cylinder of a unit, or null. `d` must be a unit vector. */
export function rayUnit(o: Vec3, d: Vec3, max: number, u: Unit, pad = 0): number | null {
  const m = u.mech;
  const r = u.chassis.radius + pad;
  const ox = o.x - m.x;
  const oz = o.z - m.z;
  const a = d.x * d.x + d.z * d.z;
  const c = ox * ox + oz * oz - r * r;
  let near = 0;
  let far = max;
  if (a < 1e-9) {
    if (c > 0) return null;
  } else {
    const b = ox * d.x + oz * d.z;
    const disc = b * b - a * c;
    if (disc < 0) return null;
    const root = Math.sqrt(disc);
    near = Math.max(near, (-b - root) / a);
    far = Math.min(far, (-b + root) / a);
  }
  const bottom = m.y - pad;
  const top = m.y + u.chassis.height - lowered(u) + pad;
  if (Math.abs(d.y) < 1e-9) return o.y >= bottom && o.y <= top && near <= far ? near : null;
  const t1 = (bottom - o.y) / d.y;
  const t2 = (top - o.y) / d.y;
  near = Math.max(near, Math.min(t1, t2));
  far = Math.min(far, Math.max(t1, t2));
  return near <= far ? near : null;
}
