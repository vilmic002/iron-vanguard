import type { Unit } from './battle';
import { distance2d, wrapAngle, type Vec3 } from './geometry';
import { MECH, NO_CONTROLS, type MechControls } from './mech';
import type { Terrain } from './terrain';
import { WEAPONS, type WeaponId } from './weapons';

export interface AiState {
  /** Direction of circling: 1 or -1. */
  side: number;
  /** Time spent walking against an obstacle, and time left to back off. */
  stuck: number;
  reverse: number;
  sideTimer: number;
  /** Pause between shots, so that weapons are not fired all at once. */
  hold: number;
  thinkTimer: number;
  canSee: boolean;
  /** Slowly changing aiming error in metres. */
  error: Vec3;
}

export interface AiOrders {
  controls: MechControls;
  aim: Vec3;
  fire: WeaponId | null;
}

export const createAi = (random: () => number): AiState => ({
  side: random() < 0.5 ? -1 : 1,
  stuck: 0,
  reverse: 0,
  sideTimer: 6 + random() * 6,
  hold: 1.5 + random() * 1.5,
  thinkTimer: 0,
  canSee: false,
  error: { x: 0, y: 0, z: 0 },
});

const EDGE = 335;
const clamp1 = (v: number) => Math.max(-1, Math.min(1, v));

/** Whether a mech can walk straight ahead for the given distance. */
export function pathClear(x: number, z: number, angle: number, length: number, terrain: Terrain): boolean {
  let h = terrain.height(x, z);
  for (let d = 3; d <= length; d += 3) {
    const nx = x - Math.sin(angle) * d;
    const nz = z - Math.cos(angle) * d;
    if (Math.abs(nx) > EDGE || Math.abs(nz) > EDGE) return false;
    const next = terrain.height(nx, nz);
    if (Math.abs(next - h) / 3 > MECH.maxSlope * 0.75) return false;
    h = next;
  }
  return true;
}

function steer(wanted: number, side: number, u: Unit, terrain: Terrain): number {
  for (const turn of [0, 0.5, -0.5, 1, -1, 1.6, -1.6, 2.3, -2.3]) {
    const angle = wanted + turn * side;
    if (pathClear(u.mech.x, u.mech.z, angle, 18, terrain)) return angle;
  }
  return wanted + Math.PI;
}

export function think(
  u: Unit, target: Unit, ai: AiState, terrain: Terrain,
  random: () => number, canSee: () => boolean, dt: number,
): AiOrders {
  const m = u.mech;
  const t = target.mech;
  const distance = distance2d(m, t);
  const bearing = Math.atan2(m.x - t.x, m.z - t.z);

  ai.hold -= dt;
  ai.sideTimer -= dt;
  ai.thinkTimer -= dt;
  if (ai.sideTimer <= 0) {
    ai.side = -ai.side;
    ai.sideTimer = 6 + random() * 8;
  }
  if (ai.thinkTimer <= 0) {
    ai.thinkTimer = 0.25;
    ai.canSee = canSee();
    // Harder to hit from afar and when the target moves fast.
    const size = 0.8 + distance * 0.018 + Math.abs(t.speed) * 0.12;
    const drift = (v: number) => v * 0.6 + (random() * 2 - 1) * size * 0.8;
    ai.error = { x: drift(ai.error.x), y: drift(ai.error.y), z: drift(ai.error.z) };
  }

  // Close in, then circle at medium range; walk straight on while there is no line of fire.
  let offset = 0;
  if (ai.canSee) offset = distance > 115 ? 0.25 : distance > 55 ? 1.35 : 2.2;
  const course = steer(bearing + offset * ai.side, ai.side, u, terrain);
  const off = wrapAngle(course - m.heading);
  let throttle = Math.abs(off) > 1.2 ? 0.25 : 0.8;

  ai.stuck = Math.abs(m.speed) < 0.4 ? ai.stuck + dt : 0;
  if (ai.stuck > 1.5 && ai.reverse <= 0) {
    ai.reverse = 1.8;
    ai.stuck = 0;
    ai.side = -ai.side;
  }
  if (ai.reverse > 0) {
    ai.reverse -= dt;
    throttle = -0.8;
  }

  // Lead the target for the cannon, the weapon that needs it most.
  const lead = ai.canSee ? distance / WEAPONS.cannon.speed : 0;
  const readyCannon = u.cooldowns.cannon <= 0.4;
  const ahead = readyCannon ? lead * t.speed : 0;
  const aim: Vec3 = {
    x: t.x - Math.sin(t.heading) * ahead + ai.error.x,
    y: t.y + 5.5 + ai.error.y,
    z: t.z - Math.cos(t.heading) * ahead + ai.error.z,
  };
  const yawError = wrapAngle(Math.atan2(m.x - aim.x, m.z - aim.z) - m.heading - m.torsoYaw);
  const pitchError = Math.atan2(aim.y - (m.y + 6.4), distance) - m.torsoPitch;

  let fire: WeaponId | null = null;
  const aligned = Math.abs(yawError) < 0.07 && Math.abs(pitchError) < 0.07;
  if (ai.hold <= 0 && ai.canSee && aligned && distance < 190 && u.heat < 70) {
    fire = u.cooldowns.cannon <= 0 ? 'cannon' : u.cooldowns.laser <= 0 ? 'laser' : null;
    if (fire) ai.hold = 1.2 + random() * 1.2;
  }

  return {
    controls: {
      ...NO_CONTROLS,
      throttle,
      turn: clamp1(-off * 2.5),
      torsoYaw: clamp1(-yawError * 6),
      torsoPitch: clamp1(pitchError * 6),
    },
    aim,
    fire,
  };
}
