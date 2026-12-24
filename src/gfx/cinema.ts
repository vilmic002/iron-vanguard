import { covers, type Arena } from '../sim/arena';
import type { MissionDef, MissionId } from '../sim/missions';
import type { Unit } from '../sim/unit';
import { clamp, type Vec2, type Vec3 } from '../sim/vec';

export interface Shot {
  eye: Vec3;
  look: Vec3;
  /** Vertical field of view in degrees. */
  fov: number;
}

const ease = (t: number) => t * t * (3 - 2 * t);
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/** Lengths of the parts of the opening in seconds. */
export const FLYOVER = 4.6;
export const DROP = 7.2;
export const BOOT = 3.4;
export const INTRO = FLYOVER + DROP + BOOT;
/** Moment when the mech touches the ground, from the start of the drop. */
export const TOUCHDOWN = 3.7;
const RELEASE = 2.5;
/** Moments when the systems report one after another, in seconds after the power comes on: reactor, sensors, weapons, torso, all. */
export const REPORTS = [0.4, 0.85, 1.3, 1.75, 2.2] as const;
/** The torso clicks into place. */
export const LOCKED = 2.75;
/** How far the head of a mech without power hangs, in radians. */
const BOW = (10 * Math.PI) / 180;
/** From the middle of the ship down to the frame that holds the mech; antennas and missile racks stick out `RACK` above the mech's nominal height. */
export const HANG = 9.5;
export const RACK = 1.5;

function above(arena: Arena, x: number, z: number, h: number): Vec3 {
  let y = arena.terrain.height(x, z) + h;
  for (const b of arena.buildings) if (!b.dead && covers(b, x, z, 4)) y = Math.max(y, b.y + b.h + 5);
  return { x, y, z };
}

/** First shot of some missions: past the objective towards the landing place. */
export function flyover(arena: Arena, m: MissionDef, goal: Vec2 | null, t: number): Shot {
  const k = ease(clamp(t / FLYOVER, 0, 1));
  const to = goal ?? { x: m.start.x, z: m.start.z - 200 };
  const d = Math.hypot(m.start.x - to.x, m.start.z - to.z) || 1;
  const [nx, nz] = [(m.start.x - to.x) / d, (m.start.z - to.z) / d];
  const r = mix(150, 95, k);
  const side = mix(70, -35, k);
  const start = above(arena, to.x + nx * 150 - nz * 70, to.z + nz * 150 + nx * 70, 52);
  const end = above(arena, to.x + nx * 95 + nz * 35, to.z + nz * 95 - nx * 35, 34);
  return {
    eye: { x: to.x + nx * r - nz * side, y: mix(start.y, end.y, k), z: to.z + nz * r + nx * side },
    look: { x: to.x, y: arena.terrain.height(to.x, to.z) + 9, z: to.z }, fov: 50,
  };
}

/** Ways to be brought to the battlefield: the ship hangs still and lowers its load, drops it while flying past, screws itself down out of the sky, or lets go high above. */
type Arrival = 'hover' | 'pass' | 'spiral' | 'high';
const ARRIVALS: Partial<Record<MissionId, Arrival>> = {
  deadair: 'pass', canyon: 'pass', dustline: 'pass', valley: 'spiral', timber: 'spiral', harbor: 'spiral', highwater: 'spiral', icefield: 'high', vault: 'high', arena: 'high',
};
/** Moment when the clamps open */
const LETS_GO: Record<Arrival, number> = { hover: RELEASE, pass: RELEASE, spiral: RELEASE, high: 0.55 };
/** Whether the flight there is shown instead of the objective */
const RIDES: Record<Arrival, boolean> = { hover: false, pass: true, spiral: false, high: true };

export interface Craft extends Vec3 {
  tilt: number;
  roll: number;
  yaw: number;
  /** How far the clamps are open, and how much the engines point backwards, 0..1 */
  open: number;
  cruise: number;
}
export type Scene = Shot & { mech: Vec3 | null; ship: Craft | null; /** While it hangs on the ship, the mech leans the way the ship does. */ held: boolean; /** The jets of the mech brake its fall. */ burn: boolean };

