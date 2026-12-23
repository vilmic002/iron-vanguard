import { BufferAttribute, BufferGeometry, CanvasTexture, Color, DoubleSide, MeshStandardMaterial, SRGBColorSpace, Vector3 } from 'three';
import { roughLight } from './Ground';
import { createRandom } from '../sim/vec';

/** Quarters of the picture that all plants share. */
const BRANCH = [0, 0.5] as const;
const BARK = [0.5, 0.5] as const;
const LEAVES = [0, 0] as const;
const TWIGS = [0.5, 0] as const;
type Quarter = readonly [number, number];

/** Trunks and flat twigs merged into one geometry. Normals of twigs point away from the trunk, which makes the crown look round. */
class Plant {
  private readonly p: number[] = [];
  private readonly n: number[] = [];
  private readonly uv: number[] = [];
  private readonly c: number[] = [];
  private readonly tone = new Color();

  private vertex(at: Vector3, normal: Vector3, u: number, v: number, color: number, light: number): void {
    this.p.push(at.x, at.y, at.z);
    this.n.push(normal.x, normal.y, normal.z);
    this.uv.push(u, v);
    this.tone.set(color).multiplyScalar(light);
    this.c.push(this.tone.r, this.tone.g, this.tone.b);
  }

  /** Tapering round piece of wood. */
  limb(from: Vector3, to: Vector3, r0: number, r1: number, sides: number, color: number): this {
    const axis = to.clone().sub(from).normalize();
    const a = new Vector3(Math.abs(axis.y) > 0.9 ? 1 : 0, Math.abs(axis.y) > 0.9 ? 0 : 1, 0).cross(axis).normalize();
    const b = axis.clone().cross(a);
    const length = from.distanceTo(to);
    const ring = (i: number, end: boolean) => {
      const k = (i / sides) * Math.PI * 2;
      const normal = a.clone().multiplyScalar(Math.cos(k)).addScaledVector(b, Math.sin(k));
      return { normal, at: (end ? to : from).clone().addScaledVector(normal, end ? r1 : r0), u: BARK[0] + 0.03 + (i / sides) * 0.44, v: BARK[1] + 0.03 + (end ? Math.min(0.44, length * 0.06) : 0) };
    };
    for (let i = 0; i < sides; i++) {
      const [p, q, r, s] = [ring(i, false), ring(i + 1, false), ring(i + 1, true), ring(i, true)];
      for (const v of [p, q, r, p, r, s]) this.vertex(v.at, v.normal, v.u, v.v, color, 1);
    }
    return this;
  }

  /** Strip of twigs that starts at `from`, goes in direction `yaw` and bends down (or up). */
  twig(from: Vector3, yaw: number, length: number, width: number, rise: number, bend: number, roll: number, quarter: Quarter, light: number, heart: Vector3, parts = 2): this {
    const forward = new Vector3(Math.sin(yaw), 0, Math.cos(yaw));
    const side = new Vector3(forward.z, 0, -forward.x).multiplyScalar(Math.cos(roll)).setY(Math.sin(roll));
    const point = (k: number, s: number) => {
      const at = from.clone().addScaledVector(forward, length * k).addScaledVector(side, (width / 2) * s);
      at.y += length * (rise * k + bend * k * k);
      const normal = at.clone().sub(heart).normalize();
      normal.y += 0.55;
      return { at, normal: normal.normalize(), u: quarter[0] + 0.25 + s * 0.24, v: quarter[1] + 0.01 + k * 0.48, light: light * (0.62 + 0.38 * k) };
    };
    for (let i = 0; i < parts; i++) {
      const [p, q, r, s] = [point(i / parts, -1), point(i / parts, 1), point((i + 1) / parts, 1), point((i + 1) / parts, -1)];
      for (const v of [p, q, r, p, r, s]) this.vertex(v.at, v.normal, v.u, v.v, 0xffffff, v.light);
    }
    return this;
  }

  /** Bunch of leaves: a square around `at`, turned any way. */
  bunch(at: Vector3, size: number, random: () => number, light: number, heart: Vector3): this {
    const a = new Vector3(random() - 0.5, random() - 0.5, random() - 0.5).normalize();
    const b = new Vector3(random() - 0.5, random() - 0.5, random() - 0.5).cross(a).normalize();
    const corner = (s: number, r: number) => {
      const q = at.clone().addScaledVector(a, s * size * 0.5).addScaledVector(b, r * size * 0.5);
      const normal = q.clone().sub(heart).normalize();
      normal.y += 0.4;
      return { at: q, normal: normal.normalize(), u: LEAVES[0] + 0.25 + s * 0.24, v: LEAVES[1] + 0.25 + r * 0.24 };
    };
    const [p, q, r, s] = [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)];
    for (const v of [p, q, r, p, r, s]) this.vertex(v.at, v.normal, v.u, v.v, 0xffffff, light);
    return this;
  }

  build(): BufferGeometry {
    const g = new BufferGeometry();
    for (const [name, data, size] of [['position', this.p, 3], ['normal', this.n, 3], ['uv', this.uv, 2], ['color', this.c, 3]] as const) {
      g.setAttribute(name, new BufferAttribute(new Float32Array(data), size));
    }
    return g;
  }
}

