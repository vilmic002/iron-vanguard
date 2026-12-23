import { BufferAttribute, BufferGeometry, Color, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial } from 'three';
import type { Arena } from '../sim/arena';
import { smoothstep } from '../sim/terrain';
import { roofOf } from '../sim/works';
import { roughLight } from './Ground';
import { ShapeBuilder } from './shapes';
import type { Surface } from './textures';

type P = readonly [number, number, number];

/** Collects quads with colours at their corners. */
class Sheet {
  private readonly position: number[] = [];
  private readonly normal: number[] = [];
  private readonly color: number[] = [];
  private readonly uv: number[] = [];

  /** Corners go round counterclockwise as seen from the front; texture coordinates follow from the place. */
  quad(corners: readonly [P, P, P, P], n: P, tones: readonly [number, number, number, number], tint: P = [1, 1, 1], tile = 14): void {
    for (const i of [0, 1, 2, 0, 2, 3]) {
      const p = corners[i]!;
      this.position.push(...p);
      this.normal.push(...n);
      this.color.push(tint[0] * tones[i]!, tint[1] * tones[i]!, tint[2] * tones[i]!);
      this.uv.push((Math.abs(n[0]) > 0.5 ? p[2] : p[0]) / tile, (Math.abs(n[1]) > 0.5 ? p[2] : p[1]) / tile);
    }
  }

  build(): BufferGeometry {
    const g = new BufferGeometry();
    for (const [name, list, size] of [['position', this.position, 3], ['normal', this.normal, 3], ['color', this.color, 3], ['uv', this.uv, 2]] as const) g.setAttribute(name, new BufferAttribute(new Float32Array(list), size));
    return g;
  }
}

/** Distance between two rows of lamps, and how far their light reaches along the floor */
const ROWS = 24;
const lamp = (z: number) => 0.5 + 0.5 * Math.cos((z / ROWS) * Math.PI * 2);

/** Floors, walls and ceilings of the rooms under the ground, and the land that covers them. The light of the lamps is painted on. */
export class Interior {
  readonly group = new Group();
  /** Lamps of the ceiling, and red ones along the floor that stay on without power */
  private readonly lamps = new MeshBasicMaterial({ vertexColors: true });
  private readonly alarms = new MeshBasicMaterial({ vertexColors: true });
  private readonly shell: Mesh;

