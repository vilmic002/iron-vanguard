import { MAX_SLOPE, depth, type Arena, type Building } from './arena';
import type { Chassis } from './chassis';
import { approach, clamp, type Vec3 } from './vec';

/** All axes are in the range -1..1; positive means forward, right and up. */
export interface MechControls {
  throttle: number;
  turn: number;
  torsoYaw: number;
  torsoPitch: number;
  centerTorso: boolean;
  jets: boolean;
}

export interface MechState extends Vec3 {
  /** Leg heading in radians. Zero faces -Z, positive turns left (three.js convention). */
  heading: number;
  /** Torso angle relative to the legs. */
  torsoYaw: number;
  torsoPitch: number;
  /** Signed forward speed in m/s. */
  speed: number;
  /** Position in the walk cycle: one full unit is two steps. Runs backwards in reverse. */
  cycle: number;
  vx: number;
  vy: number;
  vz: number;
  airborne: boolean;
  /** Jump jet fuel, 0..1. */
  fuel: number;
  thrusting: boolean;
  /** How far it ducks while sneaking, 0..1 */
  crouch: number;
  /** The wall of a building on which it climbs */
  cling: Building | null;
  /** It climbs land that is too steep for walking. */
  claws: boolean;
  /** Seconds for which it has pushed against a wall; on the wall 0 while the engine is too hot to go on */
  grab: number;
  /** The swing over the edge of a wall */
  vault: { from: Vec3; to: Vec3; age: number; time: number } | null;
  /** Heading towards the wall at which it hangs on its cable */
  hang: number | null;
  /** On its way on the cable: how near it is to the wall, 0..1, whether it runs up on it, and the angle at which the cable rises */
  reel: { near: number; wall: boolean; lift: number } | null;
  /** Seconds for which the button for jumping is held */
  press: number;
  /** Seconds until it can jump again */
  rest: number;
  /** In the air after a jump of its legs, before any jet has fired */
  leap: boolean;
  /** It is under water. */
  wet: boolean;
}

/** What limits the movement of one particular unit. */
export interface Mobility {
  chassis: Chassis;
  maxSpeed: number;
  jetTime: number;
  jetThrust: number;
  /** Speed at which the legs jump off, 0 for those who are too heavy */
  jump?: number;
  /** Metres per second up land that is too steep for walking, 0 for those who cannot climb */
  claws?: number;
}

/** Jumps of the lightest mechs: height in metres, seconds of holding after which the jets take over, seconds of rest, and the speed over land that is kept in the air */
export const JUMP = { heights: { lelek: 7, rys: 5.5 } as Partial<Record<Chassis['id'], number>>, hold: 0.25, rest: 0.8, glide: 24, brake: 26 } as const;
export const jumpOf = (c: Chassis): number => Math.sqrt(2 * 14 * (JUMP.heights[c.id] ?? 0));

export const NO_CONTROLS: MechControls = {
  throttle: 0, turn: 0, torsoYaw: 0, torsoPitch: 0, centerTorso: false, jets: false,
};
const REVERSE = 0.55;
const JET_RECHARGE = 7;

/** Distance covered by two steps. Mechs lengthen their steps as they speed up. */
export const strideAt = (c: Chassis, speed: number) => c.stride * (0.55 + 0.45 * Math.min(1, Math.abs(speed) / 20));

/** A mech that stands still */
export const STILL: Readonly<MechState> = {
  x: 0, y: 0, z: 0, heading: 0, torsoYaw: 0, torsoPitch: 0, speed: 0, cycle: 0, vx: 0, vy: 0, vz: 0, airborne: false, fuel: 1, thrusting: false, crouch: 0,
  cling: null, claws: false, wet: false, grab: 0, vault: null, hang: null, reel: null, press: 0, rest: 0, leap: false,
};

export function createMech(arena: Arena, x: number, z: number, heading = 0): MechState {
  return { ...STILL, x, y: arena.terrain.height(x, z), z, heading };
}

