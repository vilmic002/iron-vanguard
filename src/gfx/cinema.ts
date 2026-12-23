import { covers, type Arena } from '../sim/arena';
import type { MissionDef } from '../sim/missions';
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
const HANG = 5;

function above(arena: Arena, x: number, z: number, h: number): Vec3 {
  let y = arena.terrain.height(x, z) + h;
  for (const b of arena.buildings) if (!b.dead && covers(b, x, z, 4)) y = Math.max(y, b.y + b.h + 5);
  return { x, y, z };
}

/** First shot: past the objective towards the landing place. */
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

/** Second shot: the dropship lowers the mech and leaves. The mech hangs under the belly until it is released. */
export function drop(arena: Arena, m: MissionDef, height: number, t: number): Shot & { mech: Vec3; ship: Vec3 & { tilt: number } } {
  const { x, z } = m.start;
  const ground = arena.terrain.height(x, z);
  const [s, c] = [Math.sin(m.heading), Math.cos(m.heading)];
  const hover = height + 11;
  const arrive = ease(clamp(t / 2.2, 0, 1));
  const leave = clamp((t - RELEASE - 0.5) / 4, 0, 1) ** 2;
  const shipY = ground + hover + (1 - arrive) * 55 + leave * 90;
  const ahead = (1 - arrive) * -90 + leave * 190;
  const fall = clamp((t - RELEASE) / (TOUCHDOWN - RELEASE), 0, 1);
  // The clamps hold it 5 m below the middle of the ship.
  const mech = Math.max(0, t < RELEASE ? shipY - ground - height - HANG : (hover - height - HANG) * (1 - fall * fall));
  // The camera stands on the ground in front of the mech and moves aside.
  const a = mix(0.75, 0.25, ease(clamp(t / DROP, 0, 1)));
  const r = height * 2.5;
  const ex = x - Math.sin(m.heading + a) * r;
  const ez = z - Math.cos(m.heading + a) * r;
  const follow = clamp((TOUCHDOWN - t) / 1.2, 0, 1);
  return {
    eye: { x: ex, y: Math.max(arena.terrain.height(ex, ez), ground - 2) + 2, z: ez },
    look: { x, y: ground + height * 0.62 + mech * mix(0, 0.75, ease(follow)), z }, fov: 48,
    mech: { x: x - s * (1 - arrive) * -90, y: mech, z: z - c * (1 - arrive) * -90 }, ship: { x: x - s * ahead, y: shipY, z: z - c * ahead, tilt: leave * 0.25 - (1 - arrive) * 0.12 },
  };
}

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
