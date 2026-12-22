import type { Terrain } from './terrain';

/** All axes are in the range -1..1; positive means forward, right and up. */
export interface MechControls {
  throttle: number;
  turn: number;
  torsoYaw: number;
  torsoPitch: number;
  centerTorso: boolean;
}

export interface MechState {
  x: number;
  y: number;
  z: number;
  /** Leg heading in radians. Zero faces -Z, positive turns left (three.js convention). */
  heading: number;
  /** Torso angle relative to the legs. */
  torsoYaw: number;
  torsoPitch: number;
  /** Signed forward speed in m/s. */
  speed: number;
  /** Signed distance walked; drives the leg animation. */
  walked: number;
}

export const MECH = {
  /** 50 km/h, reached in four seconds. */
  maxSpeed: 13.9,
  reverseSpeed: 7,
  acceleration: 3.5,
  braking: 6.5,
  turnRate: (35 * Math.PI) / 180,
  torsoRate: (70 * Math.PI) / 180,
  pitchRate: (45 * Math.PI) / 180,
  torsoYawLimit: (110 * Math.PI) / 180,
  torsoPitchUp: (28 * Math.PI) / 180,
  torsoPitchDown: (22 * Math.PI) / 180,
  /** Steepest climbable slope, height over distance. */
  maxSlope: 0.9,
} as const;

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const approach = (v: number, target: number, step: number) =>
  v < target ? Math.min(target, v + step) : Math.max(target, v - step);

/** Height of the hip joint and of the pilot's eyes above the ground. */
export const HIP_HEIGHT = 5.2;
export const EYE_HEIGHT = HIP_HEIGHT + 2.7;
/** Distance covered by two steps. */
export const STRIDE = 10;

export const NO_CONTROLS: MechControls = {
  throttle: 0, turn: 0, torsoYaw: 0, torsoPitch: 0, centerTorso: false,
};

export function createMech(terrain: Terrain, x = 0, z = 0, heading = 0): MechState {
  return { x, y: terrain.height(x, z), z, heading, torsoYaw: 0, torsoPitch: 0, speed: 0, walked: 0 };
}

export function stepMech(m: MechState, c: MechControls, terrain: Terrain, dt: number): void {
  const target = c.throttle >= 0 ? c.throttle * MECH.maxSpeed : c.throttle * MECH.reverseSpeed;
  const slowing = Math.abs(target) < Math.abs(m.speed) || target * m.speed < 0;
  m.speed = approach(m.speed, target, (slowing ? MECH.braking : MECH.acceleration) * dt);

  // A fast mech turns more slowly than a standing one.
  const agility = 1 - 0.4 * (Math.abs(m.speed) / MECH.maxSpeed);
  m.heading -= c.turn * MECH.turnRate * agility * dt;

  if (c.centerTorso) {
    m.torsoYaw = approach(m.torsoYaw, 0, MECH.torsoRate * dt);
    m.torsoPitch = approach(m.torsoPitch, 0, MECH.pitchRate * dt);
  } else {
    m.torsoYaw = clamp(m.torsoYaw - c.torsoYaw * MECH.torsoRate * dt, -MECH.torsoYawLimit, MECH.torsoYawLimit);
    m.torsoPitch = clamp(m.torsoPitch + c.torsoPitch * MECH.pitchRate * dt, -MECH.torsoPitchDown, MECH.torsoPitchUp);
  }

  const distance = m.speed * dt;
  if (distance === 0) return;
  const nx = m.x - Math.sin(m.heading) * distance;
  const nz = m.z - Math.cos(m.heading) * distance;
  const ny = terrain.height(nx, nz);
  if ((ny - m.y) / Math.abs(distance) > MECH.maxSlope) {
    m.speed = 0;
    return;
  }
  m.x = nx;
  m.y = ny;
  m.z = nz;
  m.walked += distance;
}
