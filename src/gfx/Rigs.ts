import { AdditiveBlending, Color, CylinderGeometry, DoubleSide, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial, ShaderMaterial, Vector3, type BufferGeometry, type Material, type Points } from 'three';
import type { Arena, Building, BuildingKind } from '../sim/arena';
import type { Rig } from '../sim/rigs';
import type { Vec3 } from '../sim/vec';
import { SHAPES } from './Buildings';
import { bucketWheel } from './colossi';
import type { Effects } from './Effects';
import { halos, type Lamp } from './Machines';
import { ShapeBuilder } from './shapes';
import { armorSurface } from './textures';

/** Seconds in which a part that was shot down sinks away */
const SINK = 2.6;

const FLAME_VERTEX = /* glsl */ `
varying float vDown;
varying float vEdge;
void main() {
  vDown = 1.0 - uv.y;
  vec4 p = modelViewMatrix * vec4(position, 1.0);
  vEdge = abs(dot(normalize(normalMatrix * normal), normalize(p.xyz)));
  gl_Position = projectionMatrix * p;
}`;
const FLAME_FRAGMENT = /* glsl */ `
uniform float power, time;
varying float vDown;
varying float vEdge;
void main() {
  float flicker = 0.85 + 0.15 * sin(time * 47.0 + vDown * 26.0);
  vec3 c = mix(vec3(1.0, 0.95, 0.82), vec3(1.0, 0.42, 0.1), smoothstep(0.05, 0.7, vDown));
  gl_FragColor = vec4(c * pow(vEdge, 1.6) * pow(1.0 - vDown, 1.3) * power * flicker * 1.7, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/** Lamps that make the size of a thing visible from far away */
function lampsOf(kind: BuildingKind): Lamp[] {
  const list: Lamp[] = [];
  const pair = (x: number, y: number, z: number, color: number, size: number, period = 0, phase = 0) => [-1, 1].forEach((s) => list.push({ at: [s * x, y, z], color, size, period, phase: phase + (s > 0 ? 0.5 : 0) }));
  if (kind === 'hull') {
    for (let i = 0; i < 6; i++) pair(26, 7, (i - 2.5) * 21, 0xffc070, 2.6);
    pair(19, 9.4, -66, 0xfff0d0, 7);
    pair(11, 3, 102, 0xff3018, 4, 1.6);
  }
  if (kind === 'works') list.push({ at: [-7, 36.6, -8], color: 0xff3018, size: 6, period: 2.1 }, { at: [8, 34, 7], color: 0xff3018, size: 5, period: 2.1, phase: 0.5 }, { at: [0, 20, 12.5], color: 0xffd890, size: 4 });
  if (kind === 'helm') list.push({ at: [8.4, 25.8, 1], color: 0xff3018, size: 5, period: 1.4 }, { at: [0, 11.4, -6.4], color: 0xd8e8b0, size: 8 });
  if (kind === 'candle') {
    list.push({ at: [0, 130.6, 0], color: 0xff3018, size: 8, period: 1.8 });
    for (let i = 0; i < 4; i++) list.push({ at: [Math.sin((i * Math.PI) / 2) * 13, 75, Math.cos((i * Math.PI) / 2) * 13], color: 0xffd890, size: 5 }, { at: [Math.sin((i * Math.PI) / 2 + 0.785) * 24, 6, Math.cos((i * Math.PI) / 2 + 0.785) * 24], color: 0xff3018, size: 4, period: 2.6, phase: i / 4 });
  }
  if (kind === 'engine') pair(2.4, 5.4, -14.8, 0xfff0d0, 6);
  if (kind === 'roof') pair(19, 21, 48, 0xff3018, 5, 2.2);
  if (kind === 'prow') pair(9, 9, -20.4, 0xfff0d0, 6);
  if (kind === 'siege') list.push({ at: [0, 9, 4], color: 0xff3018, size: 3.4, period: 1.1 });
  return list;
}

/** Where the engines of a kind are, how wide their fire is, and how long */
const FIRES: Partial<Record<BuildingKind, readonly (readonly [x: number, y: number, z: number, r: number, long: number])[]>> = {
  candle: [[0, 5, 0, 11, 78]],
  nacelle: [[0, 1, -6.5, 4.4, 26], [0, 1, 6.5, 4.4, 26]],
};

interface Piece { b: Building; root: Group; sinking: number | null }
interface Flame { mesh: Mesh<BufferGeometry, ShaderMaterial>; at: Vector3 }
interface Model { rig: Rig; root: Group; pieces: Piece[]; wheel: Group | null; ramp: Group | null; flames: Flame[]; lamps: Points[]; still: boolean; smoke: number }

/** Draws what moves as a whole: each rig is one group, and its parts hang on it. */
export class Rigs {
  readonly group = new Group();
  private readonly models: Model[] = [];
  private readonly spot = new Vector3();
  private time = 0;

  constructor(arena: Arena, halo: ShaderMaterial) {
    if (!arena.rigs.length) return;
    const { map, normal } = armorSurface('plain');
    const metal = new MeshStandardMaterial({ map, normalMap: normal, vertexColors: true, roughness: 0.74, metalness: 0.2 });
    const glow = new MeshBasicMaterial({ vertexColors: true, color: new Color(1.4, 1.4, 1.4) });
    const known = new Map<BuildingKind, { metal?: BufferGeometry; glow?: BufferGeometry }>();
    const add = (to: Group, parts: { metal?: BufferGeometry; glow?: BufferGeometry }) => {
      for (const [g, m] of [[parts.metal, metal], [parts.glow, glow]] as [BufferGeometry | undefined, Material][]) {
        if (!g) continue;
        const mesh = new Mesh(g, m);
        mesh.castShadow = mesh.receiveShadow = m === metal;
        to.add(mesh);
      }
    };
    for (const rig of arena.rigs) {
      const root = new Group();
      root.rotation.order = 'YXZ';
      const model: Model = { rig, root, pieces: [], wheel: null, ramp: null, flames: [], lamps: [], still: false, smoke: 0 };
      for (const { b, spot } of rig.parts) {
        const piece = new Group();
        piece.position.set(spot.x, spot.y, spot.z);
        piece.rotation.y = spot.yaw + (b.turned ? Math.PI / 2 : 0);
        // Steps below a ramp that is drawn with the ship: only to walk on
        const parts = b.tag === 'step' ? {} : known.get(b.kind) ?? SHAPES[b.kind]();
        if (b.tag !== 'step') known.set(b.kind, parts);
        const body = new Group();
        body.scale.set(b.wide, b.tall, b.deep);
        add(body, parts);
        piece.add(body);
        const lamps = lampsOf(b.kind);
        if (lamps.length) {
          const points = halos(lamps, halo);
          piece.add(points);
          model.lamps.push(points);
        }
        for (const [x, y, z, r, long] of FIRES[b.kind] ?? []) {
          const mesh = new Mesh(new CylinderGeometry(r, r * 1.5, long, 20, 1, true).translate(0, -long / 2, 0), new ShaderMaterial({ vertexShader: FLAME_VERTEX, fragmentShader: FLAME_FRAGMENT, uniforms: { power: { value: 0 }, time: { value: 0 } }, blending: AdditiveBlending, transparent: true, depthWrite: false, side: DoubleSide }));
          mesh.position.set(x, y, z);
          mesh.visible = false;
          mesh.renderOrder = 5;
          piece.add(mesh);
          model.flames.push({ mesh, at: new Vector3(spot.x + x, spot.y + y, spot.z + z) });
        }
        if (b.kind === 'hull') {
          model.wheel = new Group();
          model.wheel.position.set(0, 17, -96);
          add(model.wheel, bucketWheel());
          piece.add(model.wheel);
        }
        if (b.kind === 'keel') {
          // Its ramp hangs on the end of the floor, and closes upwards.
          const ramp = new Group();
          ramp.position.set(0, 4, 59);
          const slab = new ShapeBuilder(6).box(30, 0.9, 25, [0, -0.45, 12.5], { color: 0x59625f, bevel: 0.2 });
          const lights = new ShapeBuilder();
          for (let i = 0; i < 6; i++) slab.box(27, 0.24, 0.8, [0, 0.05, 2 + i * 4], { color: i % 2 ? 0xc89a3c : 0x3e4645, bevel: 0 });
          for (const s of [-1, 1]) for (let i = 0; i < 5; i++) lights.box(0.4, 0.4, 1.4, [s * 14.4, 0.1, 3 + i * 4.8], { color: 0xffc070 });
          add(ramp, { metal: slab.build(), glow: lights.build() });
          model.ramp = ramp;
          piece.add(ramp);
        }
        root.add(piece);
        model.pieces.push({ b, root: piece, sinking: null });
      }
      this.models.push(model);
      this.group.add(root);
      this.set(model);
    }
  }

  private set({ rig, root }: Model): void {
    root.position.set(rig.x, rig.y, rig.z);
    root.rotation.set(-rig.pitch, rig.heading, 0);
    root.visible = !rig.gone;
  }

  /** A part has been shot down; true when it belonged to a rig. */
  collapse(b: Building, effects: Effects): void {
    for (const m of this.models) {
      const piece = m.pieces.find((p) => p.b === b);
      if (!piece || piece.sinking !== null) continue;
      piece.sinking = 0;
      for (let i = 0; i < (b.kind === 'candle' ? 9 : 3); i++) effects.burst({ x: b.x + (Math.random() - 0.5) * b.w, y: b.y + b.h * (b.kind === 'candle' ? i / 9 : 0.4 + i * 0.2), z: b.z + (Math.random() - 0.5) * b.d }, b.kind === 'candle' ? 6 : 1.8);
    }
  }

  update(dt: number, effects: Effects, eye: Vec3): void {
    this.time += dt;
    for (const m of this.models) {
      const { rig, root } = m;
      const moved = root.position.x !== rig.x || root.position.y !== rig.y || root.position.z !== rig.z;
      this.set(m);
      if (rig.gone) continue;
      for (const p of m.pieces) {
        if (p.sinking === null || !p.root.visible) continue;
        p.sinking += dt;
        const k = Math.min(1, p.sinking / SINK);
        const tall = p.b.h > 60;
        p.root.rotation.z = k * k * (tall ? 0.5 : 0.22);
        p.root.scale.y = 1 - k * k * 0.96;
        if (k === 1) p.root.visible = false;
        else if (tall && Math.random() < dt * 12) effects.burst({ x: p.b.x + (Math.random() - 0.5) * 40, y: p.b.y + Math.random() * p.b.h * (1 - k), z: p.b.z + (Math.random() - 0.5) * 40 }, 4);
      }
      if (m.wheel && moved) m.wheel.rotation.x -= dt * 0.32;
      if (m.ramp) m.ramp.rotation.x = 0.16 - rig.shut * 1.62;
      this.burn(m, dt, effects, eye);
      if (dt > 0 && moved && m.wheel && Math.hypot(rig.x - eye.x, rig.z - eye.z) < 700 && Math.random() < dt * 5) {
        // Dust below the belts
        const s = Math.random() < 0.5 ? -30 : 30;
        root.localToWorld(this.spot.set(s, 1, (Math.random() - 0.5) * 120));
        effects.dustCloud({ x: this.spot.x, y: this.spot.y, z: this.spot.z }, 1, 2.6);
      }
    }
  }

  private burn(m: Model, dt: number, effects: Effects, eye: Vec3): void {
    const { rig } = m;
    for (const { mesh } of m.flames) {
      mesh.visible = rig.thrust > 0.02 && mesh.parent!.visible;
      if (!mesh.visible) continue;
      mesh.material.uniforms.power!.value = rig.thrust;
      mesh.material.uniforms.time!.value = this.time;
      mesh.scale.y = (0.35 + rig.thrust * 0.65) * (0.94 + Math.random() * 0.12);
    }
    if (rig.thrust <= 0.02 || dt <= 0 || !m.flames.length) return;
    m.smoke -= dt;
    if (m.smoke > 0) return;
    m.smoke = 0.09;
    const flame = m.flames[Math.floor(Math.random() * m.flames.length)]!;
    m.root.localToWorld(this.spot.copy(flame.at));
    const { x, y, z } = this.spot;
    effects.shine({ x, y: y - 6, z }, 0xffb060, 5000 * rig.thrust, 0.22);
    if (Math.hypot(x - eye.x, z - eye.z) > 1500) return;
    effects.billow({ x, y, z }, rig.y0, rig.thrust, m.flames.length > 2 ? 0.5 : 1);
  }
}