/** Where the ship is, `t` seconds from the start of the drop (negative on the way there), and how high the mech is above the landing place. */
function craft(arena: Arena, m: MissionDef, way: Arrival, height: number, t: number): { ship: Craft; mech: Vec3; held: boolean } {
  const { x, z } = m.start;
  const ground = arena.terrain.height(x, z);
  const [s, c] = [Math.sin(m.heading), Math.cos(m.heading)];
  const release = LETS_GO[way];
  const before = Math.max(0, release - t);
  const after = Math.max(0, t - release);
  const length = HANG + RACK + height;
  const hover = length + 6;
  // Metres ahead of the landing place, to its right, and above it
  let [ahead, aside, high] = [0, 0, hover];
  let [tilt, roll, yaw, cruise] = [0, 0, 0, 0];
  if (way === 'hover') {
    const arrive = ease(clamp(t / 2.2, 0, 1));
    const leave = clamp((after - 0.5) / 4, 0, 1) ** 2;
    [ahead, high] = [(1 - arrive) * -90 + leave * 190, hover + (1 - arrive) * 55 + leave * 90];
    tilt = leave * 0.25 - (1 - arrive) * 0.12;
    cruise = leave;
  } else if (way === 'pass') {
    ahead = before > 0 ? -(12 + 11 * before + 4.6 * before * before) : -12 + 11 * after + 9 * after * after;
    high = hover + 1.2 * before ** 1.75 + 2.4 * after ** 2.2;
    aside = 1.6 * after ** 2.4 - 2.2 * Math.max(0, before - 1.5) ** 1.5;
    // The nose comes up when it brakes.
    tilt = before > 0 ? 0.17 * clamp(before / 1.5, 0, 1) - 0.2 * clamp((before - 4) / 3, 0, 1) : -0.12 * clamp(after, 0, 1);
    roll = -0.55 * ease(clamp(after / 2.2, 0, 1)) + 0.22 * Math.sin(before * 0.9) * clamp(before / 3, 0, 1);
    yaw = roll * 0.5;
    cruise = before > 0 ? clamp((before - 2.5) / 3, 0, 1) : clamp(after / 2, 0, 1);
  } else if (way === 'spiral') {
    const turn = before * 0.62;
    const r = 13 * before ** 1.1;
    [ahead, aside, high] = [-Math.sin(turn) * r, (1 - Math.cos(turn)) * r * 0.8, hover + 9 * before ** 1.25 + 3 * after ** 2.3];
    ahead += 5 * after ** 2.2;
    yaw = turn * 1.15;
    roll = 0.42 * clamp(before / 1.6, 0, 1);
    tilt = -0.1 * clamp(before / 2, 0, 1) - 0.14 * clamp(after / 2, 0, 1);
    cruise = clamp((before - 3) / 3, 0, 1) + clamp(after / 3, 0, 1);
  } else {
    [ahead, high] = [(t - release) * 20 - 4, 205 - 2.5 * after + 1.2 * after * after];
    roll = 0.05 * Math.sin(t * 1.3) * clamp(before, 0, 1);
    cruise = 0.75;
  }
  const at = { x: x - s * ahead + c * aside, z: z - c * ahead - s * aside };
  // Never lower than the hills on its way
  const clear = before > 1 ? above(arena, at.x, at.z, 26).y : -Infinity;
  const y = Math.max(ground + high, clear);
  const ship = { ...at, y, tilt, roll, yaw: m.heading + yaw, open: clamp(after / 0.25, 0, 1), cruise: clamp(cruise, 0, 1) };
  // The frame below the belly holds it, so it turns and leans with the ship as if both were one piece.
  if (before > 0) {
    const [side, down] = [Math.sin(roll) * length, Math.cos(roll) * length];
    const back = -down * Math.sin(tilt);
    const [sy, cy] = [Math.sin(ship.yaw), Math.cos(ship.yaw)];
    return { ship, held: true, mech: { x: at.x + side * cy + back * sy, y: y - ground - down * Math.cos(tilt), z: at.z - side * sy + back * cy } };
  }
  const k = clamp(after / (TOUCHDOWN - release), 0, 1);
  const from = (way === 'high' ? 205 : hover) - length;
  const drift = (way === 'pass' ? -12 : way === 'high' ? -4 : 0) * (1 - k);
  // Falling free it lands with all its weight; from high above the jets catch it.
  return { ship, held: false, mech: { x: x - s * drift, z: z - c * drift, y: from * (way === 'high' ? 1 - (1.6 * k - 0.6 * k ** 3) : 1 - k * k) } };
}