const v = (x: number, y: number, z: number) => new Vector3(x, y, z);
const WOOD = 0x9a8878;

/** Spruce about 11 m high; `slim` from 0 (broad) to 1. The `coarse` one, for afar, has fewer and wider branches. */
export function spruce(seed: number, slim: number, coarse = false): BufferGeometry {
  const random = createRandom(seed);
  const plant = new Plant();
  const height = 11;
  plant.limb(v(0, -0.6, 0), v(0, height * 0.94, 0), 0.3, 0.05, coarse ? 3 : 5, WOOD);
  const levels = coarse ? 8 : 10;
  for (let i = 0; i < levels; i++) {
    const k = i / (levels - 1);
    const y = 1.5 + k ** 0.92 * (height - 2.3);
    const reach = (3.3 - slim * 1.1) * (1 - k) ** 0.85 + 0.55;
    const count = coarse ? 3 : i > levels - 3 ? 4 : 5;
    const turn = random() * 6.28;
    for (let j = 0; j < count; j++) {
      const length = reach * (0.8 + random() * 0.35);
      plant.twig(v(0, y + (random() - 0.5) * 0.5, 0), turn + (j / count) * 6.283 + (random() - 0.5) * 0.35, length, (length * 0.72 + 0.5) * (coarse ? 1.9 : 1), -0.12 - (1 - k) * 0.2, -0.22,
        (j % 2 ? 1 : -1) * (0.35 + random() * 0.35), BRANCH, 0.6 + k * 0.45, v(0, y - 1.6, 0), coarse ? 1 : 2);
    }
  }
  // Tip
  for (let j = 0; j < 2; j++) plant.twig(v(0, height - 1.7, 0), j * 1.57, 0.12, 1.1, 0, 17, 0, BRANCH, 1.05, v(0, height - 3, 0), 1);
  return plant.build();
}

/** Bare tree; the branches split twice, in the `coarse` one only once. */
export function snag(seed: number, height: number, color: number, coarse = false): BufferGeometry {
  const random = createRandom(seed);
  const plant = new Plant();
  const grow = (from: Vector3, direction: Vector3, length: number, radius: number, depth: number) => {
    const to = from.clone().addScaledVector(direction, length);
    plant.limb(from, to, radius, radius * 0.6, coarse ? 3 : depth === 0 ? 6 : 4, color);
    if (depth === (coarse ? 1 : 2)) return;
    const count = depth === 0 ? 4 : 2;
    for (let i = 0; i < count; i++) {
      const a = (i / count) * 6.283 + random() * 1.4;
      const next = direction.clone().multiplyScalar(0.75).add(v(Math.sin(a) * 0.75, 0.15 + random() * 0.35, Math.cos(a) * 0.75)).normalize();
      grow(from.clone().lerp(to, depth === 0 ? 0.55 + i * 0.14 : 0.98 - i * 0.35), next, length * (0.45 + random() * 0.25), radius * 0.5, depth + 1);
    }
  };
  grow(v(0, -0.5, 0), v((random() - 0.5) * 0.2, 1, (random() - 0.5) * 0.2).normalize(), height * 0.62, height * 0.032, 0);
  return plant.build();
}

/** What is left of a tree after a fire: a black trunk with stubs of branches, 9 m high. Light, because whole woods of them may stand in view. */
export function charred(seed: number): BufferGeometry {
  const random = createRandom(seed);
  const plant = new Plant();
  const SOOT = 0x25201d;
  plant.limb(v(0, -0.5, 0), v(0.15, 9, 0.1), 0.3, 0.06, 4, SOOT);
  for (let i = 0; i < 6; i++) {
    const [a, y, l] = [i * 2.4 + random(), 2.6 + i * 0.95, 1.5 - i * 0.16];
    plant.limb(v(0, y, 0), v(Math.sin(a) * l, y + 0.15 + random() * 0.5, Math.cos(a) * l), 0.07, 0.02, 3, SOOT);
  }
  return plant.build();
}

