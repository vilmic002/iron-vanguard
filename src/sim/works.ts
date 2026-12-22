import { clamp, type Vec2 } from './vec';

/** Something built or broken into the land that noise alone does not make: a chasm, or halls inside a mountain. */
export interface Works {
  /** Changes the height of the land; runs after flats and roads. */
  shape?(x: number, z: number, h: number): number;
  /** Rooms under the ground; those that touch are open to each other. Their sides lie on the grid of the terrain (6 m). */
  rooms: readonly Room[];
  /** Height of the ground at the way in. Daylight fades below it. */
  mouth: number;
  /** Land that nobody may enter, such as the top of the mountain; it is left out of the path finding. */
  closed?(x: number, z: number): boolean;
}

/** A room with level sides. `floor` and `roof` are heights; `fall` is how much both of them sink from the south to the north side. */
export interface Room {
  west: number;
  east: number;
  north: number;
  south: number;
  floor: number;
  roof: number;
  fall?: number;
}

const sunk = (r: Room, z: number) => (r.fall ? r.fall * clamp((r.south - z) / (r.south - r.north), 0, 1) : 0);
export const floorOf = (r: Room, z: number) => r.floor - sunk(r, z);
export const roofOf = (r: Room, z: number) => r.roof - sunk(r, z);
export const roomAt = (rooms: readonly Room[], x: number, z: number): Room | null => rooms.find((r) => x >= r.west && x <= r.east && z >= r.north && z <= r.south) ?? null;

/** Distance from a stretch between two places, and how far along it the nearest point lies, 0..1. */
export function beside(p: Vec2, a: Vec2, b: Vec2): { distance: number; along: number } {
  const [dx, dz] = [b.x - a.x, b.z - a.z];
  const along = clamp(((p.x - a.x) * dx + (p.z - a.z) * dz) / (dx * dx + dz * dz), 0, 1);
  return { distance: Math.hypot(p.x - a.x - dx * along, p.z - a.z - dz * along), along };
}