/** Advance one step. Returns the downward speed of a landing, or zero. */
export function stepMech(m: MechState, c: MechControls, u: Mobility, arena: Arena, dt: number): number {
  const spec = u.chassis;
  const agility = 1 - 0.35 * Math.min(1, Math.abs(m.speed) / (u.maxSpeed || 1));
  m.heading -= c.turn * spec.turnRate * agility * dt;
  // Shuffle the feet when turning on the spot.
  if (!m.airborne && Math.abs(m.speed) < 2) m.cycle += (Math.abs(c.turn) * spec.turnRate * dt * (1 - Math.abs(m.speed) / 2)) / 1.1;

  turnTorso(m, c, spec, dt);

  const fresh = c.jets && m.press === 0;
  m.press = c.jets ? m.press + dt : 0;
  m.rest = Math.max(0, m.rest - dt);
  if (u.jump && fresh && !m.airborne && m.rest === 0) {
    takeOff(m, u.jump);
    m.leap = true;
  }
  m.thrusting = c.jets && (!u.jump || m.press > JUMP.hold) && u.jetTime > 0 && m.fuel > 0.02 && (m.airborne || m.fuel > 0.15);
  if (m.thrusting) m.fuel = Math.max(0, m.fuel - dt / u.jetTime);
  else m.fuel = Math.min(1, m.fuel + dt / (m.airborne ? JET_RECHARGE * 3 : JET_RECHARGE));

  if (m.thrusting) m.leap = false;
  if (m.thrusting && !m.airborne) takeOff(m, 3);
  if (m.airborne) return fly(m, c, u, arena, dt);
  walk(m, c, u, arena, dt);
  return 0;
}

export function turnTorso(m: MechState, c: MechControls, spec: Chassis, dt: number): void {
  if (c.centerTorso) {
    m.torsoYaw = approach(m.torsoYaw, 0, spec.torsoRate * dt);
    m.torsoPitch = approach(m.torsoPitch, 0, spec.torsoRate * 0.6 * dt);
  } else {
    m.torsoYaw = clamp(m.torsoYaw - c.torsoYaw * spec.torsoRate * dt, -spec.yawLimit, spec.yawLimit);
    m.torsoPitch = clamp(m.torsoPitch + c.torsoPitch * spec.torsoRate * 0.6 * dt, -spec.pitchDown, spec.pitchUp);
  }
}

/** How much lower a sneaking mech stands, as a share of the height of its hips */
export const DUCK = 0.24;

const FLIGHT = 24;

/** Movement of a helicopter: it keeps its height over the ground and the roofs around it. */
export function stepAircraft(m: MechState, c: MechControls, u: Mobility, arena: Arena, dt: number): void {
  const { turnRate, spoolUp, torsoRate, yawLimit, pitchUp, pitchDown } = u.chassis;
  m.heading -= c.turn * turnRate * dt;
  m.torsoYaw = clamp(m.torsoYaw - c.torsoYaw * torsoRate * dt, -yawLimit, yawLimit);
  m.torsoPitch = clamp(m.torsoPitch + c.torsoPitch * torsoRate * 0.6 * dt, -pitchDown, pitchUp);
  m.speed = approach(m.speed, c.throttle * u.maxSpeed, (u.maxSpeed / spoolUp) * dt);
  m.vx = -Math.sin(m.heading) * m.speed;
  m.vz = -Math.cos(m.heading) * m.speed;
  m.x = clamp(m.x + m.vx * dt, -arena.edge, arena.edge);
  m.z = clamp(m.z + m.vz * dt, -arena.edge, arena.edge);
  // Look ahead, so that it climbs before it reaches a tower.
  let floor = -Infinity;
  for (const t of [0, 0.7, 1.5, 2.4]) floor = Math.max(floor, arena.ground(m.x + m.vx * t, m.z + m.vz * t, 1e4));
  m.vy = clamp((floor + (u.chassis.cruise ?? FLIGHT) - m.y) * 1.1, -9, 22);
  m.y = Math.max(arena.ground(m.x, m.z, 1e4) + 3, m.y + m.vy * dt);
  m.airborne = true;
}