/** Broad-leaved tree about 8 m high. */
export function broadleaf(seed: number, coarse = false): BufferGeometry {
  const random = createRandom(seed);
  const plant = new Plant();
  const heart = v(0, 5.4, 0);
  plant.limb(v(0, -0.5, 0), v(0.2, 3.6, 0.1), 0.24, 0.15, coarse ? 3 : 5, WOOD);
  if (!coarse) for (let i = 0; i < 4; i++) plant.limb(v(0.2, 3 + i * 0.2, 0.1), v(Math.sin(i * 1.6) * 1.5, 5 + random(), Math.cos(i * 1.6) * 1.5), 0.12, 0.04, 4, WOOD);
  const wide = 1.9 + random() * 0.5;
  const bunches = coarse ? 11 : 34;
  for (let i = 0; i < bunches; i++) {
    const up = 1 - (2 * i + 1) / bunches;
    const flat = Math.sqrt(1 - up * up);
    const yaw = i * 2.4;
    const out = 0.75 + random() * 0.4;
    plant.bunch(v(Math.sin(yaw) * flat * wide * out, 5.4 + up * 1.7 * out, Math.cos(yaw) * flat * wide * out), (1.9 + random() * 0.9) * (coarse ? 1.55 : 1), random, 0.75 + (up + 1) * 0.4, heart);
  }
  return plant.build();
}

/** Dry shrub about 1.5 m high. */
export function shrub(seed: number): BufferGeometry {
  const random = createRandom(seed);
  const plant = new Plant();
  for (let i = 0; i < 11; i++) plant.twig(v(0, -0.1, 0), i * 0.57 + random() * 0.4, 0.8 + random() * 0.5, 1.5, 0.9 + random() * 1.3, -0.2, (random() - 0.5) * 1.2, TWIGS, 1, v(0, -0.5, 0), 1);
  return plant.build();
}

/** Column cactus with arms, about 6 m high. */
export function cactus(seed: number, coarse = false): BufferGeometry {
  const random = createRandom(seed);
  const plant = new Plant();
  const GREEN = 0x7f9a62;
  const column = (from: Vector3, to: Vector3, r: number) => {
    const end = to.clone().addScaledVector(to.clone().sub(from).normalize(), r * 0.8);
    plant.limb(from, to, r * 0.92, r, coarse ? 4 : 8, GREEN);
    if (!coarse) plant.limb(to, end, r, r * 0.25, 8, GREEN);
  };
  column(v(0, -0.4, 0), v(0, 5.4, 0), 0.42);
  const arms = 1 + Math.floor(random() * 3);
  for (let i = 0; i < arms; i++) {
    const a = i * 2.3 + random();
    const y = 2 + random() * 1.3;
    const elbow = v(Math.sin(a) * 1.25, y + 0.25, Math.cos(a) * 1.25);
    plant.limb(v(0, y, 0), elbow, 0.25, 0.29, coarse ? 3 : 7, GREEN);
    column(elbow.clone().setY(y), elbow.clone().setY(y + 1.4 + random() * 1.4), 0.29);
  }
  return plant.build();
}

