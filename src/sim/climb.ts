import type { Building } from './arena';
import type { Battle } from './battle';
import { STILL, turnTorso, type MechControls } from './mech';
import { sectionAlive, type Unit } from './unit';
import { clamp, distance2d, wrapAngle } from './vec';

/** Climbing with the claws: how high at most, how long one has to push against a wall, and how much slower and quieter it goes while sneaking */
export const CLIMB = { highest: 80, push: 0.35, sneak: 0.6, quiet: 0.6, hot: 0.92 } as const;
/** How well a mech climbs by its weight: metres per second up and along the wall, metres of one pull, seconds over the edge, heat per second, and how far a pull is heard */
export interface Grip {
  up: number;
  along: number;
  pull: number;
  over: number;
  heat: number;
  noise: number;
}
const LIGHT: Grip = { up: 7, along: 5, pull: 3, over: 0.9, heat: 0, noise: 45 };
const MEDIUM: Grip = { up: 2.5, along: 0, pull: 2.6, over: 1.7, heat: 9, noise: 110 };
/** Null for those who are too heavy or have lost an arm. */
export const gripOf = (u: Unit): Grip | null =>
  u.chassis.kind !== 'mech' || u.chassis.tons > 50 || u.fallen !== null || !sectionAlive(u, 'la') || !sectionAlive(u, 'ra') ? null : u.chassis.tons > 30 ? MEDIUM : LIGHT;

/** What has no hold for claws */
const SMOOTH = new Set<Building['kind']>(['door', 'gate', 'block', 'plate', 'deck', 'crates', 'crack']);
const smooth = (t: number) => t * t * (3 - 2 * t);

/** The side of a building that is nearest to a place: the heading that looks straight at it, and the distance to it. */
export function sideOf(o: Building, x: number, z: number): { face: number; far: number } {
  const [dx, dz] = [x - o.x, z - o.z];
  const [u, v] = [dx * o.cos - dz * o.sin, dx * o.sin + dz * o.cos];
  const [a, c] = [Math.abs(u) - o.w / 2, Math.abs(v) - o.d / 2];
  const [nx, nz] = a > c ? [Math.sign(u) * o.cos, -Math.sign(u) * o.sin] : [Math.sign(v) * o.sin, Math.sign(v) * o.cos];
  return { face: Math.atan2(nx, nz), far: Math.max(a, c) };
}

/** Whether claws find a hold on a building, seen from a height. */
export const rough = (b: Battle, u: Unit, o: Building) =>
  !SMOOTH.has(o.kind) && !o.hangs && !o.dead && !o.open && o.y + o.h - u.mech.y <= CLIMB.highest && !b.arena.terrain.indoors(u.mech.x, u.mech.z, u.mech.y);

/** The wall in front of the player's mech that it would climb if it went on. */
export function wallAhead(b: Battle, u: Unit): Building | null {
  const { mech: m, chassis } = u;
  if (!b.climbing || !gripOf(u)) return null;
  const reach = chassis.radius + 2.4;
  const o = b.arena.obstacle(m.x - Math.sin(m.heading) * reach, m.z - Math.cos(m.heading) * reach, m.y, 0.5);
  return o && rough(b, u, o) && Math.cos(m.heading - sideOf(o, m.x, m.z).face) > 0.75 ? o : null;
}

/** Take hold of a wall. */
export function cling(b: Battle, u: Unit, o: Building): void {
  Object.assign(u.mech, { cling: o, grab: 1, speed: 0, airborne: false, thrusting: false, leap: false, claws: false, vx: 0, vy: 0, vz: 0, cycle: 0 });
  b.report({ type: 'notice', text: 'CLIMBING' });
}

/** Whoever is too heavy to climb and pushes against a wall is told so, now and then. */
function shove(b: Battle, u: Unit, c: MechControls, dt: number): void {
  const { mech: m, chassis } = u;
  b.shoved = Math.max(b.shoved - dt * 0.02, 0);
  if (!b.climbing || chassis.tons <= 50 || u.fallen !== null || u.shutdown || m.airborne || c.throttle < 0.5 || Math.abs(m.speed) > 2.5 || b.shoved > 1) return;
  const reach = chassis.radius + 2.4;
  const o = b.arena.obstacle(m.x - Math.sin(m.heading) * reach, m.z - Math.cos(m.heading) * reach, m.y, 0.5);
  if (!o || !rough(b, u, o) || o.h < 8 || Math.cos(m.heading - sideOf(o, m.x, m.z).face) < 0.75) return;
  b.shoved += dt;
  if (b.shoved < 1) return;
  // It counts down slowly from here, so that nobody hears it at every corner.
  b.shoved = 1.4;
  b.report({ type: 'notice', text: chassis.tons <= 70 ? 'TOO HEAVY TO CLIMB: STEP BACK AND USE THE CABLE' : 'TOO HEAVY TO CLIMB' });
}

