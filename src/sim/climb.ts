import type { Building } from './arena';
import type { Battle } from './battle';
import { turnTorso, type MechControls } from './mech';
import type { Unit } from './unit';

/** Climbing walls with the claws of a sneaking mech: metres per second up and along the wall, and the highest wall */
export const CLIMB = { speed: 6, along: 3.5, highest: 80, quiet: 0.6 } as const;
/** What has no hold for claws */
const SMOOTH = new Set<Building['kind']>(['door', 'gate', 'block', 'plate', 'deck', 'crates', 'crack']);

/** The wall that the player's mech would climb if it went on. */
function wall(b: Battle, u: Unit): Building | null {
  const { mech: m, chassis } = u;
  const reach = chassis.radius + 2.4;
  const o = b.arena.obstacle(m.x - Math.sin(m.heading) * reach, m.z - Math.cos(m.heading) * reach, m.y, 0.5);
  if (!o || SMOOTH.has(o.kind) || o.hangs || o.y + o.h - m.y > CLIMB.highest || b.arena.terrain.indoors(m.x, m.z, m.y)) return null;
  return o;
}

/** One step on a wall. Returns false when the mech walks by itself. */
export function climb(b: Battle, u: Unit, c: MechControls, dt: number): boolean {
  const { mech: m, chassis } = u;
  m.claws = u.player && u.silent && !m.airborne && c.throttle > 0.2;
  if (!u.player) return false;
  if (!m.cling) {
    if (!m.claws || Math.abs(m.speed) > 9) return false;
    const o = wall(b, u);
    if (!o) return false;
    m.cling = o;
    m.speed = 0;
    b.report({ type: 'notice', text: 'CLIMBING' });
  }
  const o = m.cling;
  const [fx, fz] = [-Math.sin(m.heading), -Math.cos(m.heading)];
  if (!u.silent || o.dead || u.shutdown || c.jets) {
    // Off the wall, away from it
    Object.assign(m, { cling: null, airborne: true, vx: -fx * 7, vz: -fz * 7, vy: c.jets ? 5 : 0 });
    return false;
  }
  turnTorso(m, c, chassis, dt);
  m.y += c.throttle * CLIMB.speed * dt;
  m.cycle += (Math.abs(c.throttle) * CLIMB.speed * dt) / 14;
  if (Math.abs(c.turn) > 0.25) {
    const [x, z] = [m.x + Math.cos(m.heading) * c.turn * CLIMB.along * dt, m.z - Math.sin(m.heading) * c.turn * CLIMB.along * dt];
    if (b.arena.obstacle(x + fx * (chassis.radius + 2.4), z + fz * (chassis.radius + 2.4), m.y, 0.5) === o && !b.arena.obstacle(x, z, m.y, chassis.radius * 0.9)) Object.assign(m, { x, z });
  }
  const floor = b.arena.ground(m.x, m.z, m.y);
  if (m.y <= floor) {
    m.y = floor;
    m.cling = null;
    return true;
  }
  const top = o.y + o.h;
  if (m.y < top - 0.3) return true;
  for (const step of [chassis.radius + 2.5, chassis.radius + 5, Math.hypot(o.x - m.x, o.z - m.z)]) {
    const [x, z] = step > 12 ? [o.x, o.z] : [m.x + fx * step, m.z + fz * step];
    if (Math.abs(b.arena.ground(x, z, top + 0.5) - top) > 0.6 || b.arena.obstacle(x, z, top, chassis.radius * 0.5)) continue;
    Object.assign(m, { x, z, y: top, cling: null, speed: 0 });
    return true;
  }
  m.y = top - 0.3;
  return true;
}
