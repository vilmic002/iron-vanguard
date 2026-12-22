export interface Vec2 {
  x: number;
  z: number;
}
export interface Vec3 extends Vec2 {
  y: number;
}

export const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
export const approach = (v: number, target: number, step: number) =>
  v < target ? Math.min(target, v + step) : Math.max(target, v - step);
export const distance2d = (a: Vec2, b: Vec2) => Math.hypot(a.x - b.x, a.z - b.z);
export const wrapAngle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
/** Heading (0 = -Z, positive = left) from one point to another. */
export const bearing = (from: Vec2, to: Vec2) => Math.atan2(from.x - to.x, from.z - to.z);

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

export type Random = () => number;
export function createRandom(seed: number): Random {
  let s = (Math.abs(Math.floor(seed)) % 2147483646) + 1;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}