function takeOff(m: MechState, vy: number): void {
  m.airborne = true;
  m.claws = false;
  m.vx = -Math.sin(m.heading) * m.speed;
  m.vz = -Math.cos(m.heading) * m.speed;
  m.vy = vy;
}

function walk(m: MechState, c: MechControls, u: Mobility, arena: Arena, dt: number): void {
  const target = c.throttle >= 0 ? c.throttle * u.maxSpeed : c.throttle * u.maxSpeed * REVERSE;
  const acceleration = u.maxSpeed / u.chassis.spoolUp;
  const slowing = Math.abs(target) < Math.abs(m.speed) || target * m.speed < 0;
  m.speed = approach(m.speed, target, acceleration * (slowing ? 1.9 : 1) * dt);
  const distance = m.speed * dt;
  // Whoever stops on a steep slope keeps holding on to it.
  const held = m.claws;
  if (distance === 0) {
    // The roof under a standing mech may have collapsed.
    if (m.y - arena.ground(m.x, m.z, m.y) > 0.6) takeOff(m, 0);
    return;
  }
  m.claws = false;
  const dx = -Math.sin(m.heading) * distance;
  const dz = -Math.cos(m.heading) * distance;
  // Slide along obstacles instead of sticking to them.
  const wall = arena.obstacle(m.x + dx, m.z + dz, m.y, u.chassis.radius);
  const side = wall && depth(wall, m.x, m.z).along;
  const k = side ? dx * side.x + dz * side.z : 0;
  for (const [x, z, slide] of [[dx, dz, false], ...(side ? [[side.x * k, side.z * k, true] as const] : []), [dx, 0, true], [0, dz, true]] as const) {
    const length = Math.hypot(x, z);
    if (length < 1e-6) continue;
    const nx = m.x + x;
    const nz = m.z + z;
    if (Math.abs(nx) > arena.edge || Math.abs(nz) > arena.edge) continue;
    if (blocked(arena, m, nx, nz, u.chassis)) continue;
    const y = arena.ground(nx, nz, m.y);
    const rise = y - m.y;
    if (rise > MAX_SLOPE * length + 1e-3 && !(rise < 1.1 && y > arena.terrain.height(nx, nz) + 0.05)) {
      const steep = rise / length;
      // Claws hold where feet do not.
      const claws = !!u.claws && steep < 9;
      if (!claws && rise > arena.climb(m.x, m.z) * length + 1e-3) continue;
      // Climbing out of a hole takes its time.
      const most = claws ? Math.max(u.claws! * 0.12, u.claws! / steep) : 3.5;
      m.claws = claws;
      m.speed = clamp(m.speed, -most, most);
    }
    const drop = m.y - y;
    // Nobody steps off a bridge or into deep water by mistake; those who want to go down jump.
    if (drop > 6 && railed(arena, m)) continue;
    if (arena.pools.length && drop > length * 1.3 && arena.drowned(m.x + (x / length) * 8, m.z + (z / length) * 8) && !arena.drowned(m.x, m.z)) continue;
    if (arena.pools.length && brink(arena, nx, nz, y) && !brink(arena, m.x, m.z, m.y)) continue;
    m.x = nx;
    m.z = nz;
    m.cycle += (Math.sign(distance) * length) / strideAt(u.chassis, m.speed);
    if (slide) m.speed *= 1 - 1.5 * dt;
    if (held && Math.abs(rise) > MAX_SLOPE * length) m.claws = true;
    if (drop > 0.5 + length * 1.3) takeOff(m, 0);
    else m.y = y;
    return;
  }
  m.speed = 0;
}