  constructor(arena: Arena, metal: Surface, rock: Surface) {
    const { terrain } = arena;
    const { cells } = terrain;
    const inside = new Sheet();
    const outside = new Sheet();
    const lights = new Sheet();
    const red = new Sheet();
    const step = terrain.size / cells;
    const frame = new ShapeBuilder(8);
    const [STEEL, PALE] = [0x4a5257, 0x6e777c];
    for (const r of terrain.works!.rooms) {
      // Beams under the ceiling, between the rows of lamps; big halls have deeper ones
      const [w, big] = [r.east - r.west, r.roof - r.floor > 40];
      const x = (r.east + r.west) / 2;
      if (r.south - r.north > ROWS) for (let z = Math.ceil((r.north + 6) / ROWS) * ROWS - ROWS / 2; z < r.south - 2; z += ROWS) if (z > r.north + 2) frame.box(w, big ? 3 : 1.4, big ? 1.8 : 1.4, [x, roofOf(r, z) - (big ? 1.5 : 0.7), z], { color: STEEL, bevel: 0 });
      if (big) for (const s of [-1, 1]) frame.cylinder(1.1, r.south - r.north, [x + s * w * 0.32, r.roof - 4.4, (r.south + r.north) / 2], { color: 0x7a6248, sides: 10, rot: [Math.PI / 2, 0, 0] });
    }
    for (let j = 0; j < cells; j++) {
      for (let i = 0; i < cells; i++) {
        const [x0, z0] = [terrain.coord(i), terrain.coord(j)];
        const [x, z] = [x0 + step / 2, z0 + step / 2];
        const room = terrain.room(x, z);
        if (!room) continue;
        const [x1, z1] = [x0 + step, z0 + step];
        const roof = (b: number) => roofOf(room, b);
        const floor = (a: number, b: number) => terrain.height(a, b);
        // Corners lie in the shade, the middle below the lamps.
        const near = (a: number, b: number) => 0.62 + 0.38 * smoothstep(0, 16, Math.min(a - room.west, room.east - a, ...(room.north < b - 90 || room.south > b + 90 ? [] : [b - room.north + 8, room.south - b + 8])));
        const shine = (a: number, b: number) => near(a, b) * (0.62 + 0.42 * lamp(b));
        const lane = terrain.biome === 'arctic' && Math.abs(x) < 13 && z > -396 ? 0.86 : 1;
        const y = 0.06;
        inside.quad([[x0, floor(x0, z1) + y, z1], [x1, floor(x1, z1) + y, z1], [x1, floor(x1, z0) + y, z0], [x0, floor(x0, z0) + y, z0]], [0, 1, 0], [shine(x0, z1), shine(x1, z1), shine(x1, z0), shine(x0, z0)], [0.46 * lane, 0.49 * lane, 0.5 * lane], 18);
        inside.quad([[x0, roof(z0), z0], [x1, roof(z0), z0], [x1, roof(z1), z1], [x0, roof(z1), z1]], [0, -1, 0], [0.5, 0.5, 0.5, 0.5], [0.55, 0.58, 0.62]);
        const cover = (a: number, b: number) => Math.max(roofOf(room, b) + 2, terrain.surface(a, b));
        outside.quad([[x0, cover(x + (x0 - x) * 0.999, z + (z1 - z) * 0.999), z1], [x1, cover(x + (x1 - x) * 0.999, z + (z1 - z) * 0.999), z1], [x1, cover(x + (x1 - x) * 0.999, z + (z0 - z) * 0.999), z0], [x0, cover(x + (x0 - x) * 0.999, z + (z0 - z) * 0.999), z0]], [0, 1, 0], [1, 1, 1, 1]);
        // Rows of lamps across the ceiling
        if (Math.floor((z0 + 0.01) / step) % (ROWS / step) === 0 && x0 >= room.west + step - 0.1 && x1 <= room.east - step + 0.1 && Math.floor((x0 + 0.01) / step) % 3 !== 0) {
          const h = roof(z) - 0.5;
          lights.quad([[x0, h, z - 0.7], [x1, h, z - 0.7], [x1, h, z + 0.7], [x0, h, z + 0.7]], [0, -1, 0], [1, 1, 1, 1], [0.8, 0.93, 1]);
        }
        for (const [a, b, c, d, nx, nz] of [[x0, z1, x0, z0, 1, 0], [x1, z0, x1, z1, -1, 0], [x0, z0, x1, z0, 0, 1], [x1, z1, x0, z1, 0, -1]] as const) {
          const [ox, oz] = [x - nx * step, z - nz * step];
          const next = terrain.room(ox, oz);
          const wall = (from: number, to: number, from2: number, to2: number) => {
            // In bands, so that the foot is dark and the light falls on the middle
            const bands = [0, 0.09, 0.34, 0.75, 1];
            for (let k = 0; k < bands.length - 1; k++) {
              const [p, q] = [bands[k]!, bands[k + 1]!];
              const tone = (s: number, along: number) => (s < 0.05 ? 0.5 : s > 0.9 ? 0.55 : 0.82) * (0.68 + 0.36 * lamp(along));
              inside.quad([[a, from + (to - from) * p, b], [c, from2 + (to2 - from2) * p, d], [c, from2 + (to2 - from2) * q, d], [a, from + (to - from) * q, b]], [nx, 0, nz], [tone(p, b), tone(p, d), tone(q, d), tone(q, b)], k === 0 ? [0.36, 0.37, 0.38] : k === 1 ? [0.62, 0.68, 0.7] : [0.78, 0.83, 0.86]);
            }
          };
          if (next) {
            const [r, s] = [roofOf(next, b), roofOf(next, d)];
            // The other side of the opening has the piece of wall if its ceiling is higher.
            if (roof(b) > r + 0.1 || roof(d) > s + 0.1) wall(r, roof(b), s, roof(d));
          } else if (terrain.solid(ox, oz)) {
            wall(floor(a, b), roof(b), floor(c, d), roof(d));
            // Ribs, so that the walls do not look like paper
            if (Math.floor((nx ? z0 : x0 + 3000.01) / step) % 4 === 0) {
              const [low, high] = [floor((a + c) / 2, (b + d) / 2), roof((b + d) / 2)];
              frame.box(nx ? 1.5 : 1.8, high - low, nz ? 1.5 : 1.8, [(a + c) / 2 + nx * 0.6, (low + high) / 2, (b + d) / 2 + nz * 0.6], { color: PALE, bevel: 0 })
                .box(nx ? 2 : 2.6, 3, nz ? 2 : 2.6, [(a + c) / 2 + nx * 0.8, low + 1.5, (b + d) / 2 + nz * 0.8], { color: STEEL, bevel: 0 });
            }
            if (Math.floor((x0 + z0 + 6000.01) / step) % 3 === 0) {
              const [e, f, g, h] = [a + nx * 0.15, b + nz * 0.15, c + nx * 0.15, d + nz * 0.15];
              const [l, m] = [floor(a, b) + 3.1, floor(c, d) + 3.1];
              red.quad([[e, l, f], [g, m, h], [g, m + 0.35, h], [e, l + 0.35, f]], [nx, 0, nz], [1, 1, 1, 1], [1, 0.12, 0.05]);
            }
          } else {
            // The way in: rock above the opening, seen from outside
            const top = (p: number, q: number) => terrain.surface(p + nx * 0.01, q + nz * 0.01);
            outside.quad([[c, roof(d), d], [a, roof(b), b], [a, top(a + (c - a) * 0.01, b + (d - b) * 0.01), b], [c, top(c - (c - a) * 0.01, d - (d - b) * 0.01), d]], [-nx, 0, -nz], [0.8, 0.8, 1, 1]);
          }
        }
      }
    }
    const lining = new MeshStandardMaterial({ map: metal.map, normalMap: metal.normal, vertexColors: true, roughness: 0.82, metalness: 0.1 });
    const stone = new MeshStandardMaterial({ map: rock.map, normalMap: rock.normal, vertexColors: true, roughness: 1 });
    for (const m of [lining, stone]) m.onBeforeCompile = roughLight;
    this.shell = new Mesh(inside.build(), lining);
    const cover = new Mesh(outside.build(), stone);
    const beams = new Mesh(frame.build(), lining);
    beams.receiveShadow = true;
    this.shell.receiveShadow = cover.receiveShadow = true;
    this.group.add(this.shell, cover, beams, new Mesh(lights.build(), this.lamps), new Mesh(red.build(), this.alarms));
    this.light(1, 0);
  }

  /** `power` 1 is full light, 0 none; daylight falls in at the top, so the ceiling throws a shadow only as long as the sun shines. */
  light(power: number, time: number): void {
    this.lamps.color.setScalar(0.04 + 1.9 * power);
    this.alarms.color.setScalar(power > 0.5 ? 0.35 : 1.1 + 0.9 * Math.sin(time * 4));
  }

  set shades(on: boolean) {
    this.shell.castShadow = on;
  }

  /** What the thermal view turns down */
  get lights(): Color[] {
    return [this.lamps.color, this.alarms.color];
  }
}
