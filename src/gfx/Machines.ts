import {
  AdditiveBlending, BufferAttribute, BufferGeometry, Color, DoubleSide, Group, LineBasicMaterial, LineSegments, Mesh, MeshBasicMaterial, MeshStandardMaterial, Points,
  ShaderMaterial, Vector3, type IUniform, type Material, type Object3D,
} from 'three';
import type { Arena, Building } from '../sim/arena';
import { litSpot, SWEEP } from '../sim/sweep';
import type { Vec3 } from '../sim/vec';
import type { Effects } from './Effects';
import { WHEEL, wheels } from './giants';
import { ShapeBuilder } from './shapes';
import { armorSurface } from './textures';

/** Radians per second of the outer wheel with full power; the inner one turns the other way, and faster. */
const SPIN = { outer: 0.17, inner: -0.42 } as const;
/** Seconds from one transmission to the next, and how long its light gathers, stands and dies away */
const SHOT = { every: 5.2, charge: 1.1, stand: 0.75, fade: 0.8 } as const;
const BEAM = 1100;
const CORE = new Color(0x3ce4ff);
const EDGE = new Color(0x18ff6a);

export interface Lamp { at: readonly [number, number, number]; color: number; size: number; /** Seconds from one flash to the next; 0 shines without a break */ period?: number; phase?: number; /** Which switch turns it off */ of?: number }

const HALO_VERTEX = /* glsl */ `
attribute vec3 tint;
attribute vec4 beat;
uniform float time, height, haze, power[8];
varying vec3 vTint;
void main() {
  vec4 p = modelViewMatrix * vec4(position, 1.0);
  float far = -p.z;
  float shine = beat.y > 0.0 ? 0.12 + pow(0.5 + 0.5 * sin((time / beat.y + beat.z) * 6.2832), 9.0) : 0.8;
  int of = int(beat.w);
  float on = of == 0 ? 1.0 : of == 1 ? power[1] : of == 2 ? power[2] : of == 3 ? power[3] : of == 4 ? power[4] : of == 5 ? power[5] : of == 6 ? power[6] : power[7];
  vTint = tint * shine * on * mix(1.0, 0.35, clamp(far / haze, 0.0, 1.0));
  gl_Position = projectionMatrix * p;
  // Lamps stay a few points wide however far away they are; that is what makes a building look huge.
  gl_PointSize = clamp(beat.x * height / max(far, 1.0), 3.0, 160.0) * step(0.01, on * shine);
}`;
const HALO_FRAGMENT = /* glsl */ `
varying vec3 vTint;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  float core = smoothstep(0.3, 0.0, d);
  gl_FragColor = vec4(vTint * (core * 1.6 + pow(max(0.0, 1.0 - d), 3.0) * 0.5), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const CONE_VERTEX = /* glsl */ `
