import type { Battle } from './battle';
import { alive, centre, condition, sectionAlive, type Unit } from './unit';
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
    if (u.devices.cloak && u.ai && !u.shutdown) hunt(b, u, dt);
  }
}

/** Seconds between the end of a cloak and the first shot */
export const UNVEIL = 0.9;
/** How a hunter fights: from how near it strikes, for how many seconds, how long it slips away, and with how much of its battery it comes again */
const HUNT = { strike: 42, time: 8, slip: 5, charge: 0.55, hurt: 0.22 } as const;

/**
 * A hunter in a cloak comes close unseen, drops the cloak, strikes for a few seconds, and slips away in the cloak. While
 * the battery fills up it keeps shooting from a distance.
 */
function hunt(b: Battle, u: Unit, dt: number): void {
  const ai = u.ai!;
  const cloak = u.devices.cloak!;
  const on = cloak.active > 0;
  if (!u.target) {
    ai.hunt = null;
    return;
  }
  const d = distance2d(u.mech, u.target.mech);
  const health = condition(u);
  const h = (ai.hunt ??= { phase: d > HUNT.strike && cloak.charge > HUNT.charge ? 'stalk' : 'strike', left: HUNT.time, health });
  const go = (phase: typeof h.phase, left: number) => Object.assign(h, { phase, left, health });
  h.left -= dt;
  if (h.phase === 'stalk') {
    if (!on && cloak.charge > HUNT.charge) b.activate('cloak', u);
    // It does not give itself away by a shot from afar.
    ai.hold = Math.max(ai.hold, 0.2);
    if (d < HUNT.strike || cloak.active <= 0) {
      if (cloak.active > 0) b.activate('cloak', u);
      ai.hold = UNVEIL;
      go('strike', HUNT.time);
    }
  } else if (h.phase === 'strike') {
    // Its time counts only near the enemy, and heavy hits drive it off sooner.
    if (d > HUNT.strike) h.left += dt * 0.6;
    if (h.left > 0 && h.health - health < HUNT.hurt) return;
    if (!on && cloak.charge > 0.2) b.activate('cloak', u);
    go('slip', HUNT.slip);
  } else if (h.phase === 'slip') {
    ai.retreat = Math.max(ai.retreat, 0.2);
    if (on) ai.hold = Math.max(ai.hold, 0.2);
    if (h.left > 0) return;
    if (on) b.activate('cloak', u);
    go('lurk', 0);
  } else if (cloak.charge > HUNT.charge + 0.1) go('stalk', 0);
}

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
