import { type Arena, type Building } from './arena';
import { clamp, towards, type Vec3 } from './vec';

/** Things that only carry or move something; nobody is ever sent against them. */
const FIXED: ReadonlySet<Building['kind']> = new Set(['deck', 'plate', 'block', 'valve', 'relay', 'lift', 'floe']);
const REACH = 1100;
/** How far beside a building one may aim, in radians */
const BESIDE = 0.045;

/** Whether a building can be marked and attacked: neither one's own nor a part of the ground. */
export const standsThere = (b: Building): boolean => !b.dead && !b.open && !b.bridge && b.team !== 0 && !FIXED.has(b.kind);

/** The building that somebody looks at, through leaves too, or the one right beside that line. `exact` tells whether it is under the reticle itself. */
export function lookedAt(arena: Arena, eye: Vec3, look: Vec3): { building: Building; exact: boolean } | null {
  const hit = arena.ray(eye, look, REACH)?.building;
  if (hit && standsThere(hit)) return { building: hit, exact: true };
  const near = arena.buildings.filter(standsThere)
    .map((b) => {
      const { dir, distance } = towards(eye, { x: b.x, y: b.y + b.h * 0.6, z: b.z });
      const off = Math.acos(clamp(dir.x * look.x + dir.y * look.y + dir.z * look.z, -1, 1)) - Math.atan2(Math.min(b.w, b.d) / 2, distance);
      return { b, dir, distance, off };
    })
    .filter(({ off, distance }) => off < BESIDE && distance < REACH)
    .sort((p, q) => p.off - q.off)
    .find(({ b, dir, distance }) => (arena.ray(eye, dir, distance)?.building ?? b) === b && arena.ray(eye, dir, distance - Math.hypot(b.w, b.d) / 2 - 1) === null);
  return near ? { building: near.b, exact: false } : null;
}