function paint(snowy: boolean): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1024;
  const c = canvas.getContext('2d')!;
  const random = createRandom(12);
  const line = (x0: number, y0: number, x1: number, y1: number, w: number, color: string) => {
    c.strokeStyle = color;
    c.lineWidth = w;
    c.beginPath();
    c.moveTo(x0, y0);
    c.lineTo(x1, y1);
    c.stroke();
  };
  const inside = (x: number, y: number, draw: () => void) => {
    c.save();
    c.beginPath();
    c.rect(x + 3, y + 3, 506, 506);
    c.clip();
    c.translate(x, y);
    draw();
    c.restore();
  };
  c.lineCap = 'round';

  // Upper left: branch of a spruce, growing upwards from the middle of the lower edge
  inside(0, 0, () => {
    const needles = (x: number, y: number, angle: number, length: number) => {
      const [dx, dy] = [Math.sin(angle), -Math.cos(angle)];
      for (let s = 0; s < length; s += 2.6) {
        for (const side of [-1, 1]) {
          const a = angle + side * (0.75 + random() * 0.4);
          const l = (13 + random() * 9) * (1 - (s / length) * 0.45);
          const [px, py] = [x + dx * s, y + dy * s];
          line(px, py, px + Math.sin(a) * l, py - Math.cos(a) * l, 2.6, `hsl(${128 + random() * 34},${26 + random() * 18}%,${11 + random() * 15}%)`);
        }
      }
      line(x, y, x + dx * length, y + dy * length, 3, '#3a2c20');
    };
    const snow: [number, number, number][] = [];
    for (let i = 0; i < 19; i++) {
      const y = 500 - i * 25;
      const k = 1 - i / 19;
      for (const side of [-1, 1]) {
        const length = (40 + 205 * k ** 0.7 * Math.min(1, 0.5 + i * 0.14)) * (0.8 + random() * 0.25);
        const angle = side * (0.95 - i * 0.012 + random() * 0.15);
        needles(256, y, angle, length);
        for (let s = 0.12; s < 0.95; s += 0.1) if (random() < 0.5) snow.push([256 + Math.sin(angle) * length * s, y - Math.cos(angle) * length * s, 5 + random() * 8]);
      }
    }
    needles(256, 505, 0, 495);
    if (!snowy) return;
    for (const [x, y, r] of snow) {
      const shade = 205 + random() * 45;
      c.fillStyle = `rgba(${shade - 8},${shade - 2},${shade + 5},${0.75 + random() * 0.25})`;
      for (let i = 0; i < 4; i++) {
        c.beginPath();
        c.ellipse(x + (random() - 0.5) * r * 2.2, y + (random() - 0.5) * r * 1.6, r * (0.5 + random() * 0.6), r * (0.35 + random() * 0.4), random() * 3, 0, 7);
        c.fill();
      }
    }
  });

  // Upper right: bark
  c.fillStyle = '#8a7a6a';
  c.fillRect(512, 0, 512, 512);
  for (let i = 0; i < 900; i++) {
    const [x, y] = [516 + random() * 504, random() * 500];
    line(x, y, x + (random() - 0.5) * 8, Math.min(508, y + 20 + random() * 60), 1 + random() * 5, `hsla(26,${10 + random() * 14}%,${18 + random() * 48}%,.55)`);
  }

  // Lower left: leaves
  inside(0, 512, () => {
    for (let i = 0; i < 9; i++) line(256, 505, 256 + (random() - 0.5) * 400, 60 + random() * 300, 4, '#3b2f22');
    for (let i = 0; i < 1000; i++) {
      const a = random() * 6.28;
      const r = Math.sqrt(random()) * (200 + 40 * Math.sin(a * 5));
      const [x, y] = [256 + Math.cos(a) * r, 256 + Math.sin(a) * r];
      c.fillStyle = `hsl(${68 + random() * 38},${22 + random() * 22}%,${13 + random() * 22}%)`;
      c.beginPath();
      c.ellipse(x, y, 13 + random() * 6, 6 + random() * 4, random() * 6.28, 0, 7);
      c.fill();
    }
  });

  // Lower right: dry twigs
  inside(512, 512, () => {
    const grow = (x: number, y: number, a: number, l: number, w: number, depth: number) => {
      const [x1, y1] = [x + Math.sin(a) * l, y - Math.cos(a) * l];
      line(x, y, x1, y1, w, `hsl(${32 + random() * 14},${26 + random() * 16}%,${26 + random() * 26}%)`);
      if (depth === 0) {
        for (let i = 0; i < 4; i++) {
          c.fillStyle = `hsl(${44 + random() * 22},${26 + random() * 14}%,${28 + random() * 22}%)`;
          c.beginPath();
          c.ellipse(x1 + (random() - 0.5) * 26, y1 + (random() - 0.5) * 26, 8, 4, random() * 3, 0, 7);
          c.fill();
        }
        return;
      }
      for (let i = 0; i < 3; i++) grow(x1, y1, a + (random() - 0.5) * 1.5, l * (0.62 + random() * 0.25), Math.max(3, w * 0.7), depth - 1);
    };
    for (let i = 0; i < 7; i++) grow(256, 506, (i - 3) * 0.24, 95 + random() * 45, 8, 4);
  });
  return canvas;
}

const materials = new Map<boolean, MeshStandardMaterial>();
/** Material of all plants, with snow on the branches or without. */
export function plantMaterial(snowy: boolean): MeshStandardMaterial {
  const known = materials.get(snowy);
  if (known) return known;
  const map = new CanvasTexture(paint(snowy));
  map.colorSpace = SRGBColorSpace;
  map.anisotropy = 4;
  const m = new MeshStandardMaterial({ map, vertexColors: true, roughness: 0.95, alphaTest: 0.4, side: DoubleSide });
  m.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader
      // Both sides of a twig are lit alike, by the normal of the whole crown.
      .replace('#include <normal_fragment_begin>', 'float faceDirection = 1.0;\nvec3 normal = normalize(vNormal);\nvec3 nonPerturbedNormal = normal;')
      // Small pictures of the texture lose their gaps' sharpness; without this, distant crowns would dissolve.
      .replace('#include <alphatest_fragment>', `
        vec2 texel = vMapUv * 1024.0;
        float level = max(0.0, 0.5 * log2(max(dot(dFdx(texel), dFdx(texel)), dot(dFdy(texel), dFdy(texel)))));
        diffuseColor.a *= 1.0 + level * 0.3;
        if (diffuseColor.a < alphaTest) discard;
        diffuseColor.a = 1.0;`);
    roughLight(shader);
  };
  materials.set(snowy, m);
  return m;
}
