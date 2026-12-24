import { clamp, type Vec2 } from './vec';

/** Something built or broken into the land that noise alone does not make: a chasm, or halls inside a mountain. */
export interface Works {
  /** Changes the height of the land; runs after flats and roads. */
  shape?(x: number, z: number, h: number): number;
  /** Holes in the ground from which yellow steam rises */
  vents?: readonly (Vec2 & { radius: number })[];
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

/** Rooms from a drawn map: each letter is a square of `cell` metres, and squares with the same letter grow together. The first row lies in the north. */
export function drawn(map: readonly string[], west: number, north: number, cell: number, kinds: Record<string, Pick<Room, 'floor' | 'roof' | 'fall'>>): Room[] {
  const rooms: Room[] = [];
  const done = map.map((row) => [...row].map((c) => !kinds[c]));
  map.forEach((row, j) => {
    for (let i = 0; i < row.length; i++) {
      if (done[j]![i]) continue;
      const c = row[i]!;
      let [w, h] = [1, 1];
      while (row[i + w] === c && !done[j]![i + w]) w++;
      while (map[j + h]?.slice(i, i + w) === c.repeat(w) && !done[j + h]!.slice(i, i + w).some(Boolean)) h++;
      for (let k = j; k < j + h; k++) done[k]!.fill(true, i, i + w);
      rooms.push({ west: west + i * cell, east: west + (i + w) * cell, north: north + j * cell, south: north + (j + h) * cell, ...kinds[c]! });
    }
  });
  return rooms;
}