/** The edge of a cliff over deep water or molten rock; ice carries, so there is no edge on it. */
const brink = (arena: Arena, x: number, z: number, y: number) =>
  !arena.floe(x, z) && ([[7, 0], [-7, 0], [0, 7], [0, -7]] as const).some(([i, j]) => arena.drowned(x + i, z + j) && y - arena.terrain.height(x + i, z + j) > 9 && !arena.floe(x + i, z + j));

const railed = (arena: Arena, m: MechState) => {
  const h = arena.footing(m.x, m.z);
  return h > arena.terrain.height(m.x, m.z) + 3 && Math.abs(h - m.y) < 0.5;
};

/** Whether a building or a wall is in the way. Moving out of one that already overlaps is allowed. */
function blocked(arena: Arena, m: MechState, x: number, z: number, { radius, height }: Chassis): boolean {
  if (arena.cramped(x, z, m.y, 0, 0)) return true;
  if (arena.cramped(x, z, m.y, radius + 0.8, height) && !arena.cramped(m.x, m.z, m.y, radius + 0.8, height)) return true;
  const b = arena.obstacle(x, z, m.y, radius);
  if (!b) return false;
  if (arena.obstacle(m.x, m.z, m.y, radius) !== b) return true;
  return depth(b, x, z).depth < depth(b, m.x, m.z).depth;
}

function fly(m: MechState, c: MechControls, u: Mobility, arena: Arena, dt: number): number {
  // Water carries much of the weight.
  m.vy += ((m.thrusting ? u.jetThrust : 0) - arena.gravity) * (m.wet ? 0.45 : 1) * dt;
  m.vy = clamp(m.vy, m.wet ? -9 : -45, m.wet ? 9 : 17);
  const push = (m.thrusting ? 15 : 3) * c.throttle * dt;
  m.vx -= Math.sin(m.heading) * push;
  m.vz -= Math.cos(m.heading) * push;
  const v = Math.hypot(m.vx, m.vz);
  // A jump out of a run loses some of its speed, or it would carry too far.
  const limit = m.leap && v > JUMP.glide ? Math.max(JUMP.glide, v - JUMP.brake * dt) : Math.max(u.maxSpeed * 1.15, 14);
  if (v > limit) {
    m.vx *= limit / v;
    m.vz *= limit / v;
  }
  m.speed = -m.vx * Math.sin(m.heading) - m.vz * Math.cos(m.heading);

  // Heads do not go through ceilings.
  const top = arena.terrain.ceiling(m.x, m.z, m.y) - u.chassis.height - 0.2;
  if (m.vy > 0 && m.y + m.vy * dt > top) m.vy = Math.max(0, (top - m.y) / dt);
  const y = m.y + m.vy * dt;
  let moved = false;
  for (const [vx, vz] of [[m.vx, m.vz], [m.vx, 0], [0, m.vz]] as const) {
    const nx = m.x + vx * dt;
    const nz = m.z + vz * dt;
    if (Math.abs(nx) > arena.edge || Math.abs(nz) > arena.edge || blocked(arena, m, nx, nz, u.chassis)) continue;
    if (arena.ground(nx, nz, m.y) > Math.max(y, m.y) + 1.2) continue;
    m.x = nx;
    m.z = nz;
    m.vx = vx;
    m.vz = vz;
    moved = true;
    break;
  }
  if (!moved) m.vx = m.vz = 0;

  const ground = arena.ground(m.x, m.z, m.y);
  m.y = y;
  if (y > ground) return 0;
  const impact = -m.vy;
  m.y = ground;
  if (m.vy > 0) return 0;
  m.airborne = false;
  m.vx = m.vy = m.vz = 0;
  m.speed = clamp(m.speed, -u.maxSpeed * REVERSE, u.maxSpeed);
  if (u.jump) {
    m.speed *= 0.75;
    m.rest = JUMP.rest;
  }
  m.leap = false;
  return Math.max(0.01, impact);
}