/** The camera on the ground in front of the landing place, which slowly moves aside */
function landing(arena: Arena, m: MissionDef, height: number, t: number, mech: number, from: number, to: number, r: number): Shot {
  const { x, z } = m.start;
  const ground = arena.terrain.height(x, z);
  const a = m.heading + mix(from, to, ease(clamp(t / DROP, 0, 1)));
  const [ex, ez] = [x - Math.sin(a) * r, z - Math.cos(a) * r];
  const follow = clamp((TOUCHDOWN - t) / 1.2, 0, 1);
  return { eye: { x: ex, y: Math.max(arena.terrain.height(ex, ez), ground - 2) + 2, z: ez }, look: { x, y: ground + height * 0.62 + mech * mix(0, 0.75, ease(follow)), z }, fov: 48 };
}

/** The whole way to the battlefield, from the first picture to the mech on its feet. `t` runs from 0 to FLYOVER + DROP. */
export function arrival(arena: Arena, m: MissionDef, height: number, goal: Vec2 | null, t: number): Scene {
  const way = ARRIVALS[m.id] ?? 'hover';
  const time = t - FLYOVER;
  if (time < 0 && !RIDES[way]) return { ...flyover(arena, m, goal, t), mech: null, ship: null, held: false, burn: false };
  const { ship, mech, held } = craft(arena, m, way, height, time);
  const ground = arena.terrain.height(m.start.x, m.start.z);
  const scene = (shot: Shot): Scene => {
    const { eye } = shot;
    return { ...shot, eye: { ...eye, y: Math.max(eye.y, arena.terrain.height(eye.x, eye.z) + 1.8) }, mech, ship, held, burn: way === 'high' && time > 1.5 && time < TOUCHDOWN };
  };
  /** A place beside the ship: to its right, above it and ahead of it */
  const beside = (right: number, up: number, ahead: number): Vec3 => {
    const [s, c] = [Math.sin(m.heading), Math.cos(m.heading)];
    return { x: ship.x + c * right - s * ahead, y: ship.y + up, z: ship.z - s * right - c * ahead };
  };
  if (time < 0) {
    // On the way: behind the wing, with the land ahead
    const k = ease(clamp(t / FLYOVER, 0, 1));
    if (way === 'high') return scene({ eye: beside(mix(34, 20, k), mix(12, 5, k), mix(-34, -40, k)), look: beside(0, mix(-6, -12, k), 30), fov: 52 });
    return scene({ eye: beside(mix(-30, -19, k), mix(13, 5, k), mix(-46, -36, k)), look: beside(mix(8, 5, k), mix(-3, -5, k), 60), fov: 50 });
  }
  if (way === 'pass') {
    if (time < 1.45) {
      const eye = { x: m.start.x - Math.sin(m.heading + 0.42) * 40, z: m.start.z - Math.cos(m.heading + 0.42) * 40 };
      return scene({ eye: { ...eye, y: arena.terrain.height(eye.x, eye.z) + 2.6 }, look: { x: ship.x, y: ship.y - 5, z: ship.z }, fov: 44 });
    }
    if (time < 2.72) return scene({ eye: beside(-17, -14, 17), look: { x: mech.x, y: ground + mech.y + height * 0.72, z: mech.z }, fov: 56 });
    return scene(landing(arena, m, height, time, mech.y, -0.95, -0.3, height * 2.3));
  }
  if (way === 'spiral' && time < 2.25) {
    const eye = { x: m.start.x - Math.sin(m.heading + 0.9) * 24, z: m.start.z - Math.cos(m.heading + 0.9) * 24 };
    return scene({ eye: { ...eye, y: arena.terrain.height(eye.x, eye.z) + 2.4 }, look: { x: ship.x, y: ship.y - 4, z: ship.z }, fov: 60 });
  }
  if (way === 'spiral') return scene(landing(arena, m, height, time, mech.y, 1.25, 0.2, height * 2.7));
  if (way === 'high') {
    if (time < 1.9) return scene({ eye: beside(13, -9, -12), look: { x: mech.x, y: ground + mech.y + height * 0.4, z: mech.z }, fov: 62 });
    const shot = landing(arena, m, height, time, mech.y, -0.5, 0.35, height * 2.2);
    return scene({ ...shot, look: { ...shot.look, y: ground + height * 0.62 + mech.y } });
  }
  return scene(landing(arena, m, height, time, mech.y, 0.75, 0.25, height * 2.5));
}

