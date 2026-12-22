import { EYE_HEIGHT, HIP_HEIGHT, type MechState } from './mech';
import type { Terrain } from './terrain';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export type CameraMode = 'chase' | 'cockpit';

export interface CameraPose extends Vec3 {
  yaw: number;
  pitch: number;
}

/** Hit volume of a mech: an upright cylinder standing on the ground. */
export const MECH_RADIUS = 2.3;
export const MECH_HEIGHT = 9.3;

export const distance2d = (a: { x: number; z: number }, b: { x: number; z: number }) =>
  Math.hypot(a.x - b.x, a.z - b.z);

export function wrapAngle(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

export function direction(yaw: number, pitch: number): Vec3 {
  const c = Math.cos(pitch);
  return { x: -Math.sin(yaw) * c, y: Math.sin(pitch), z: -Math.cos(yaw) * c };
}

export function along(o: Vec3, d: Vec3, t: number): Vec3 {
  return { x: o.x + d.x * t, y: o.y + d.y * t, z: o.z + d.z * t };
}

export function towards(from: Vec3, to: Vec3): { dir: Vec3; distance: number } {
  const x = to.x - from.x;
  const y = to.y - from.y;
  const z = to.z - from.z;
  const distance = Math.hypot(x, y, z) || 1e-6;
  return { dir: { x: x / distance, y: y / distance, z: z / distance }, distance };
}

/** Where the player looks from. Shared by rendering and aiming so that shots meet the reticle. */
export function cameraPose(m: MechState, mode: CameraMode, terrain: Terrain): CameraPose {
  const yaw = m.heading + m.torsoYaw;
  const pitch = m.torsoPitch;
  const eye = m.y + EYE_HEIGHT;
  if (mode === 'cockpit') {
    return { x: m.x - Math.sin(yaw) * 1.8, y: eye, z: m.z - Math.cos(yaw) * 1.8, yaw, pitch };
  }
  const back = 17 * Math.cos(pitch);
  const x = m.x + Math.sin(yaw) * back + Math.cos(yaw) * 3.5;
  const z = m.z + Math.cos(yaw) * back - Math.sin(yaw) * 3.5;
  const y = eye + 3 - Math.sin(pitch) * 17;
  return { x, y: Math.max(y, terrain.height(x, z) + 1.5), z, yaw, pitch };
}

/** World position of a point given in torso space (origin at the hips, -Z forward). */
export function torsoPoint(m: MechState, local: Vec3): Vec3 {
  const cp = Math.cos(m.torsoPitch);
  const sp = Math.sin(m.torsoPitch);
  const yaw = m.heading + m.torsoYaw;
  const y = local.y * cp - local.z * sp;
  const z = local.y * sp + local.z * cp;
  return {
    x: m.x + local.x * Math.cos(yaw) + z * Math.sin(yaw),
    y: m.y + HIP_HEIGHT - 0.2 + y,
    z: m.z - local.x * Math.sin(yaw) + z * Math.cos(yaw),
  };
}

/** Distance along a ray to a mech's hit cylinder, or null. `d` must be a unit vector. */
export function rayMech(o: Vec3, d: Vec3, max: number, m: MechState, pad = 0): number | null {
  const r = MECH_RADIUS + pad;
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
  const top = m.y + MECH_HEIGHT + pad;
  if (Math.abs(d.y) < 1e-9) {
    if (o.y < bottom || o.y > top) return null;
  } else {
    const t1 = (bottom - o.y) / d.y;
    const t2 = (top - o.y) / d.y;
    near = Math.max(near, Math.min(t1, t2));
    far = Math.min(far, Math.max(t1, t2));
  }
  return near <= far ? near : null;
}

/** Distance along a ray to the ground, or null when it stays above it. */
export function rayTerrain(o: Vec3, d: Vec3, max: number, terrain: Terrain): number | null {
  const step = 2;
  const above = (t: number) => o.y + d.y * t - terrain.height(o.x + d.x * t, o.z + d.z * t);
  for (let t = step; t < max + step; t += step) {
    const end = Math.min(t, max);
    if (above(end) >= 0) continue;
    let lo = Math.max(0, t - step);
    let hi = end;
    for (let i = 0; i < 8; i++) {
      const mid = (lo + hi) / 2;
      if (above(mid) < 0) hi = mid;
      else lo = mid;
    }
    return hi;
  }
  return null;
}
