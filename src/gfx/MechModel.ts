import {
  BoxGeometry, BufferAttribute, BufferGeometry, Color, CylinderGeometry, Group, Mesh, MeshStandardMaterial,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { HIP_HEIGHT, STRIDE, type MechState } from '../sim/mech';

const THIGH = 2.5;

type Vec = readonly [number, number, number];

function paint(g: BufferGeometry, color: number): BufferGeometry {
  const c = new Color(color);
  const count = g.getAttribute('position').count;
  const data = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) data.set([c.r, c.g, c.b], i * 3);
  g.setAttribute('color', new BufferAttribute(data, 3));
  return g;
}

function box(size: Vec, at: Vec, color: number, tilt = 0): BufferGeometry {
  return paint(new BoxGeometry(...size).rotateX(tilt).translate(...at), color);
}

/** Cylinder along the Z axis, for barrels. */
function barrel(radius: number, length: number, at: Vec, color: number): BufferGeometry {
  return paint(new CylinderGeometry(radius, radius, length, 10).rotateX(Math.PI / 2).translate(...at), color);
}

/** Cylinder along the X axis, for joints. */
function joint(radius: number, width: number, at: Vec, color: number): BufferGeometry {
  return paint(new CylinderGeometry(radius, radius, width, 10).rotateZ(Math.PI / 2).translate(...at), color);
}

const DARK = 0x2b2d30;
const STEEL = 0x5a5e63;
const GLASS = 0xffa63d;

/** One merged geometry per moving part keeps a mech at six draw calls. */
function buildParts(armor: number, trim: number) {
  const merge = (list: BufferGeometry[]) => mergeGeometries(list);
  return {
    hips: merge([
      box([2.2, 0.9, 1.6], [0, 0, 0], DARK),
      box([0.9, 1.1, 1.9], [0, -0.1, 0], armor),
      joint(0.6, 3.6, [0, -0.1, 0], STEEL),
    ]),
    thigh: merge([
      box([0.8, 2.7, 1.0], [0, -THIGH / 2, 0], armor),
      box([0.86, 1.2, 0.3], [0, -1.0, -0.55], trim),
      joint(0.55, 1.05, [0, -THIGH, 0], STEEL),
    ]),
    shin: merge([
      box([1.0, 2.3, 1.1], [0, -1.15, 0], armor),
      box([0.7, 1.5, 0.3], [0, -1.0, -0.65], DARK),
      box([1.4, 0.45, 2.5], [0, -2.45, -0.25], DARK),
      box([1.2, 0.5, 0.8], [0, -2.2, -1.0], armor, 0.35),
    ]),
    torso: merge([
      box([1.6, 0.7, 1.6], [0, 0.6, 0], DARK),
      box([3.0, 1.7, 2.6], [0, 1.8, 0], armor),
      box([2.4, 0.7, 2.0], [0, 2.9, 0.2], armor),
      box([1.2, 0.9, 0.9], [0, 2.5, -1.6], armor, 0.25),
      box([0.95, 0.4, 0.2], [0, 2.7, -2.08], GLASS, 0.25),
      box([1.0, 1.5, 0.5], [-0.8, 1.9, 1.5], DARK),
      box([1.0, 1.5, 0.5], [0.8, 1.9, 1.5], DARK),
      // Shoulders and missile racks
      box([1.1, 1.3, 1.9], [-2.1, 2.5, 0], trim),
      box([1.1, 1.3, 1.9], [2.1, 2.5, 0], trim),
      box([1.2, 0.8, 1.6], [-1.6, 3.6, 0.1], STEEL),
      box([1.0, 0.6, 0.1], [-1.6, 3.6, -0.72], DARK),
      // Arms with cannons
      box([0.8, 1.1, 2.6], [-2.35, 1.2, -0.7], armor),
      box([0.8, 1.1, 2.6], [2.35, 1.2, -0.7], armor),
      barrel(0.24, 2.2, [-2.35, 1.2, -2.8], DARK),
      barrel(0.15, 1.8, [2.18, 1.35, -2.6], DARK),
      barrel(0.15, 1.8, [2.52, 1.05, -2.6], DARK),
    ]),
  };
}

type Parts = ReturnType<typeof buildParts>;
const cache = new Map<string, Parts>();
const material = new MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0.35, flatShading: true });

const wreckMaterial = new MeshStandardMaterial({ color: 0x3a3430, vertexColors: true, roughness: 1, flatShading: true });

export class MechModel {
  readonly root = new Group();
  private readonly hips: Mesh;
  private readonly torso: Mesh;
  private readonly legs: { thigh: Mesh; shin: Mesh; offset: number }[];

  constructor(armor: number, trim: number) {
    const key = `${armor}/${trim}`;
    const parts = cache.get(key) ?? buildParts(armor, trim);
    cache.set(key, parts);
    const mesh = (geometry: BufferGeometry) => {
      const m = new Mesh(geometry, material);
      m.castShadow = true;
      m.receiveShadow = true;
      return m;
    };
    this.hips = mesh(parts.hips);
    this.torso = mesh(parts.torso);
    this.hips.add(this.torso);
    this.root.add(this.hips);
    this.legs = [-1, 1].map((side) => {
      const thigh = mesh(parts.thigh);
      const shin = mesh(parts.shin);
      thigh.position.set(side * 1.45, 0, 0);
      shin.position.y = -THIGH;
      thigh.add(shin);
      this.hips.add(thigh);
      return { thigh, shin, offset: side > 0 ? Math.PI : 0 };
    });
  }

  /** `deadFor` is the time since destruction in seconds, or null for a working mech. */
  update(s: MechState, deadFor: number | null = null): void {
    this.root.position.set(s.x, s.y, s.z);
    this.root.rotation.y = s.heading;
    this.torso.rotation.set(s.torsoPitch, s.torsoYaw, 0, 'YXZ');

    if (deadFor !== null) {
      const fall = Math.min(1, deadFor / 1.3) ** 2;
      this.root.rotation.order = 'YXZ';
      this.root.rotation.x = fall * 1.45;
      this.root.position.y += fall * 1.2;
      if (deadFor > 0.1) this.root.traverse((o) => { if (o instanceof Mesh) o.material = wreckMaterial; });
    }

    const stride = Math.min(1, Math.abs(s.speed) / 4);
    const phase = (s.walked / STRIDE) * Math.PI * 2;
    this.hips.position.y = HIP_HEIGHT - 0.18 - stride * 0.22 * (1 - Math.abs(Math.sin(phase)));
    for (const { thigh, shin, offset } of this.legs) {
      const p = phase + offset;
      const lift = Math.max(0, Math.cos(p));
      // Knees stay slightly bent; positive X rotation swings the leg forward.
      thigh.rotation.x = 0.2 + stride * (Math.sin(p) * 0.45 + lift * 0.25);
      shin.rotation.x = -0.2 * 2 - stride * lift * 0.7;
    }
  }
}
