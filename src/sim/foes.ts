import type { Battle } from './battle';
import { alive, centre, sectionAlive, type Unit } from './unit';
import { distance2d, towards } from './vec';
import { WEAPONS, type WeaponSpec } from './weapons';

/** Radius of the dome of a shield carrier, and how much gets through it from outside */
export const DOME = { radius: 34, through: 0.2 } as const;
/** A bunker opens its shutters to shoot; closed ones let little through. */
export const SHUTTER = { open: 4.5, shut: 4, through: 0.15 } as const;
const MEND = { reach: 45, rate: 2.4 } as const;
const DRONE = { dive: 60, speed: 33, blast: 9, damage: 9 } as const;

export const shuttersOpen = (b: Battle, u: Unit) => (b.time + u.id * 1.7) % (SHUTTER.open + SHUTTER.shut) < SHUTTER.open;

/** Share of the damage that reaches a unit behind shutters or below a dome. */
export function shelter(b: Battle, u: Unit, by: Unit, spec: WeaponSpec | null): number {
  if (spec?.siege) return u.chassis.id === 'pillbox' ? spec.siege * 0.5 : 1;
  if (u.chassis.id === 'pillbox' && !shuttersOpen(b, u)) return SHUTTER.through;
  if (spec?.keen || u.team !== 1 || u.chassis.id === 'warden') return 1;
  const dome = b.units.find((w) => w.chassis.id === 'warden' && w.team === u.team && alive(w) && !w.shutdown && w.stagger <= 0 && distance2d(w.mech, u.mech) < DOME.radius);
  return dome && distance2d(dome.mech, by.mech) > DOME.radius ? DOME.through : 1;
}

/** What only some kinds of enemies do, once per step. */
export function stepFoes(b: Battle, dt: number): void {
  for (const u of b.units) {
    if (!alive(u) || u.team !== 1) continue;
    const { id } = u.chassis;
    if (id === 'mender' && !u.shutdown) {
      const hurt = b.units.find((o) => o !== u && o.team === 1 && alive(o) && o.chassis.kind === 'mech' && distance2d(o.mech, u.mech) < MEND.reach && Object.values(o.sections).some((s) => s.core > 0 && s.armor < s.maxArmor * 0.7));
      if (hurt) b.repair(hurt, MEND.rate * dt);
    }
    // A hunter hides until it is near enough to strike.
    if (u.devices.cloak && u.target && !u.shutdown) {
      const d = distance2d(u.mech, u.target.mech);
      const on = u.devices.cloak.active > 0;
      if (on ? d < 75 : d > 130 && u.devices.cloak.charge > 0.6) b.activate('cloak', u);
      // Out of the cloak first, and only then the shot
      if (on && d < 75 && u.ai) u.ai.hold = Math.max(u.ai.hold, UNVEIL);
    }
  }
}

/** Seconds between the end of a cloak and the first shot */
export const UNVEIL = 1.2;

/** Drones fly straight at their target and blow up there. Returns false while they only look for one. */
export function dive(b: Battle, u: Unit, dt: number): boolean {
  if (u.chassis.id !== 'drone' || !u.target || !alive(u.target) || distance2d(u.mech, u.target.mech) > DRONE.dive) return false;
  const c = centre(u.target);
  const m = u.mech;
  const { dir, distance } = towards(m, c);
  const wave = Math.sin(b.time * 5 + u.id) * 0.35;
  m.x += (dir.x + dir.z * wave) * DRONE.speed * dt;
  m.y = Math.max(b.arena.ground(m.x, m.z, m.y) + 1.5, m.y + dir.y * DRONE.speed * dt);
  m.z += (dir.z - dir.x * wave) * DRONE.speed * dt;
  m.heading = Math.atan2(-dir.x, -dir.z);
  if (distance > u.target.chassis.radius + 3) return true;
  b.explode('mortar', { ...WEAPONS.mortar, damage: DRONE.damage, blast: DRONE.blast }, { x: m.x, y: m.y, z: m.z }, u);
  b.hurt(u, 'ct', 999, u);
  return true;
}

/** Whether a machine still has the part that makes it dangerous */
export const armed = (u: Unit) => alive(u) && (u.chassis.kind !== 'turret' || sectionAlive(u, 'head'));
