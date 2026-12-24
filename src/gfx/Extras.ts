import {
  AdditiveBlending, BufferAttribute, BufferGeometry, Color, ConeGeometry, CylinderGeometry, DoubleSide, DynamicDrawUsage, Group, InstancedMesh, LineSegments, LineBasicMaterial, Mesh,
  MeshBasicMaterial, MeshStandardMaterial, Object3D, PlaneGeometry, ShaderMaterial, SphereGeometry, Vector3,
} from 'three';
import type { Arena } from '../sim/arena';
import type { Battle } from '../sim/battle';
import { BEAST } from '../sim/beast';
import { NATURE, type AnimalKind, type Herd } from '../sim/fauna';
import { DOME } from '../sim/foes';
import { VORTEX } from '../sim/hazards';
import { Hook } from '../sim/hook';
import { alive } from '../sim/unit';
import type { Effects } from './Effects';
import { plantMaterial, shrub } from './plants';
import { ShapeBuilder } from './shapes';

/** Most plants of one shape that stand over the minefields near the eye */
const SCRUB = 260;

/** Waves for water, slow glowing cracks for molten rock */
function surface(kind: 'water' | 'lava', shade: Color, fog: { color: Color }): ShaderMaterial {
  return new ShaderMaterial({
    transparent: kind === 'water', depthWrite: kind === 'lava', side: DoubleSide,
    uniforms: { time: { value: 0 }, shade: { value: shade }, haze: { value: fog.color }, near: { value: 50 }, far: { value: 700 }, dim: { value: 1 } },
    vertexShader: /* glsl */ `
      varying vec3 place; varying float away;
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.0);
        place = w.xyz;
        vec4 v = viewMatrix * w;
        away = -v.z;
        gl_Position = projectionMatrix * v;
      }`,
    fragmentShader: /* glsl */ `
      uniform float time, near, far, dim; uniform vec3 shade, haze; varying vec3 place; varying float away;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
      void main() {
        vec2 p = place.xz;
        ${kind === 'water' ? `
        float a = noise(p * 0.13 + time * 0.22) + noise(p * 0.31 - time * 0.3) * 0.6;
        float glint = pow(clamp(a * 0.72, 0.0, 1.0), 6.0);
        vec3 toEye = normalize(cameraPosition - place);
        float rim = 1.0 - abs(toEye.y);
        vec3 c = mix(shade * 0.5, haze, rim * rim * 0.75) + glint * 0.35 * (0.4 + haze);
        float alpha = mix(0.62, 0.95, rim);` : `
        float a = noise(p * 0.055 + time * 0.02) * 0.6 + noise(p * 0.17 - time * 0.035) * 0.4;
        float crack = smoothstep(0.16, 0.0, abs(a - 0.5));
        vec3 c = mix(vec3(0.09, 0.03, 0.02), shade * (1.5 + 0.35 * sin(time * 0.8 + a * 9.0)), crack);
        c += shade * 0.22 * noise(p * 0.02 + time * 0.05);
        float alpha = 1.0;`}
        float k = smoothstep(near, far, away);
        gl_FragColor = vec4(mix(c * dim, haze, k * ${kind === 'water' ? '1.0' : '0.8'}), alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

const COATS: Record<AnimalKind, number[]> = {
  birds: [0x2a2a2e, 0x55504a, 0xd8d8d4], bats: [0x241e22, 0x3a2f34], grazers: [0x7a5a3c, 0x5c432e, 0x9a7a54], fish: [0x9ab4c0, 0x4a7a90, 0xd08a3a], jellies: [0x7ae8ff, 0xc890ff],
};
const WING = new ShapeBuilder(1).box(1.15, 0.05, 0.42, [0.6, 0, 0], { color: 0xffffff, front: [0.8, 1] }).build();
const MOST = 700;

function beast(): BufferGeometry {
  const b = new ShapeBuilder(5);
  const [HIDE, PALE, TOOTH] = [0x5a4636, 0x8a7058, 0xe0d6c0];
  for (let i = 0; i < 9; i++) b.cylinder(5.2 - i * 0.16, 3.3, [0, i * 3 - 6, 0], { color: i % 2 ? HIDE : PALE, sides: 14, cone: 0.92 });
  for (let i = 0; i < 10; i++) {
    const a = i * 0.628;
    b.box(1.3, 6.4, 0.8, [Math.sin(a) * 5, 23, Math.cos(a) * 5], { color: HIDE, rot: [Math.cos(a) * 0.45, 0, -Math.sin(a) * 0.45], top: [0.3, 0.3] })
      .box(0.5, 3, 0.4, [Math.sin(a) * 3.4, 22, Math.cos(a) * 3.4], { color: TOOTH, rot: [-Math.cos(a) * 0.3, 0, Math.sin(a) * 0.3], top: [0.15, 0.15] });
  }
  return b.cylinder(3.6, 0.5, [0, 20.6, 0], { color: 0x6a1c18, sides: 14 }).build();
}

/** What came with the long missions: cable, water and molten rock, ice, domes, animals and the beast. */
/** A cluster of pale crystals */
function salt(seed: number): BufferGeometry {
  const g = new ShapeBuilder(seed);
  for (let i = 0; i < 6; i++) {
    const [a, r, h] = [i * 2.4 + seed, 0.12 + i * 0.13, 0.95 - i * 0.11];
    g.box(0.34, h, 0.3, [Math.sin(a) * r, h * 0.4, Math.cos(a) * r], { color: i % 3 ? 0x9fae96 : 0x6f8f7c, top: [0.25, 0.3], rot: [Math.cos(a) * 0.6, a, -Math.sin(a) * 0.6] });
  }
  return g.build();
}

export class Extras {
  readonly group = new Group();
  private readonly o = new Object3D();
  private readonly cable: InstancedMesh;
  private readonly claw: Mesh;
  private readonly pools: { mesh: Mesh<PlaneGeometry, ShaderMaterial>; index: number }[] = [];
  private readonly ice: InstancedMesh;
  private readonly domes: InstancedMesh;
  private readonly bodies: Record<AnimalKind, InstancedMesh>;
  private readonly wings: InstancedMesh;
  private readonly beast: Mesh;
  private readonly swirl: InstancedMesh;
  private readonly sites: InstancedMesh;
  private readonly rain: LineSegments;
  private readonly scrub: InstancedMesh[];
  private grown = { x: Infinity, z: 0, changes: 0, vision: 0 };
  private readonly tone = new Color();
  private time = 0;
  /** 0 under the open sky, 1 with the eyes under water */
  submerged = 0;

  constructor(arena: Arena, private readonly effects: Effects, haze: Color, private readonly wet: boolean) {
    const pool = (g: BufferGeometry, m: MeshStandardMaterial | MeshBasicMaterial, n: number, shadow = false) => {
      const mesh = new InstancedMesh(g, m, n);
      mesh.instanceMatrix.setUsage(DynamicDrawUsage);
      mesh.setColorAt(0, this.tone.set(0xffffff));
      mesh.count = 0;
      mesh.frustumCulled = false;
      mesh.castShadow = shadow;
      this.group.add(mesh);
      return mesh;
    };
    const plain = (o: { color?: number; vertexColors?: boolean } = {}) => new MeshStandardMaterial({ roughness: 0.85, vertexColors: true, ...o });
    this.cable = pool(new CylinderGeometry(0.09, 0.09, 1, 5), new MeshStandardMaterial({ color: 0x2a2c2e, roughness: 0.5, metalness: 0.6 }), 24);
    const plants = plantMaterial(false);
    // Nothing grows on a dead moon; there salt has bloomed out of the ground.
    this.scrub = arena.terrain.biome === 'verdigris' ? [3, 4].map((i) => pool(salt(i), plain(), SCRUB, true)) : [3, 4].map((i) => pool(shrub(i), plants as MeshStandardMaterial, SCRUB, true));
    this.claw = new Mesh(new ShapeBuilder(1).box(0.5, 0.5, 1.1, [0, 0, 0], { color: 0x6a7075 }).box(0.2, 1.7, 0.4, [0, 0, -0.6], { color: 0xd89030, rot: [0.5, 0, 0] }).box(1.7, 0.2, 0.4, [0, 0, -0.6], { color: 0xd89030 }).build(), plain());
    this.claw.visible = false;
    this.group.add(this.claw);
    arena.pools.forEach((p, index) => {
      const g = new PlaneGeometry(p.east - p.west, p.south - p.north).rotateX(-Math.PI / 2);
      const mesh = new Mesh(g, surface(p.kind, new Color(p.kind === 'lava' ? 0xff5a14 : p.dive ? 0x0c4a66 : 0x1c4a50), { color: haze }));
      mesh.position.set((p.west + p.east) / 2, p.level, (p.north + p.south) / 2);
      mesh.renderOrder = 4;
      this.pools.push({ mesh, index });
      this.group.add(mesh);
    });
    this.ice = pool(new CylinderGeometry(7.2, 6.4, 1.6, 9), new MeshStandardMaterial({ color: 0xcfeaf6, roughness: 0.25, metalness: 0.05, flatShading: true }), 32);
    const veil = (color: number, opacity: number) => new MeshBasicMaterial({ color, transparent: true, opacity, blending: AdditiveBlending, depthWrite: false, side: DoubleSide });
    this.domes = pool(new SphereGeometry(DOME.radius, 24, 10, 0, Math.PI * 2, 0, Math.PI / 2), veil(0x3a90ff, 0.1), 8);
    this.swirl = pool(new ConeGeometry(1, 1, 18, 1, true), veil(0xa060ff, 0.12), 24);
    this.sites = pool(new CylinderGeometry(5, 5, 0.5, 22, 1, true), veil(0x60ff9a, 0.5), 16);
    const legs = (b: ShapeBuilder) => {
      for (const [x, z] of [[-0.4, -0.8], [0.4, -0.8], [-0.4, 0.9], [0.4, 0.9]] as const) b.box(0.22, 1.3, 0.24, [x, 0.6, z], { color: 0xb0a898 });
      return b;
    };
    this.bodies = {
      birds: pool(new ShapeBuilder(1).box(0.26, 0.24, 0.95, [0, 0, 0], { color: 0xffffff, front: [0.4, 0.5] }).box(0.34, 0.05, 0.4, [0, 0, 0.55], { color: 0xffffff }).build(), plain(), MOST),
      bats: pool(new ShapeBuilder(1).box(0.24, 0.24, 0.5, [0, 0, 0], { color: 0xffffff }).build(), plain(), MOST),
      grazers: pool(legs(new ShapeBuilder(1)).box(1.1, 1.1, 2.4, [0, 1.7, 0], { color: 0xffffff, front: [1.1, 1.2], top: [0.8, 0.95] }).box(0.55, 0.6, 1, [0, 2, -1.6], { color: 0xe0dcd4, front: [0.7, 0.6] })
        .box(1.7, 0.12, 0.14, [0, 2.4, -1.45], { color: 0xf0e8d8, top: [1.15, 1] }).build(), plain(), 400, true),
      fish: pool(new ShapeBuilder(1).box(0.22, 0.5, 1.3, [0, 0, 0], { color: 0xffffff, front: [0.5, 0.4] }).box(0.06, 0.6, 0.4, [0, 0, 0.8], { color: 0xd0d0d0, front: [1, 0.3] }).build(), plain(), MOST),
      jellies: pool(new SphereGeometry(1, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.6), veil(0xffffff, 0.45), 260),
    };
    this.wings = pool(WING, plain(), MOST * 2);
    this.beast = new Mesh(beast(), plain({}));
    this.beast.visible = false;
    this.beast.castShadow = true;
    this.beast.frustumCulled = false;
    this.group.add(this.beast);
    const drops = new Float32Array(900 * 6);
    for (let i = 0; i < 900; i++) {
      const [x, y, z] = [(Math.random() - 0.5) * 60, Math.random() * 40, (Math.random() - 0.5) * 60];
      drops.set([x, y, z, x + 0.12, y + 1.5, z], i * 6);
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(drops, 3));
    this.rain = new LineSegments(g, new LineBasicMaterial({ color: 0xa8bcc8, transparent: true, opacity: 0.32, depthWrite: false }));
    this.rain.frustumCulled = false;
    this.rain.visible = false;
    this.group.add(this.rain);
  }

  private commit(mesh: InstancedMesh, n: number): void {
    mesh.count = n;
    mesh.visible = n > 0;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }

  private put(mesh: InstancedMesh, n: number, color?: number): void {
    this.o.updateMatrix();
    mesh.setMatrixAt(n, this.o.matrix);
    if (color !== undefined) mesh.setColorAt(n, this.tone.set(color));
  }

  update(b: Battle, eye: Vector3, fog: { near: number; far: number }, dt: number, vision = 0): void {
    this.time += dt;
    const { o } = this;
    // ---- Cable
    const { hook } = b;
    let n = 0;
    if (hook.work) {
      const from = Hook.origin(b.player);
      const to = hook.tip;
      const far = Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z);
      // It hangs through until somebody pulls, and then it hums.
      const sag = hook.slack(b.player);
      const hum = hook.work !== 'out' && sag < 0.1 ? Math.sin(this.time * 95) * 0.05 * (1 + far * 0.02) : 0;
      const at = (k: number) => new Vector3(from.x + (to.x - from.x) * k, from.y + (to.y - from.y) * k - Math.sin(k * Math.PI) * sag + Math.sin(k * Math.PI * 3) * hum, from.z + (to.z - from.z) * k);
      const parts = Math.min(24, Math.max(2, Math.ceil(far / 5)));
      for (let i = 0; i < parts; i++) {
        const [p, q] = [at(i / parts), at((i + 1) / parts)];
        o.position.copy(p).lerp(q, 0.5);
        o.lookAt(q);
        o.rotateX(Math.PI / 2);
        o.scale.set(1, p.distanceTo(q) * 1.02, 1);
        this.put(this.cable, n++);
      }
      this.claw.position.set(to.x, to.y, to.z);
      this.claw.lookAt(from.x, from.y, from.z);
      this.claw.rotateY(Math.PI);
    }
    this.claw.visible = n > 0;
    this.commit(this.cable, n);
    o.rotation.set(0, 0, 0);
    // ---- Scrub over the minefields, only when the eye has moved or a mine has torn a hole in it
    const { fields } = b;
    if (fields.scrub.length + this.grown.changes > 0 && (fields.changes !== this.grown.changes || vision !== this.grown.vision || Math.hypot(eye.x - this.grown.x, eye.z - this.grown.z) > 15)) {
      this.grown = { x: eye.x, z: eye.z, changes: fields.changes, vision };
      // Dry twigs hide nothing warm, nor what shines through them.
      const thin = vision ? 0.3 : 1;
      const count = this.scrub.map(() => 0);
      for (const [i, p] of fields.scrub.entries()) {
        const kind = i % this.scrub.length;
        if (Math.hypot(p.x - eye.x, p.z - eye.z) > 340 || count[kind]! >= SCRUB) continue;
        o.position.set(p.x, p.y - 0.05, p.z);
        o.rotation.set(0, p.turn, 0);
        o.scale.setScalar(p.size * thin);
        this.put(this.scrub[kind]!, count[kind]!++);
      }
      this.scrub.forEach((mesh, i) => this.commit(mesh, count[i]!));
      o.rotation.set(0, 0, 0);
      o.scale.setScalar(1);
    }
    // ---- Water, ice, molten rock
    this.submerged = 0;
    for (const { mesh, index } of this.pools) {
      const p = b.arena.pools[index]!;
      mesh.position.y = p.level;
      const u = mesh.material.uniforms;
      u.time!.value = this.time;
      u.near!.value = fog.near;
      u.far!.value = fog.far;
      if (p.kind === 'water' && eye.y < p.level && b.arena.pool(eye.x, eye.z) === p) this.submerged = 1;
      if (p.kind === 'lava' && dt > 0 && Math.random() < dt * 6) {
        const [x, z] = [eye.x + (Math.random() - 0.5) * 160, eye.z + (Math.random() - 0.5) * 160];
        if (x > p.west && x < p.east && z > p.north && z < p.south && p.level > b.arena.terrain.height(x, z)) this.effects.spit({ x, y: p.level, z });
      }
    }
    n = 0;
    for (const f of b.floes) {
      const left = Math.min(1, f.left / 4);
      o.position.set(f.building.x, f.building.y + 0.8 - (1 - left) * 0.8, f.building.z);
      o.rotation.set(0, f.building.id * 1.3, 0);
      o.scale.set(left, 1, left);
      this.put(this.ice, n++, f.pool.kind === 'lava' ? 0x4a4240 : 0xffffff);
    }
    this.commit(this.ice, n);
    // ---- Domes, vortices, places to work
    n = 0;
    for (const u of b.units) {
      if (u.chassis.id !== 'warden' || !alive(u) || u.shutdown || u.stagger > 0 || n >= 8) continue;
      o.position.set(u.mech.x, u.mech.y - 1, u.mech.z);
      o.rotation.set(0, this.time * 0.2, 0);
      o.scale.setScalar(1 + Math.sin(this.time * 3) * 0.006);
      this.put(this.domes, n++);
    }
    this.commit(this.domes, n);
    n = 0;
    for (const v of b.vortices) for (let i = 0; i < 3 && n < 24; i++) {
      const k = (this.time * 0.9 + i / 3) % 1;
      o.position.set(v.x, v.y + 4, v.z);
      o.rotation.set(Math.PI, this.time * 6 + i * 2, 0);
      o.scale.set((1 - k) * VORTEX.radius * 0.6 + 1, 11 + i * 3, (1 - k) * VORTEX.radius * 0.6 + 1);
      this.put(this.swirl, n++);
    }
    this.commit(this.swirl, n);
    n = 0;
    for (const s of b.sites) {
      if (!s.open || s.done || n >= 16) continue;
      o.position.set(s.x, b.arena.footing(s.x, s.z) + 0.6, s.z);
      o.rotation.set(0, 0, 0);
      o.scale.set(1, 1 + Math.sin(this.time * 4) * 0.5 + (s.worked / s.time) * 9, 1);
      this.put(this.sites, n++);
    }
    this.commit(this.sites, n);
    this.animals(b.fauna.herds, b, eye);
    // ---- The beast
    const w = b.beast;
    this.beast.visible = w !== null && w.state === 'up';
    if (w && w.state === 'up') {
      const t = 1 - w.time / BEAST.up;
      this.beast.position.set(w.x, w.y - 27 + Math.sin(Math.min(1, t * 1.15) * Math.PI) * 25, w.z);
      this.beast.rotation.set(Math.sin(t * 5) * 0.12, w.heading, Math.cos(t * 4) * 0.12);
    }
    if (w && dt > 0 && (w.state === 'hunt' || w.state === 'warn') && Math.random() < dt * (w.state === 'warn' ? 30 : 14)) this.effects.dustCloud({ x: w.x + (Math.random() - 0.5) * 6, y: w.y + 0.6, z: w.z + (Math.random() - 0.5) * 6 }, w.state === 'warn' ? 3 : 1, 2.4);
    // ---- Rain
    const rain = this.wet && !b.arena.terrain.indoors(eye.x, eye.z, eye.y) && !this.submerged;
    this.rain.visible = rain;
    if (rain) this.rain.position.set(eye.x, eye.y - 20 - ((this.time * 34) % 12), eye.z);
  }

  private animals(herds: readonly Herd[], b: Battle, eye: Vector3): void {
    const n: Record<AnimalKind, number> = { birds: 0, bats: 0, grazers: 0, fish: 0, jellies: 0 };
    let wings = 0;
    const { o, time } = this;
    const { terrain } = b.arena;
    for (const h of herds) {
      if (Math.hypot(h.x - eye.x, h.z - eye.z) > (h.kind === 'birds' ? 520 : 380)) continue;
      const mesh = this.bodies[h.kind];
      const flying = h.kind === 'birds' || h.kind === 'bats';
      const up = flying ? Math.min(1, h.fear > 0 ? h.since / 1.6 : Math.max(0, Math.hypot(h.x - h.home.x, h.z - h.home.z) - 30) / 25) : 0;
      const colors = COATS[h.kind];
      for (let i = 0; i < h.count && n[h.kind] < mesh.instanceMatrix.count; i++) {
        const r = Math.sqrt(((h.seed + i * 7919) % 1000) / 1000) * h.radius;
        const a = i * 2.4 + h.seed;
        const pace = up > 0 ? 1.6 + (i % 5) * 0.16 : h.kind === 'fish' ? 0.55 : 0;
        const turn = a + time * pace;
        const [x, z] = [h.x + Math.cos(turn) * r, h.z + Math.sin(turn) * r];
        const ground = terrain.height(x, z);
        const s = 0.8 + ((i * 37) % 10) * 0.05;
        let y = ground;
        const yaw = pace ? -turn - Math.PI : h.fear > 0 ? h.heading + Math.sin(a) * 0.3 : a * 3;
        if (flying) y += h.kind === 'bats' && !up ? 0.3 : 0.25 + up * (11 + (i % 7) * 2.2 + Math.sin(time * 2 + i) * 1.4);
        if (h.kind === 'fish') y += 5 + (i % 9) * 1.4 + Math.sin(time + i) * 0.8;
        if (h.kind === 'jellies') y += 8 + (i % 6) * 5 + Math.sin(time * 0.5 + i) * 3;
        if (h.kind === 'grazers' && h.fear > 0) y += Math.abs(Math.sin(time * 8 + i)) * 0.5;
        o.position.set(x, y, z);
        o.rotation.set(0, yaw, 0);
        o.scale.setScalar(h.kind === 'jellies' ? s * 1.6 * (1 + Math.sin(time * 1.6 + i) * 0.12) : s * (h.kind === 'birds' ? 1.5 : h.kind === 'bats' ? 1.1 : h.kind === 'grazers' ? 1.25 : 1.2));
        this.put(mesh, n[h.kind]++, colors[i % colors.length]!);
        if (!flying || wings + 2 > MOST * 2) continue;
        const flap = up > 0 ? Math.sin(time * (h.kind === 'bats' ? 22 : 13) + i * 1.7) * 0.8 : 1.35;
        for (const side of [0, Math.PI]) {
          o.rotation.set(0, yaw + side, flap, 'YXZ');
          this.put(this.wings, wings++, colors[i % colors.length]!);
        }
        o.rotation.order = 'XYZ';
      }
    }
    for (const kind of Object.keys(NATURE) as AnimalKind[]) this.commit(this.bodies[kind], n[kind]);
    this.commit(this.wings, wings);
  }
}