/** One step on a wall. Returns false when the mech walks by itself. */
export function climb(b: Battle, u: Unit, c: MechControls, dt: number): boolean {
  if (!u.player) return false;
  const { mech: m, chassis } = u;
  const grip = gripOf(u);
  if (!m.cling) {
    if (!grip) shove(b, u, c, dt);
    m.grab = !u.shutdown && c.throttle > (m.airborne ? 0.2 : 0.4) && wallAhead(b, u) ? m.grab + dt : 0;
    // From a jump the light ones catch the wall at once.
    if (!m.grab || (m.airborne ? grip !== LIGHT || c.jets || m.rest > 0 || m.vy > 3 || m.vy < -20 : m.grab < CLIMB.push)) return false;
    cling(b, u, wallAhead(b, u)!);
  }
  const o = m.cling!;
  const { face, far } = sideOf(o, m.x, m.z);
  const [fx, fz] = [-Math.sin(face), -Math.cos(face)];
  if (!grip || o.dead || o.open || u.shutdown || c.jets) {
    // Off the wall, away from it
    Object.assign(m, { cling: null, vault: null, grab: 0, rest: 0.8, airborne: true, vx: -fx * (c.jets ? 9 : 4), vz: -fz * (c.jets ? 9 : 4), vy: c.jets ? 7 : 0 });
    return false;
  }
  turnTorso(m, c, chassis, dt);
  // The legs turn to the wall, the view stays where it is.
  const turn = clamp(wrapAngle(face - m.heading), -3 * dt, 3 * dt);
  m.heading += turn;
  m.torsoYaw = clamp(m.torsoYaw - turn, -chassis.yawLimit, chassis.yawLimit);
  if (m.vault) {
    const v = m.vault;
    v.age += dt;
    const t = Math.min(1, v.age / v.time);
    const [up, on] = [smooth(Math.min(1, t / 0.6)), smooth(clamp((t - 0.35) / 0.65, 0, 1))];
    Object.assign(m, { x: v.from.x + (v.to.x - v.from.x) * on, y: v.from.y + (v.to.y + Math.sin(t * Math.PI) * 0.3 - v.from.y) * up, z: v.from.z + (v.to.z - v.from.z) * on });
    if (t < 1) return true;
    Object.assign(m, { ...v.to, vault: null, cling: null, grab: 0, speed: 0, cycle: 0 });
    b.report({ type: 'claw', unit: u, last: true });
    return true;
  }
  const near = Math.min(4 * dt, far - chassis.radius - 0.15);
  if (near > 0) Object.assign(m, { x: m.x + fx * near, z: m.z + fz * near });
  // An engine that is too hot carries nobody further up.
  const hot = grip.heat > 0 && u.heat > u.heatCap * CLIMB.hot;
  if (hot && m.grab > 0) b.report({ type: 'notice', text: 'TOO HOT TO CLIMB ON' });
  if (hot) m.grab = 0;
  else if (u.heat < u.heatCap * 0.8) m.grab = 1;
  const wish = Math.abs(c.throttle) > 0.15 ? c.throttle : 0;
  const effort = wish > 0 && m.grab === 0 ? 0 : wish;
  const aside = grip.along && Math.abs(c.turn) > 0.25 ? c.turn : 0;
  const pace = u.silent ? CLIMB.sneak : 1;
  const before = Math.floor(m.cycle * 2);
  const phase = (((m.cycle * 2) % 1) + 1) % 1;
  // The heavy one hauls itself up and then has to breathe.
  const jerk = grip === MEDIUM ? (phase < 0.5 ? 2 : 0) : 1 + 0.5 * Math.cos(phase * Math.PI * 2);
  m.y += effort * grip.up * (effort < 0 ? 1.4 : jerk) * pace * dt;
  m.cycle += ((Math.abs(effort) > Math.abs(aside) ? effort * grip.up : aside * grip.along) * pace * dt) / (2 * grip.pull);
  if (effort > 0) u.heat += grip.heat * effort * pace * dt;
  if (Math.floor(m.cycle * 2) !== before) {
    b.report({ type: 'claw', unit: u, last: false });
    if (!u.silent) b.disturb(m, grip.noise, 0.12);
  }
  if (aside) {
    const [x, z] = [m.x + Math.cos(face) * aside * grip.along * pace * dt, m.z - Math.sin(face) * aside * grip.along * pace * dt];
    if (b.arena.obstacle(x + fx * (chassis.radius + 2.4), z + fz * (chassis.radius + 2.4), m.y, 0.5) === o && !b.arena.obstacle(x, z, m.y, chassis.radius * 0.9)) Object.assign(m, { x, z });
  }
  const floor = b.arena.ground(m.x, m.z, m.y);
  if (m.y <= floor) {
    Object.assign(m, { y: floor, cling: null, grab: 0, cycle: 0 });
    return true;
  }
  // With the chest above the edge it swings itself over.
  const top = o.y + o.h;
  const edge = top - chassis.hip;
  if (m.y < edge || effort < 0) return true;
  for (const step of [chassis.radius + 2.5, chassis.radius + 5, distance2d(o, m)]) {
    const [x, z] = step > 12 ? [o.x, o.z] : [m.x + fx * step, m.z + fz * step];
    if (Math.abs(b.arena.ground(x, z, top + 0.5) - top) > 0.6 || b.arena.obstacle(x, z, top, chassis.radius * 0.5)) continue;
    m.vault = { from: { x: m.x, y: m.y, z: m.z }, to: { x, y: top, z }, age: 0, time: grip.over / pace };
    return true;
  }
  m.y = Math.min(m.y, Math.max(edge, floor));
  return true;
}

/** Let go of everything, for example when the mech is moved elsewhere. */
export const letGo = (u: Unit) => Object.assign(u.mech, { cling: STILL.cling, vault: STILL.vault, hang: STILL.hang, reel: STILL.reel, grab: 0 });
