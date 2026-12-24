import {
  AdditiveBlending, Color, DataTexture, DynamicDrawUsage, Group, InstancedMesh, LinearFilter, MeshBasicMaterial, Object3D, PlaneGeometry, Vector3,
} from 'three';
import type { Arena, Building, BuildingKind } from '../sim/arena';
import type { Vec3 } from '../sim/vec';
import type { WeaponSpec } from '../sim/weapons';

/** Marks at once, the oldest makes room; seconds that a glowing spot takes to cool down */
const MARKS = { most: 60, glow: 24, cool: 3 } as const;
/** Walls as flat as the box that stops a shot, and up to which part of the height. Anywhere else a mark would hang in the air. */
const FLAT: Partial<Record<BuildingKind, number>> = { rampart: 0.92, bastion: 0.35, crates: 0.45, shed: 0.7, barracks: 0.66, hangar: 0.56 };

interface Mark { building: Building | null; height: number }
interface Spot extends Mark { place: Object3D; age: number; size: number }

/** A round stain with a ragged edge: `core` is how far from the middle it stays full. */
function stain(core: number, ragged: number): DataTexture {
  const n = 48;
  const data = new Uint8Array(n * n * 4);
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const [x, y] = [(i + 0.5) / n * 2 - 1, (j + 0.5) / n * 2 - 1];
      const a = Math.atan2(y, x);
      const edge = 1 - ragged * (0.5 + 0.28 * Math.sin(a * 5 + 1) + 0.22 * Math.sin(a * 11 + 4));
      const k = Math.min(1, Math.max(0, (edge - Math.hypot(x, y)) / (edge - core)));
      data.set([255, 255, 255, Math.round(255 * k * k * (3 - 2 * k))], (j * n + i) * 4);
    }
  }
  const texture = new DataTexture(data, n, n);
  texture.magFilter = texture.minFilter = LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

/** How large the black stain of a shot is, 0 for none. */
function soot(w: WeaponSpec): number {
  if (w.flow || w.melee) return 0;
  switch (w.shot) {
    case 'laser': return 0.5 + w.damage * 0.09;
    case 'shell': return 1 + w.damage * 0.12;
    case 'slug': case 'lance': return 1.6;
    case 'plasma': return 2.6;
    case 'mortar': return 4.2;
    case 'buster': return 5.5;
    case 'thermite': return 2.2;
    case 'swarm': case 'guided': return 1.3;
    case 'rocket': return 1.8;
    default: return 0;
  }
}

/** What shots leave behind on the ground and on walls. */
export class Marks {
  readonly group = new Group();
  private readonly dark: InstancedMesh;
  private readonly hot: InstancedMesh;
  private readonly marks: Mark[] = [];
  private readonly spots: Spot[] = [];
  private next = 0;
  private readonly o = new Object3D();
  private readonly normal = new Vector3();
  private readonly aim = new Vector3();
  private readonly color = new Color();

  constructor(private readonly arena: Arena) {
    const make = (most: number, material: MeshBasicMaterial) => {
      const mesh = new InstancedMesh(new PlaneGeometry(2, 2), material, most);
      mesh.instanceMatrix.setUsage(DynamicDrawUsage);
      mesh.setColorAt(0, this.color);
      mesh.count = 0;
      mesh.frustumCulled = false;
      this.group.add(mesh);
      return mesh;
    };
    const lies = { transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 };
    this.dark = make(MARKS.most, new MeshBasicMaterial({ ...lies, map: stain(0.15, 0.32), color: 0x0b0a09, opacity: 0.78 }));
    this.hot = make(MARKS.glow, new MeshBasicMaterial({ ...lies, map: stain(0, 0.1), blending: AdditiveBlending, toneMapped: false, fog: false }));
    this.dark.renderOrder = 1;
    this.hot.renderOrder = 2;
  }

  /** `size` of a stain that does not come from a shot, such as the crater of a mine */
  add(at: Vec3, w: WeaponSpec | null, building: Building | null, size = w ? soot(w) : 0): void {
    if (size <= 0) return;
    const { o, normal, arena } = this;
    if (building) {
      if (building.dead || at.y > building.y + building.h * (FLAT[building.kind] ?? 0)) return;
      const [dx, dz] = [at.x - building.x, at.z - building.z];
      const [u, v] = [dx * building.cos - dz * building.sin, dx * building.sin + dz * building.cos];
      const [a, b] = [Math.abs(u) - building.w / 2, Math.abs(v) - building.d / 2];
      if (a > b) normal.set(building.cos * Math.sign(u), 0, -building.sin * Math.sign(u));
      else normal.set(building.sin * Math.sign(v), 0, building.cos * Math.sign(v));
    } else {
      const y = arena.terrain.height(at.x, at.z);
      // Neither on water, nor on a roof or a bridge, nor in the air
      if (Math.abs(at.y - y) > 1.2 || arena.pool(at.x, at.z)) return;
      const step = 1.5;
      normal.set(arena.terrain.height(at.x - step, at.z) - arena.terrain.height(at.x + step, at.z), 2 * step, arena.terrain.height(at.x, at.z - step) - arena.terrain.height(at.x, at.z + step)).normalize();
      at = { x: at.x, y, z: at.z };
    }
    o.position.set(at.x, at.y, at.z).addScaledVector(normal, 0.1);
    o.up.set(0, Math.abs(normal.y) > 0.9 ? 0 : 1, Math.abs(normal.y) > 0.9 ? 1 : 0);
    o.lookAt(this.aim.copy(o.position).add(normal));
    o.rotateZ(Math.random() * 6.28);
    o.scale.setScalar(size * (0.85 + Math.random() * 0.3));
    o.updateMatrix();
    const mark = { building, height: building?.y ?? 0 };
    this.dark.setMatrixAt(this.next, o.matrix);
    this.dark.setColorAt(this.next, this.color.set(0xffffff));
    this.marks[this.next] = mark;
    this.next = (this.next + 1) % MARKS.most;
    this.dark.count = this.marks.length;
    this.dark.instanceMatrix.needsUpdate = true;
    if (w?.shot !== 'laser' && w?.shot !== 'thermite' && w?.shot !== 'plasma') return;
    if (this.spots.length >= MARKS.glow) this.spots.shift();
    this.spots.push({ ...mark, place: o.clone(), age: 0, size: size * 0.55 });
  }

  update(dt: number): void {
    const { o } = this;
    // Whatever a stain lies on may fall or move away.
    this.marks.forEach((m, i) => {
      if (!m.building || (!m.building.dead && m.building.y === m.height)) return;
      m.building = null;
      this.dark.setMatrixAt(i, o.matrix.makeScale(0, 0, 0));
      this.dark.instanceMatrix.needsUpdate = true;
    });
    let n = 0;
    for (let i = this.spots.length - 1; i >= 0; i--) {
      const s = this.spots[i]!;
      s.age += dt;
      if (s.age > MARKS.cool || s.building?.dead) {
        this.spots.splice(i, 1);
        continue;
      }
      // White first, then orange, then a dull red
      const k = 1 - s.age / MARKS.cool;
      s.place.scale.setScalar(s.size * (0.55 + 0.45 * k));
      s.place.updateMatrix();
      this.hot.setMatrixAt(n, s.place.matrix);
      this.hot.setColorAt(n, this.color.setRGB(2.6 * k ** 0.8, 1.5 * k ** 2.2, 0.9 * k ** 5));
      n++;
    }
    this.hot.count = n;
    if (!n) return;
    this.hot.instanceMatrix.needsUpdate = true;
    this.hot.instanceColor!.needsUpdate = true;
  }
}