varying float vUp;
varying float vEdge;
void main() {
  vUp = uv.y;
  vec4 p = modelViewMatrix * vec4(position, 1.0);
  vEdge = abs(dot(normalize(normalMatrix * normal), normalize(p.xyz)));
  gl_Position = projectionMatrix * p;
}`;

const BEAM_VERTEX = /* glsl */ `
uniform float height;
varying float vUp;
varying float vEdge;
void main() {
  vUp = uv.y;
  vec4 axis = modelViewMatrix * vec4(0.0, position.y, 0.0, 1.0);
  // From far away it still is a few points wide.
  float r = max(1.0, 3.6 * length(axis.xyz) / height / 2.6);
  vec4 p = modelViewMatrix * vec4(position.x * r, position.y, position.z * r, 1.0);
  vEdge = abs(dot(normalize(normalMatrix * normal), normalize(p.xyz)));
  gl_Position = projectionMatrix * p;
}`;
/** A straight shaft of light: white in its heart, then blue, green at its edge */
const BEAM_FRAGMENT = /* glsl */ `
uniform float time, beam;
uniform vec3 core, rim;
varying float vUp;
varying float vEdge;
void main() {
  float run = 0.82 + 0.18 * sin((vUp * 38.0 - time * 5.0) * 6.2832);
  vec3 c = rim * pow(vEdge, 1.1) * 0.55 + core * pow(vEdge, 3.5) * 0.95 + vec3(1.0) * pow(vEdge, 16.0) * 0.35;
  // It grows up from the emitter, and high above it is lost in the clouds.
  gl_FragColor = vec4(c * run * beam * smoothstep(1.0, 0.25, vUp), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const MOTE_VERTEX = /* glsl */ `
attribute vec4 seed;
uniform float time, height, beam;
varying float vLit;
void main() {
  float up = fract(seed.x + time * (0.05 + seed.w * 0.09));
  float a = seed.y * 6.2832 + time * (0.7 + seed.w);
  vec4 p = modelViewMatrix * vec4(sin(a) * (2.0 + seed.z * 9.0), up * 190.0, cos(a) * (2.0 + seed.z * 9.0), 1.0);
  vLit = beam * (1.0 - up);
  gl_Position = projectionMatrix * p;
  gl_PointSize = clamp((1.1 + seed.w) * height / max(-p.z, 1.0), 2.0, 26.0) * step(0.02, beam);
}`;
const MOTE_FRAGMENT = /* glsl */ `
varying float vLit;
void main() {
  gl_FragColor = vec4(vec3(0.75, 1.0, 0.95) * pow(max(0.0, 1.0 - length(gl_PointCoord - 0.5) * 2.0), 1.6) * vLit * 1.4, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const WASH_VERTEX = /* glsl */ `
attribute vec2 polar;
varying vec2 vPolar;
varying float vFar;
void main() {
  vPolar = polar;
  vec4 p = modelViewMatrix * vec4(position, 1.0);
  vFar = length(p.xyz);
  gl_Position = projectionMatrix * p;
}`;
/** The light of the coils on the ground around the platform, in uneven rays */
const WASH_FRAGMENT = /* glsl */ `
uniform float time, wash, haze;
varying vec2 vPolar;
varying float vFar;
void main() {
  float a = vPolar.x, r = vPolar.y;
  float rays = 0.62 + 0.2 * sin(a * 9.0 + time * 0.9) + 0.13 * sin(a * 23.0 - time * 1.7 + r * 4.0) + 0.1 * sin(a * 41.0 + time * 2.3);
  float front = smoothstep(wash * 1.5 - 0.2, wash * 1.5 - 0.55, r - 0.2);
  gl_FragColor = vec4(vec3(0.3, 0.78, 0.7) * rays * front * wash * pow(1.0 - r, 1.7) * 0.75 * exp(-vFar / haze * 1.3), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const LIGHT_FRAGMENT = /* glsl */ `
uniform float power;
varying float vUp;
varying float vEdge;
void main() {
  gl_FragColor = vec4(vec3(1.0, 0.95, 0.78) * pow(vEdge, 1.5) * (0.03 + 0.3 * pow(vUp, 2.6)) * power, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const additive = (vertexShader: string, fragmentShader: string, uniforms: Record<string, IUniform>) =>
  new ShaderMaterial({ vertexShader, fragmentShader, uniforms, blending: AdditiveBlending, transparent: true, depthWrite: false, side: DoubleSide });

export function halos(lamps: readonly Lamp[], material: ShaderMaterial): Points {
  const g = new BufferGeometry();
  const c = new Color();
  g.setAttribute('position', new BufferAttribute(new Float32Array(lamps.flatMap((l) => [...l.at])), 3));
  g.setAttribute('tint', new BufferAttribute(new Float32Array(lamps.flatMap((l) => (c.set(l.color), [c.r, c.g, c.b]))), 3));
  g.setAttribute('beat', new BufferAttribute(new Float32Array(lamps.flatMap((l) => [l.size, l.period ?? 0, l.phase ?? 0, l.of ?? 0])), 4));
  const p = new Points(g, material);
  p.frustumCulled = false;
  p.renderOrder = 6;
  return p;
}

/** Lamps of the still parts of a building, in its own coordinates */
function lampsOf(b: Building): Lamp[] {
  const { h } = b;
  const list: Lamp[] = [];
  const round = (n: number, r: number, y: number, color: number, size: number, period: number, spread = 0) => {
    for (let i = 0; i < n; i++) list.push({ at: [Math.sin((i / n) * 6.2832 + 0.39) * r, y, Math.cos((i / n) * 6.2832 + 0.39) * r], color, size, period, phase: spread * (i / n) });
  };
  if (b.kind === 'dais') round(8, 45, h * 0.62, 0xffb060, 3, 0);
  if (b.kind === 'transmitter') {
    round(4, 9.4, h - 3.6, 0xff3018, 6, 2.4);
    round(4, 7.8, 50.8, 0xff3018, 4, 2.4, 0.5);
    round(4, 32, 11.8, 0xff3018, 3.4, 3.2, 1);
  }
  if (b.kind === 'spire') {
    list.push({ at: [2, h + 17, 1], color: 0xff3018, size: 7, period: 1.9 });
    round(8, 12.6, h * 0.895, 0xffd890, 4, 0);
  }
  if (b.kind === 'dome') list.push({ at: [0, h + 2.4, 0], color: 0xff3018, size: 5, period: 2.7 });
  if (b.kind === 'cooler') list.push({ at: [b.w * 0.475, h + 0.6, 0], color: 0xff3018, size: 4, period: 3.1 });
  if (b.kind === 'shelter') list.push({ at: [-b.w * 0.42, h + 0.9, 0], color: 0xff3018, size: 4, period: 2.3 }, { at: [b.w / 2 + 1, 4, 0], color: 0xffcf80, size: 5 }, { at: [-b.w / 2 - 1, 4, 0], color: 0xffcf80, size: 5 });
  if (b.kind === 'pylon') list.push({ at: [0, h + 0.8, 0], color: 0xff3018, size: 3.4, period: 2.9 });
  if (b.kind === 'feeder') for (const s of [-1, 1]) list.push({ at: [b.w * 0.24, h - 1.6, s * b.d * 0.25], color: 0x9dffc4, size: 9, period: 0.9, phase: s * 0.25 });
  return list;
}

/** A crooked spark between two points; it is drawn as a thin band. */
class Arc {
  private static readonly PARTS = 9;
  readonly mesh: Mesh<BufferGeometry, MeshBasicMaterial>;
  private readonly data = new Float32Array(Arc.PARTS * 18);
  private left = 0;

  constructor(private readonly width: number) {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(this.data, 3));
    this.mesh = new Mesh(g, new MeshBasicMaterial({ color: new Color(1.4, 2.6, 2), blending: AdditiveBlending, transparent: true, depthWrite: false, side: DoubleSide, fog: false }));
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  strike(from: Vector3, to: Vector3, wild: number, time = 0.09): void {
    const n = Arc.PARTS;
    const points = Array.from({ length: n + 1 }, (_, i) => {
      const k = Math.sin((i / n) * Math.PI) * wild;
      return new Vector3().lerpVectors(from, to, i / n).add(new Vector3((Math.random() - 0.5) * k, (Math.random() - 0.5) * k, (Math.random() - 0.5) * k));
    });
    const w = this.width;
    points.slice(0, n).forEach((p, i) => {
      const q = points[i + 1]!;
      this.data.set([p.x - w, p.y, p.z, p.x + w, p.y, p.z + w, q.x + w, q.y, q.z + w, p.x - w, p.y, p.z, q.x + w, q.y, q.z + w, q.x - w, q.y, q.z], i * 18);
    });
    this.mesh.geometry.getAttribute('position').needsUpdate = true;
    this.left = time;
    this.mesh.visible = true;
  }

  update(dt: number): void {
    if ((this.left -= dt) <= 0) this.mesh.visible = false;
  }
}

interface Mast {
  b: Building;
  /** All three parts */
  head: Group;
  outer: Group;
  inner: Group;
  emitter: Group;
  /** Shared by the beam, its motes and the light on the ground */
  light: { beam: IUniform<number>; wash: IUniform<number> };
  /** The glow of the emitter */
  flare: ShaderMaterial;
  rim: ShaderMaterial;
  glows: Object3D[];
  arcs: Arc[];
  power: number;
  clock: number;
  /** Seconds since it was shot down */
  fall: number | null;
}

interface Beam { b: Building; head: Group; cone: Mesh<BufferGeometry, ShaderMaterial>; pool: Mesh<BufferGeometry, MeshBasicMaterial>; power: number }

/** Everything that turns, shines and hums on the giants of Verdigris. */
export class Machines {
  readonly group = new Group();
  private readonly metal: Material;
  private readonly glow = new MeshBasicMaterial({ vertexColors: true, color: new Color(1.3, 1.3, 1.3) });
  readonly halo = additive(HALO_VERTEX, HALO_FRAGMENT, { time: { value: 0 }, height: { value: 600 }, haze: { value: 1500 }, power: { value: new Float32Array(8).fill(1) } });
  private readonly masts: Mast[] = [];
  private readonly lights: Beam[] = [];
  private readonly coils: { b: Building; arc: Arc; next: number }[] = [];
  private readonly cables: LineSegments;
  private readonly lamps: { b: Building; points: Points }[] = [];
  private time = 0;

  constructor(private readonly arena: Arena, haze: number) {
    const { map, normal } = armorSurface('plain');
    this.metal = new MeshStandardMaterial({ map, normalMap: normal, vertexColors: true, roughness: 0.74, metalness: 0.2 });
    this.halo.uniforms.haze!.value = haze;
    let model: ReturnType<typeof wheels> | null = null;
    for (const b of arena.buildings) {
      if (b.kind === 'wheel') this.masts.push(this.mast(b, (model ??= wheels())));
      if (b.kind === 'sweeper') this.lights.push(this.light(b));
      if (b.kind === 'feeder') {
        const arc = new Arc(0.14);
        this.coils.push({ b, arc, next: 0 });
        this.group.add(arc.mesh);
      }
      const lamps = lampsOf(b);
      if (!lamps.length) continue;
      const points = halos(lamps, this.halo);
      points.position.set(b.x, b.y, b.z);
      points.rotation.y = b.yaw + (b.turned ? Math.PI / 2 : 0);
      this.lamps.push({ b, points });
      this.group.add(points);
    }
    this.cables = new LineSegments(new BufferGeometry(), new LineBasicMaterial({ color: 0x20261f }));
    this.cables.frustumCulled = false;
    this.group.add(this.cables);
    this.string();
  }

  private readonly felled = new Set<number>();

  private part(parts: { metal?: BufferGeometry; glow?: BufferGeometry }, to: Object3D): void {
    if (parts.metal) {
      const mesh = new Mesh(parts.metal, this.metal);
      mesh.castShadow = mesh.receiveShadow = true;
      to.add(mesh);
    }
    if (parts.glow) to.add(new Mesh(parts.glow, this.glow));
  }

  private mast(b: Building, model: ReturnType<typeof wheels>): Mast {
    const [head, outer, inner, emitter] = [new Group(), new Group(), new Group(), new Group()];
    this.part(model.outer, outer);
    this.part(model.inner, inner);
    this.part(model.emitter, emitter);
    head.add(outer, inner, emitter);
    head.position.set(b.x, b.y - REST, b.z);
    const { time, height, haze } = this.halo.uniforms as Record<string, IUniform>;
    const own = () => {
      const m = this.halo.clone();
      Object.assign(m.uniforms, { time, height, haze });
      return m;
    };
    // A light runs along the rim, and four red ones blink against it.
    const [rim, flare] = [own(), own()];
    const on = (i: number, n: number, r: number, y: number): readonly [number, number, number] => [Math.sin((i / n) * TAU) * r, y, Math.cos((i / n) * TAU) * r];
    const lamps = halos(Array.from({ length: 36 }, (_, i): Lamp => ({ at: on(i, 36, WHEEL.radius + 1.4, 10.6), ...(i % 9 === 0 ? { color: 0xff3018, size: 6, period: 1.7 } : { color: 0xbfe8d8, size: 2.8, period: 3, phase: i / 18 }) })), rim);
    outer.add(lamps);
    const tip = halos([{ at: [0, WHEEL.tip, 0], color: 0xff3018, size: 5, period: 1.7, phase: 0.5 }], rim);
    // Seen at an angle, three circles of light one above the other melt into a ball.
    const ball = halos([{ at: [0, 17, 0], color: 0x2fb4ff, size: 46 }, { at: [0, 24, 0], color: 0x54dcff, size: 34 }, { at: [0, 30, 0], color: 0x8ff4ff, size: 20 }], flare);
    const light = { beam: { value: 0 }, wash: { value: 0 } };
    const beam = new Mesh(funnel(2.6, 2.6, BEAM), additive(BEAM_VERTEX, BEAM_FRAGMENT, { time: time!, height: height!, beam: light.beam, core: { value: CORE }, rim: { value: EDGE } }));
    beam.position.y = 25;
    beam.renderOrder = 5;
    beam.frustumCulled = false;
    const motes = new Points(new BufferGeometry(), additive(MOTE_VERTEX, MOTE_FRAGMENT, { time: time!, height: height!, beam: light.beam }));
    motes.geometry.setAttribute('position', new BufferAttribute(new Float32Array(44 * 3), 3));
    motes.geometry.setAttribute('seed', new BufferAttribute(new Float32Array(44 * 4).map(() => Math.random()), 4));
    motes.position.y = 22;
    motes.frustumCulled = false;
    motes.renderOrder = 6;
    emitter.add(tip, ball, beam, motes);
    const arcs = [0, 1, 2].map(() => new Arc(0.22));
    head.add(...arcs.map((a) => a.mesh));
    this.group.add(head, this.wash(b, light.wash, haze!));
    // Each one starts elsewhere in its round.
    outer.rotation.y = b.id * 2.1;
    return { b, head, outer, inner, emitter, light, flare, rim, glows: [lamps, tip, ball, beam, motes], arcs, power: 1, clock: (b.id * 1.9) % SHOT.every, fall: null };
  }

  /** Lies on the ground around a transmitter and lights up with it. */
  private wash(b: Building, wash: IUniform<number>, haze: IUniform): Mesh {
    const [sides, rings, reach] = [48, 9, 125];
    const { terrain } = this.arena;
    const [position, polar, index]: [number[], number[], number[]] = [[], [], []];
    for (let r = 0; r <= rings; r++) for (let k = 0; k <= sides; k++) {
      const [a, d] = [(k / sides) * TAU, 18 + ((reach - 18) * r) / rings];
      const [x, z] = [b.x + Math.sin(a) * d, b.z + Math.cos(a) * d];
      position.push(x, terrain.height(x, z) + 0.3, z);
      polar.push(a, r / rings);
      if (r === rings || k === sides) continue;
      const i = r * (sides + 1) + k;
      index.push(i, i + sides + 1, i + sides + 2, i, i + sides + 2, i + 1);
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
    g.setAttribute('polar', new BufferAttribute(new Float32Array(polar), 2));
    g.setIndex(index);
    const m = additive(WASH_VERTEX, WASH_FRAGMENT, { time: this.halo.uniforms.time!, wash, haze });
    Object.assign(m, { polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 });
    const mesh = new Mesh(g, m);
    mesh.renderOrder = 3;
    return mesh;
  }

  private light(b: Building): Beam {
    const head = new Group();
    head.position.set(b.x, b.y + b.h + 1.5, b.z);
    this.part({ metal: new ShapeBuilder(3).box(1.6, 1.6, 1.6, [0, -0.4, 0], { color: 0x4d5653 }).barrel(1.7, 2.8, [0, 0.4, 1.2], { color: 0x6d7772, sides: 14 }).build(), glow: new ShapeBuilder().barrel(1.5, 0.2, [0, 0.4, -1.6], { color: 0xfff0c8, sides: 14 }).build() }, head);
    const cone = new Mesh(funnel(1.5, SWEEP.radius * 0.86, 1), additive(CONE_VERTEX, LIGHT_FRAGMENT, { power: { value: 1 } }));
    // The bright end of its gradient belongs to the lamp.
    const uv = cone.geometry.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i));
    cone.rotation.x = -Math.PI / 2;
    cone.renderOrder = 5;
    cone.frustumCulled = false;
    head.add(cone);
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array((POOL.sides * POOL.rings + 1) * 3), 3));
    g.setAttribute('color', new BufferAttribute(new Float32Array([1, 1, 1, ...Array.from({ length: POOL.rings }, (_, r) => Array<number>(POOL.sides * 3).fill(r === POOL.rings - 1 ? 0 : 0.92 - r * 0.2)).flat()]), 3));
    const index: number[] = [];
    for (let k = 0; k < POOL.sides; k++) {
      const n = (k + 1) % POOL.sides;
      index.push(0, 1 + k, 1 + n);
      for (let r = 1; r < POOL.rings; r++) {
        const [a, c] = [1 + (r - 1) * POOL.sides, 1 + r * POOL.sides];
        index.push(a + k, c + k, c + n, a + k, c + n, a + n);
      }
    }
    g.setIndex(index);
    const pool = new Mesh(g, new MeshBasicMaterial({ color: 0x8a8060, vertexColors: true, blending: AdditiveBlending, transparent: true, depthWrite: false, side: DoubleSide, fog: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 }));
    pool.frustumCulled = false;
    pool.renderOrder = 3;
    this.group.add(head, pool);
    return { b, head, cone, pool, power: 1 };
  }

  /** Cables from each building of a line to the next one that still stands. Lines are buildings with the same tag, in their order. */
  private string(): void {
    const lines = new Map<string, Building[]>();
    for (const b of this.arena.buildings) if (b.tag.startsWith('line:')) lines.set(b.tag, [...(lines.get(b.tag) ?? []), b]);
    const points: number[] = [];
    const ends = (b: Building): Vec3[] => (b.kind === 'pylon'
      ? [[-7, 1], [7, 1], [-9, 8], [9, 8]].map(([x, down]) => ({ x: b.x + x! * b.cos, y: b.y + b.h - down! - 2, z: b.z - x! * b.sin }))
      : [[-3, 0], [3, 0], [-3, 3], [3, 3]].map(([x, y]) => ({ x: b.x + x!, y: b.y + (b.kind === 'feeder' ? 15 : 24) + y!, z: b.z })));
    for (const list of lines.values()) for (let i = 0; i < list.length - 1; i++) {
      const [a, c] = [list[i]!, list[i + 1]!];
      if (a.dead || c.dead) continue;
      const [from, to] = [ends(a), ends(c)];
      from.forEach((p, k) => {
        const q = to[k]!;
        const sag = Math.hypot(q.x - p.x, q.z - p.z) * 0.05;
        const spot = (t: number) => [p.x + (q.x - p.x) * t, p.y + (q.y - p.y) * t - Math.sin(t * Math.PI) * sag, p.z + (q.z - p.z) * t];
        for (let s = 0; s < 8; s++) points.push(...spot(s / 8), ...spot((s + 1) / 8));
      });
    }
    this.cables.geometry.dispose();
    this.cables.geometry = new BufferGeometry();
    this.cables.geometry.setAttribute('position', new BufferAttribute(new Float32Array(points), 3));
    this.cables.visible = points.length > 0;
  }

  /** Something has been shot down. */
  collapse(b: Building, effects: Effects): void {
    if (b.tag.startsWith('line:')) this.string();
    const m = this.masts.find((x) => x.b === b);
    if (!m || m.fall !== null) return;
    m.fall = 0;
    effects.burst({ x: b.x, y: b.y + 6, z: b.z }, 3.4);
  }

  update(time: number, dt: number, height: number, effects: Effects): void {
    this.time += dt;
    this.halo.uniforms.time!.value = this.time;
    this.halo.uniforms.height!.value = height;
    for (const { b, points } of this.lamps) points.visible = !b.dead && !b.idle;
    for (const m of this.masts) this.turn(m, dt, effects);
    for (const l of this.lights) this.sweep(l, time, dt);
    for (const c of this.coils) {
      c.arc.update(dt);
      if (c.b.dead || c.b.idle || (c.next -= dt) > 0) continue;
      c.next = 0.12 + Math.random() * Math.random() * 1.6;
      const { b } = c;
      const [x, z, y] = [b.w * 0.24, b.d * 0.25, b.y + b.h - 1.8];
      const spot = (s: number) => new Vector3(b.x + x * b.cos + z * s * b.sin, y, b.z + z * s * b.cos - x * b.sin);
      c.arc.strike(spot(-1), spot(1), 3.4);
    }
  }

  private turn(m: Mast, dt: number, effects: Effects): void {
    const { b, light, arcs } = m;
    for (const a of arcs) a.update(dt);
    if (m.fall !== null) return this.drop(m, dt, effects);
    // So much steel needs a while to stop and to start.
    m.power = Math.max(0, Math.min(1, m.power + (b.idle ? -dt : dt) / 7));
    const speed = m.power * (2 - m.power);
    m.outer.rotation.y += SPIN.outer * speed * dt;
    m.inner.rotation.y += SPIN.inner * speed * dt;
    const awake = m.power > 0.9;
    const before = m.clock;
    if (awake) m.clock = (m.clock + dt) % SHOT.every;
    // The clock starts with the shot; before the next one its light gathers.
    const t = m.clock;
    const charge = awake ? Math.max(0, 1 - (SHOT.every - t) / SHOT.charge) : 0;
    const shot = awake ? Math.max(0, Math.min(1, 1 - (t - SHOT.stand) / SHOT.fade)) : 0;
    light.beam.value = shot * shot;
    light.wash.value = Math.max(shot, charge ** 3 * 0.35);
    m.flare.uniforms.power!.value.fill(0.05 * m.power + charge ** 2 * 0.95 + shot * 1.15);
    m.rim.uniforms.power!.value.fill(m.power);
    if (dt <= 0) return;
    if (charge > 0.25) for (const a of arcs) if (!a.mesh.visible && Math.random() < dt * 14 * charge) {
      const turn = Math.random() * TAU;
      a.strike(new Vector3(0, 18 + Math.random() * 10, 0), new Vector3(Math.sin(turn) * (WHEEL.inner - 1), 15 + Math.random() * 8, Math.cos(turn) * (WHEEL.inner - 1)), 7);
    }
    // The moment it fires, its light falls on everything below.
    if (awake && t < before) effects.shine({ x: b.x, y: b.y + 34, z: b.z }, 0x6ff0e0, 5200, 1.5);
  }

  /** The wheels break off their bearing and come down in the low gravity, then the dust swallows them. */
  private drop(m: Mast, dt: number, effects: Effects): void {
    const { b, head } = m;
    const before = m.fall!;
    m.fall = before + dt;
    m.light.beam.value = m.light.wash.value = 0;
    for (const o of m.glows) o.visible = false;
    const { gravity, terrain } = this.arena;
    const start = b.y - REST;
    const deep = start - terrain.height(b.x, b.z) - 7;
    const land = Math.sqrt((2.2 * deep) / gravity);
    const k = Math.min(1, m.fall / land);
    head.position.y = start - deep * k * k;
    m.outer.rotation.y += SPIN.outer * dt * (1 - k);
    m.inner.rotation.y += SPIN.inner * dt * (1 - k);
    head.rotation.set(0.5 * k * k, 0, -0.32 * k * k);
    if (dt > 0 && k < 1 && Math.random() < dt * 20) {
      const a = Math.random() * TAU;
      effects.burst(head.localToWorld(new Vector3(Math.sin(a) * 34, 6, Math.cos(a) * 34)), 0.9);
    }
    if (before < land && m.fall >= land) for (let i = 0; i < 22; i++) {
      const a = (i / 22) * TAU;
      const [x, z] = [b.x + Math.sin(a) * 38, b.z + Math.cos(a) * 38];
      effects.dustCloud({ x, y: terrain.height(x, z) + 3, z }, 5, 7);
    }
    if (m.fall > land) head.position.y -= Math.min(26, (m.fall - land) * 7);
    head.visible = m.fall < land + 5;
  }

  /** The cable pulls a tower down. */
  fell(b: Building): void {
    this.felled.add(b.id);
  }

  private sweep(l: Beam, time: number, dt: number): void {
    const { b, head, cone, pool } = l;
    l.power = Math.max(0, Math.min(1, l.power + (b.dead || b.idle ? -dt : dt) * 2.5));
    const spot = litSpot(b, time);
    const { terrain } = this.arena;
    const y = terrain.height(spot.x, spot.z);
    // The lamp breaks off when the cable pulls its tower down.
    head.visible = !b.dead && !b.lying && !this.felled.has(b.id);
    head.rotation.set(-Math.atan2(head.position.y - y, Math.hypot(spot.x - b.x, spot.z - b.z)), Math.atan2(b.x - spot.x, b.z - spot.z), 0, 'YXZ');
    cone.visible = pool.visible = l.power > 0;
    cone.scale.set(1, Math.hypot(head.position.y - y, spot.x - b.x, spot.z - b.z), 1);
    cone.material.uniforms.power!.value = l.power;
    pool.material.opacity = l.power;
    const at = pool.geometry.getAttribute('position');
    at.setXYZ(0, spot.x, y + 0.25, spot.z);
    for (let r = 0; r < POOL.rings; r++) for (let k = 0; k < POOL.sides; k++) {
      const [a, d] = [(k / POOL.sides) * Math.PI * 2, (SWEEP.radius * (r + 1)) / POOL.rings];
      const [x, z] = [spot.x + Math.sin(a) * d, spot.z + Math.cos(a) * d];
      at.setXYZ(1 + r * POOL.sides + k, x, terrain.height(x, z) + 0.25, z);
    }
    at.needsUpdate = true;
  }
}

/** How far below its building the bearing of the wheels lies */
const REST = 3;
const TAU = Math.PI * 2;
const POOL = { sides: 20, rings: 4 } as const;

/** Side of a cone that stands on its narrow end, with smooth normals and `uv.y` from its foot to its top */
function funnel(foot: number, top: number, length: number): BufferGeometry {
  const n = 36;
  const [position, normal, uv, index]: [number[], number[], number[], number[]] = [[], [], [], []];
  for (let j = 0; j <= 12; j++) for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2;
    const r = foot + (top - foot) * (j / 12);
    position.push(Math.sin(a) * r, (length * j) / 12, Math.cos(a) * r);
    normal.push(Math.sin(a), 0, Math.cos(a));
    uv.push(i / n, j / 12);
    if (j < 12 && i < n) {
      const k = j * (n + 1) + i;
      index.push(k, k + 1, k + n + 2, k, k + n + 2, k + n + 1);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
  g.setAttribute('normal', new BufferAttribute(new Float32Array(normal), 3));
  g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  g.setIndex(index);
  return g;
}