/** The second half alone, from the moment when the ship is near */
export const drop = (arena: Arena, m: MissionDef, height: number, t: number): Shot & { mech: Vec3; ship: Craft } => arrival(arena, m, height, null, t + FLYOVER) as Shot & { mech: Vec3; ship: Craft };

/** Pitch of the torso `t` seconds after the power comes on: it hangs until it is unlocked, rises a little too far and settles level. */
export function rise(t: number): number {
  const k = clamp((t - REPORTS[3]) / (LOCKED - REPORTS[3]), 0, 1);
  const settle = clamp((t - LOCKED) / 0.3, 0, 1);
  return -BOW * (1 - ease(k) * 1.1) - BOW * 0.1 * ease(settle);
}
/** How limp the arms hang, from 1 to 0: they come up when the weapons report. */
export const limp = (t: number): number => 1 - ease(clamp((t - REPORTS[2]) / 0.6, 0, 1));

/** Closing shot: a slow circle around the player's mech. */
export function orbit(arena: Arena, u: Unit, t: number): Shot {
  const { x, y, z, heading } = u.mech;
  const h = u.chassis.height;
  let r = h * (u.deadFor === null ? 2.2 : 2.8);
  const a = heading + Math.PI - 0.7 + t * 0.16;
  while (r > h && arena.obstacle(x + Math.sin(a) * r, z + Math.cos(a) * r, y + h * 0.5, 2)) r -= 1.5;
  const eye = { x: x + Math.sin(a) * r, y: 0, z: z + Math.cos(a) * r };
  eye.y = Math.max(y, arena.terrain.height(eye.x, eye.z)) + h * (u.deadFor === null ? 0.35 : 0.8);
  return { eye, look: { x, y: y + h * (u.deadFor === null ? 0.6 : 0.25), z }, fov: 46 };
}

/** Picture of a drone that circles above a place. `yaw` is the direction it looks in, `near` how close it is, 0..1. A high one sees far more, and from steeper above. */
export function overhead(arena: Arena, at: Vec2, yaw: number, near: number, open: number, high = false): Shot {
  const y = arena.terrain.height(at.x, at.z);
  const k = ease(clamp(open, 0, 1));
  const far = mix(30, high ? mix(360, 110, near) : mix(165, 68, near), k);
  // Flatter up close, steeper from afar
  const slope = high ? mix(1.2, 0.95, near) : mix(0.95, 0.72, near);
  const eye = { x: at.x + Math.sin(yaw) * far * Math.cos(slope), y: y + far * Math.sin(slope), z: at.z + Math.cos(yaw) * far * Math.cos(slope) };
  eye.y = Math.max(eye.y, above(arena, eye.x, eye.z, 9).y);
  return { eye, look: { x: at.x, y, z: at.z }, fov: 48 };
}
