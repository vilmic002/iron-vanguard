import {
  AdditiveBlending, BoxGeometry, BufferAttribute, Color, CylinderGeometry, DynamicDrawUsage, Group, IcosahedronGeometry, InstancedBufferAttribute,
  InstancedBufferGeometry, InstancedMesh, Mesh, MeshBasicMaterial, MeshStandardMaterial, NormalBlending, Object3D, PointLight,
  ShaderMaterial, Vector3, type Texture,
} from 'three';
import { DECOY, SMOKE } from '../sim/abilities';
import { STACKS } from './boilers';
import type { Building } from '../sim/arena';
import type { BattleEvent, Projectile } from '../sim/battle';
import type { Mine } from '../sim/minefield';
import { alive, condition, sectionAlive, torsoPoint, type Unit } from '../sim/unit';
import { along, distance2d, towards, type Vec2, type Vec3 } from '../sim/vec';
import type { Terrain } from '../sim/terrain';
import type { WeaponSpec } from '../sim/weapons';
import { PLOT, strength, type Woods } from '../sim/woods';

const BEAM_LIFE = 0.42;
/** Length of a bolt of the rotary laser. It flies about 12 m in a frame, so it is seen as a streak and not as a line. */
const BOLT = 7;
/** Mines and decoys that are drawn at once */
const MINED = 120;
/**
 * Forest fire: sprites of flames and smoke at most, and what each burning plot gives off per second.
 * Smoke is what costs most, because many large sprites lie over each other. Fewer and larger ones look nearly the same from afar.
 */
const WILDFIRE = { flames: 420, smoke: 320, flame: 9, puff: 1.1, ember: 1.6 } as const;
const spread = (v: number) => (Math.random() * 2 - 1) * v;
const between = (a: number, b: number) => a + Math.random() * (b - a);

interface Particle {
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  size: number;
  growth: number;
  rotation: number;
  spin: number;
  r: number; g: number; b: number;
  alpha: number;
  gravity: number;
  drag: number;
  age: number;
  life: number;
}

/** Camera-facing sprites in one draw call. */
class SpriteBatch {
  readonly mesh: Mesh;
  private readonly list: Particle[] = [];
  private readonly place: InstancedBufferAttribute;
  private readonly tint: InstancedBufferAttribute;
  private readonly turn: InstancedBufferAttribute;
  private readonly geometry = new InstancedBufferGeometry();

  constructor(texture: Texture, private readonly max: number, frame: 0 | 1, additive: boolean, fog: { near: number; far: number }) {
    this.geometry.setAttribute('position', new BufferAttribute(new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0]), 3));
    this.geometry.setIndex([0, 1, 2, 0, 2, 3]);
    const attribute = (name: string, size: number) => {
      const a = new InstancedBufferAttribute(new Float32Array(max * size), size);
      a.setUsage(DynamicDrawUsage);
      this.geometry.setAttribute(name, a);
      return a;
    };
    this.place = attribute('place', 4);
    this.tint = attribute('tint', 4);
    this.turn = attribute('turn', 1);
    this.geometry.instanceCount = 0;
    this.mesh = new Mesh(this.geometry, new ShaderMaterial({
      transparent: true, depthWrite: false, blending: additive ? AdditiveBlending : NormalBlending,
      uniforms: { sheet: { value: texture }, fogNear: { value: fog.near }, fogFar: { value: fog.far } },
      vertexShader: /* glsl */ `
        attribute vec4 place; attribute vec4 tint; attribute float turn;
        varying vec2 vUv; varying vec4 vTint;
        uniform float fogNear, fogFar;
        void main() {
          vec4 p = viewMatrix * vec4(place.xyz, 1.0);
          float c = cos(turn), s = sin(turn);
          p.xy += mat2(c, s, -s, c) * position.xy * place.w;
          vUv = vec2((position.x + 0.5) * 0.5 + ${frame === 1 ? '0.5' : '0.0'}, position.y + 0.5);
          vTint = tint;
          vTint.a *= 1.0 - smoothstep(fogNear, fogFar, -p.z) * 0.85;
          // Fade out right in front of the camera.
          vTint.a *= smoothstep(1.5, 7.0, -p.z);
          gl_Position = projectionMatrix * p;
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D sheet; varying vec2 vUv; varying vec4 vTint;
        void main() {
          vec4 t = texture2D(sheet, vUv);
          gl_FragColor = vec4(vTint.rgb * t.rgb, vTint.a * t.a);
          #include <colorspace_fragment>
        }`,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = additive ? 6 : 5;
  }

  add(p: Particle): void {
    if (this.list.length >= this.max) this.list.shift();
    this.list.push(p);
  }

  update(dt: number): void {
    let n = 0;
    for (const p of this.list) {
      p.age += dt;
      if (p.age >= p.life) continue;
      const drag = Math.exp(-p.drag * dt);
      p.vx *= drag;
      p.vy = p.vy * drag - p.gravity * dt;
      p.vz *= drag;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.rotation += p.spin * dt;
      this.list[n] = p;
      const t = p.age / p.life;
      this.place.setXYZW(n, p.x, p.y, p.z, p.size + p.growth * p.age);
      this.tint.setXYZW(n, p.r, p.g, p.b, p.alpha * Math.min(1, p.age * 14 + 0.3) * (1 - t * t));
      this.turn.setX(n, p.rotation);
      n++;
    }
    this.list.length = n;
    this.geometry.instanceCount = n;
    this.place.needsUpdate = this.tint.needsUpdate = this.turn.needsUpdate = true;
  }
}

const STILL: Vec2 = { x: 0, z: 0 };
interface Style {
  color: number;
  /** Multiplies the colour; above 1 it glows. */
  power?: number;
  size: number;
  speed: number;
  life: number;
  growth?: number;
  lift?: number;
  gravity?: number;
  drag?: number;
  alpha?: number;
  scatter?: number;
}

/** Small lasers are red, medium ones green, large ones blue. */
export const LASER_COLORS = [0xff3522, 0x3dff55, 0x3f8cff] as const;
const HOT = new Color(0xc8a0ff);
export const beamColor = (w: WeaponSpec) => (w.shot === 'pulse' ? 0xb060ff : w.shot === 'beam' ? 0xff5a28 : w.shot === 'prism' ? 0xffffff : w.shot === 'rotary' ? 0xffb020 : w.shot === 'flame' ? 0xff8a30 : LASER_COLORS[w.damage < 5 ? 0 : w.damage < 10 ? 1 : 2]);

/** Where coolant leaves each mech: the grilles on its back, and the gaps between the torso and the arms. In torso space. */
const VENTS: Record<string, { back: Vec3; side: Vec3 }> = {
  lelek: { back: { x: 0.42, y: 0.98, z: 1.7 }, side: { x: 1.1, y: 1.1, z: 0.7 } },
  rys: { back: { x: 0.55, y: 1.35, z: 1.95 }, side: { x: 1.5, y: 1.6, z: 0.9 } },
  sakal: { back: { x: 0.72, y: 2.3, z: 2 }, side: { x: 1.8, y: 2.6, z: 1.1 } },
  kondor: { back: { x: 1, y: 1.95, z: 2.6 }, side: { x: 2.5, y: 2.2, z: 1.3 } },
  kolos: { back: { x: 1.05, y: 3.05, z: 2.65 }, side: { x: 2.6, y: 3.3, z: 1.6 } },
};

/** Beams, projectiles, explosions, smoke, dust, debris and flashes. */
export class Effects {
  readonly group = new Group();
  private readonly smoke: SpriteBatch;
  private readonly fire: SpriteBatch;
  /** Flames and smoke of a forest fire, apart from the others so that a large fire does not swallow explosions; null without living woods */
  private readonly blaze: SpriteBatch | null = null;
  private readonly haze: SpriteBatch | null = null;
  private readonly shells: InstancedMesh;
  /** Shine around the bolts of rotary lasers */
  private readonly bolts: InstancedMesh;
  private readonly debris: InstancedMesh;
  private readonly mined: InstancedMesh;
  private readonly chunks: { p: Vector3; v: Vector3; r: Vector3; size: number; age: number; life: number }[] = [];
  /** Angle of the barrel of a rotary laser that fires next */
  private turn = 0;
  private readonly beams: { core: Mesh<BoxGeometry, MeshBasicMaterial>; halo: Mesh<BoxGeometry, MeshBasicMaterial>; age: number; width: number; life: number }[] = [];
  private readonly lights: { light: PointLight; age: number; life: number; power: number }[] = [];
  private readonly o = new Object3D();
  private readonly timers = new Map<number, number>();
  private readonly color = new Color();
  /** The player looks out of the cockpit. */
  inside = false;
  /** Above 0 while coolant is being released */
  private venting = 0;

  constructor(sprites: Texture, fog: { near: number; far: number }, private readonly dust: number, living = false) {
    if (living) {
      this.haze = new SpriteBatch(sprites, WILDFIRE.smoke, 0, false, fog);
      this.blaze = new SpriteBatch(sprites, WILDFIRE.flames, 1, true, fog);
      this.group.add(this.haze.mesh, this.blaze.mesh);
    }
    this.smoke = new SpriteBatch(sprites, 900, 0, false, fog);
    this.fire = new SpriteBatch(sprites, 900, 1, true, fog);
    const pool = (mesh: InstancedMesh) => {
      mesh.instanceMatrix.setUsage(DynamicDrawUsage);
      mesh.setColorAt(0, this.color);
      mesh.count = 0;
      mesh.frustumCulled = false;
      return mesh;
    };
    this.shells = pool(new InstancedMesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial({ toneMapped: false }), 160));
    this.bolts = pool(new InstancedMesh(new IcosahedronGeometry(0.5, 2), new MeshBasicMaterial({ transparent: true, blending: AdditiveBlending, depthWrite: false, toneMapped: false }), 300));
    this.debris = pool(new InstancedMesh(new IcosahedronGeometry(1, 0), new MeshStandardMaterial({ roughness: 0.9, flatShading: true }), 120));
    this.mined = pool(new InstancedMesh(new CylinderGeometry(0.75, 1, 0.45, 10), new MeshStandardMaterial({ roughness: 0.6 }), MINED));
    this.group.add(this.smoke.mesh, this.fire.mesh, this.shells, this.bolts, this.debris, this.mined);
    for (let i = 0; i < 36; i++) {
      const make = () => {
        const mesh = new Mesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial({ transparent: true, blending: AdditiveBlending, depthWrite: false, fog: false, toneMapped: false }));
        mesh.visible = false;
        mesh.renderOrder = 7;
        this.group.add(mesh);
        return mesh;
      };
      this.beams.push({ core: make(), halo: make(), age: BEAM_LIFE, width: 1, life: BEAM_LIFE });
    }
    for (let i = 0; i < 3; i++) {
      const light = new PointLight(0xffffff, 0, 70, 1.6);
      this.group.add(light);
      this.lights.push({ light, age: 1, life: 1, power: 0 });
    }
  }

  private emit(batch: SpriteBatch, at: Vec3, count: number, s: Style, drift: Vec2 = STILL): void {
    this.color.set(s.color);
    const k = s.power ?? 1;
    for (let i = 0; i < count; i++) {
      const tone = between(0.8, 1.15) * k;
      const scatter = s.scatter ?? s.size * 0.4;
      batch.add({
        x: at.x + spread(scatter), y: at.y + spread(scatter), z: at.z + spread(scatter),
        vx: spread(s.speed) + drift.x, vy: spread(s.speed) * 0.8 + (s.lift ?? 0), vz: spread(s.speed) + drift.z,
        size: s.size * between(0.6, 1.3), growth: s.growth ?? 0, rotation: Math.random() * 6.28, spin: spread(0.8),
        r: this.color.r * tone, g: this.color.g * tone, b: this.color.b * tone, alpha: s.alpha ?? 1,
        gravity: s.gravity ?? 0, drag: s.drag ?? 1.8, age: 0, life: s.life * between(0.6, 1.25),
      });
    }
  }

  private flash(at: Vec3, color: number, power: number, life: number): void {
    const slot = this.lights.reduce((a, b) => (a.power * (1 - a.age / a.life) < b.power * (1 - b.age / b.life) ? a : b));
    slot.light.position.set(at.x, at.y + 1, at.z);
    slot.light.color.set(color);
    Object.assign(slot, { age: 0, life, power });
  }

  private sparks(at: Vec3, count: number, color = 0xffc060): void {
    this.emit(this.fire, at, count, { color, power: 2, size: 0.45, speed: 17, life: 0.45, gravity: 22, drag: 0.6, scatter: 0.2 });
  }

  private explosion(at: Vec3, scale: number, dark = true): void {
    this.flash(at, 0xffa050, 900 * scale, 0.35 + scale * 0.12);
    this.emit(this.fire, at, 1, { color: 0xffe0a0, power: 2.2, size: 9 * scale, speed: 0, life: 0.16 });
    this.emit(this.fire, at, Math.ceil(7 * scale), { color: 0xff7a20, power: 1.5, size: 3.2 * scale, speed: 6 * scale, life: 0.45, growth: 5 });
    this.sparks(at, Math.ceil(9 * scale));
    this.ring(at, scale);
    if (dark) this.emit(this.smoke, at, Math.ceil(5 * scale), { color: 0x2c2826, size: 2.6 * scale, speed: 3.5 * scale, life: 1.7, growth: 2.4, lift: 2.5, alpha: 0.8 });
  }

  /** Shock wave: a wheel of short streaks that races outwards. */
  private ring(at: Vec3, scale: number): void {
    if (scale < 0.6) return;
    const n = Math.min(26, Math.ceil(11 * scale));
    const turn = Math.random() * 6.28;
    this.color.set(0xffd8a0);
    for (let i = 0; i < n; i++) {
      const a = turn + (i / n) * 6.283;
      const v = 26 * Math.sqrt(scale);
      this.fire.add({
        x: at.x + Math.cos(a), y: at.y, z: at.z + Math.sin(a), vx: Math.cos(a) * v, vy: spread(1.5), vz: Math.sin(a) * v,
        size: 0.9 * scale, growth: 3, rotation: a, spin: 0, r: this.color.r * 1.7, g: this.color.g * 1.7, b: this.color.b * 1.7, alpha: 0.7, gravity: 0, drag: 3.4, age: 0, life: 0.38 + scale * 0.06,
      });
    }
  }

  private scatter(at: Vec3, count: number, size: number, speed: number): void {
    for (let i = 0; i < count && this.chunks.length < 120; i++) {
      this.chunks.push({
        p: new Vector3(at.x + spread(2), at.y + spread(2), at.z + spread(2)), v: new Vector3(spread(speed), between(0.3, 1.2) * speed, spread(speed)),
        r: new Vector3(spread(8), spread(8), spread(8)), size: size * between(0.4, 1.2), age: 0, life: between(1.6, 3),
      });
    }
  }

  handle(events: readonly BattleEvent[]): void {
    for (const e of events) {
      switch (e.type) {
        case 'fire':
          this.muzzle(e.spec, e.from, e.to);
          break;
        case 'impact':
          this.hit(e.spec, e.at, e.target !== null, e.building !== null, e.owner.mech);
          // Splinters
          if (e.tree && Math.random() < e.spec.damage / 6) this.scatter(e.at, 2, 0.2, 6);
          break;
        case 'mine':
          this.explosion(e.at, 1.15, true);
          break;
        case 'aiming':
          // A thin red line, so that there is time to step aside or to shoot first
          this.beam(e.from, e.to, 0xff2a18, 0.05, 0.14);
          break;
        case 'rifle':
          this.emit(this.fire, e.from, 1, { color: 0xffd070, power: 1.6, size: 0.7, speed: 0, life: 0.06, scatter: 0 });
          {
            // It ends short of the target, which may be the eye of the player.
            const l = Math.hypot(e.to.x - e.from.x, e.to.y - e.from.y, e.to.z - e.from.z);
            const k = 1 - 9 / Math.max(l, 10);
            this.tracer(e.from, { x: e.from.x + (e.to.x - e.from.x) * k, y: e.from.y + (e.to.y - e.from.y) * k, z: e.from.z + (e.to.z - e.from.z) * k }, false);
          }
          break;
        case 'fallen':
          this.emit(this.smoke, { ...e.at, y: e.at.y + 0.6 }, Math.min(8, e.count * 2), { color: this.dust, size: 1.3, speed: 3, life: 1, growth: 2, lift: 1.5, alpha: 0.5, scatter: 2 });
          break;
        case 'intercept':
          this.beam(torsoPoint(e.unit, { x: 0, y: 2, z: 0 }), e.at, 0xffe080, 0.35);
          this.explosion(e.at, 0.4, false);
          break;
        case 'section': {
          const side = e.section[0] === 'l' ? -1 : e.section[0] === 'r' ? 1 : 0;
          const at = torsoPoint(e.unit, { x: side * e.unit.chassis.radius * 0.8, y: e.section.endsWith('l') ? -2 : 1.5, z: 0 });
          this.explosion(at, 0.9);
          this.scatter(at, 9, 0.45, 11);
          break;
        }
        case 'disabled': {
          if (e.cause === 'surrender') break;
          const { y, z } = e.unit.chassis.eye;
          const at = torsoPoint(e.unit, { x: 0, y, z });
          this.explosion(at, 0.8);
          this.scatter(at, 7, 0.35, 12);
          break;
        }
        case 'toppled': {
          const { x, y, z } = e.unit.mech;
          this.dustCloud({ x, y: y + 1, z }, 16, 2.4);
          break;
        }
        case 'destroyed': {
          const { x, y, z } = e.unit.mech;
          const at = { x, y: y + e.unit.chassis.height * 0.6, z };
          const k = e.unit.chassis.kind === 'mech' ? 1.5 + e.unit.chassis.tons / 70 : 1.4;
          this.explosion(at, k);
          this.scatter(at, 30, 0.6, 19);
          this.emit(this.fire, at, 18, { color: 0xff6a18, power: 1.4, size: 4.5, speed: 9, life: 0.9, growth: 4, lift: 4 });
          this.emit(this.smoke, at, 16, { color: 0x1e1b1a, size: 5, speed: 6, life: 4, growth: 3, lift: 5, alpha: 0.85 });
          break;
        }
        case 'collapse': {
          const b = e.building;
          for (let i = 0; i < 26; i++) {
            this.emit(this.smoke, { x: b.x + spread(b.w / 2), y: b.y + Math.random() * b.h * 0.6, z: b.z + spread(b.d / 2) }, 1, { color: 0x8a8076, size: 8, speed: 5, life: 4.5, growth: 4, lift: 1, alpha: 0.75 });
          }
          const at = { x: b.x, y: b.y + b.h * 0.4, z: b.z };
          this.explosion(at, b.kind === 'fuel' ? 4 : 2.2);
          if (b.kind === 'fuel') {
            this.emit(this.fire, at, 30, { color: 0xff7818, power: 1.5, size: 8, speed: 13, life: 1.3, growth: 6, lift: 8 });
            this.emit(this.smoke, at, 22, { color: 0x161413, size: 8, speed: 7, life: 5, growth: 5, lift: 8, alpha: 0.9 });
          }
          this.scatter(at, 26, 0.9, 15);
          break;
        }
        case 'thud':
          this.dustCloud(e.at, Math.ceil(6 * e.weight) + 2, 2.4 * e.weight + 0.8);
          this.sparks(e.at, Math.ceil(8 * e.weight));
          break;
        case 'hook':
          if (e.what === 'hit') this.sparks(e.at, 9);
          else if (e.what === 'fire') this.emit(this.smoke, e.at, 3, { color: 0xb8bcc0, size: 1, speed: 2, life: 0.6, growth: 2, alpha: 0.4 });
          else if (e.what === 'drag') this.emit(this.smoke, e.at, 5, { color: this.dust, size: 2, speed: 3, life: 1.2, growth: 2, lift: 0.6, alpha: 0.45, scatter: 4 });
          else if (e.what === 'tight') this.emit(this.smoke, e.at, Math.ceil(e.force * 14), { color: this.dust, size: 2.2, speed: 7, life: 1.1, growth: 2.4, alpha: 0.5, scatter: 2 });
          else if (e.what === 'slam') {
            this.dustCloud(e.at, 6 + Math.ceil(e.force * 10), 1.4 + e.force * 1.6);
            this.scatter(e.at, 6 + Math.ceil(e.force * 12), 0.5, 9);
            this.sparks(e.at, 10);
          }
          else if (e.what === 'ice') this.emit(this.smoke, e.at, 10, { color: 0xe8f6ff, size: 2.4, speed: 5, life: 1.2, growth: 2, alpha: 0.6, scatter: 4 });
          break;
        case 'vortex':
          this.flash(e.at, 0xa060ff, 1600, 1.2);
          this.emit(this.fire, e.at, 26, { color: 0xa060ff, power: 1.8, size: 2.2, speed: 16, life: 1.4, drag: 2.5, scatter: 8 });
          break;
        case 'beast':
          if (e.what === 'warn') this.dustCloud(e.at, 14, 3);
          else {
            this.dustCloud(e.at, 40, 6);
            this.scatter(e.at, 34, 1.1, 20);
            this.emit(this.smoke, e.at, 26, { color: this.dust, size: 6, speed: 13, life: 3.4, growth: 4, lift: 14, gravity: 7, alpha: 0.8, scatter: 6 });
          }
          break;
        case 'step': {
          const { x, y, z } = e.unit.mech;
          this.emit(this.smoke, { x, y: y + 0.4, z }, 5, { color: this.dust, size: 1.7, speed: 3.4, life: 1.1, growth: 1.8, lift: 0.5, alpha: 0.42, scatter: 1.6 });
          break;
        }
        case 'claw': {
          const { x, y, z, heading } = e.unit.mech;
          const reach = e.unit.chassis.radius + (e.last ? 0 : 0.6);
          const at = { x: x - Math.sin(heading) * reach, y: y + (e.last ? 0.4 : e.unit.chassis.hip * 1.3), z: z - Math.cos(heading) * reach };
          if (!e.last) this.sparks(at, 4);
          this.emit(this.smoke, at, e.last ? 10 : 4, { color: this.dust, size: 1.3, speed: 2.6, life: 1, growth: 1.8, alpha: 0.45, scatter: 1.2 });
          break;
        }
        case 'land': {
          if (e.speed < 3) break;
          const { x, y, z } = e.unit.mech;
          this.emit(this.smoke, { x, y: y + 0.5, z }, 18, { color: this.dust, size: 2.6, speed: 8, life: 1.5, growth: 2.5, alpha: 0.55, scatter: 2 });
          break;
        }
        case 'flush':
          this.vent(e.unit);
          break;
        case 'flares': {
          const at = torsoPoint(e.unit, { x: 0, y: 3, z: 2 });
          this.emit(this.fire, at, 16, { color: 0xfff0c0, power: 2.4, size: 1.8, speed: 15, life: 2.6, lift: 13, gravity: 11, drag: 0.5, scatter: 1 });
          this.emit(this.smoke, at, 12, { color: 0xd8d4cc, size: 1.6, speed: 9, life: 2.4, growth: 2.6, lift: 8, alpha: 0.5 });
          this.flash(at, 0xfff0c0, 900, 0.8);
          break;
        }
        case 'device':
          if (e.device === 'smoke') this.screen(e.unit.mech);
          else if (e.device === 'repair') this.sparks(torsoPoint(e.unit, { x: 0, y: 2, z: 0 }), 14, 0x90d0ff);
          break;
        case 'decoy':
          // A ring of light that runs outwards with every call
          this.flash(e.at, 0xffc040, 220, 0.25);
          this.color.set(0xffb030);
          for (let i = 0; i < 18; i++) {
            const a = (i / 18) * 6.283;
            const [x, z] = [Math.cos(a), Math.sin(a)];
            this.fire.add({ x: e.at.x + x * 1.5, y: e.at.y + 1.6, z: e.at.z + z * 1.5, vx: x * 26, vy: 0, vz: z * 26, size: 1.1, growth: 1.5, rotation: a, spin: 0, r: this.color.r * 1.6, g: this.color.g * 1.6, b: this.color.b * 1.6, alpha: 0.8, gravity: 0, drag: 0.7, age: 0, life: 0.6 });
          }
          break;
        case 'pulse':
          this.flash(e.at, 0x80b8ff, 1600, 0.5);
          for (let i = 0; i < 46; i++) {
            const a = (i / 46) * 6.283;
            const to = { x: e.at.x + Math.cos(a) * 9, y: e.at.y + spread(2), z: e.at.z + Math.sin(a) * 9 };
            if (i % 4 === 0) this.beam(e.at, { x: e.at.x + Math.cos(a) * 34, y: e.at.y + spread(5), z: e.at.z + Math.sin(a) * 34 }, 0x70b0ff, 0.8, 0.25);
            this.color.set(0x70b8ff);
            this.fire.add({ ...to, vx: Math.cos(a) * 130, vy: 0, vz: Math.sin(a) * 130, size: 4, growth: 9, rotation: a, spin: 0, r: this.color.r * 1.6, g: this.color.g * 1.6, b: this.color.b * 1.6, alpha: 0.7, gravity: 0, drag: 0.7, age: 0, life: 0.75 });
          }
          break;
        case 'scan': {
          const at = torsoPoint(e.unit, { x: 0, y: 2, z: 0 });
          this.color.set(0x50ff90);
          for (let i = 0; i < 40; i++) {
            const a = (i / 40) * 6.283;
            this.fire.add({ x: at.x + Math.cos(a) * 6, y: at.y, z: at.z + Math.sin(a) * 6, vx: Math.cos(a) * 170, vy: 0, vz: Math.sin(a) * 170, size: 3, growth: 10, rotation: a, spin: 0, r: this.color.r, g: this.color.g, b: this.color.b, alpha: 0.4, gravity: 0, drag: 0, age: 0, life: 1.1 });
          }
          break;
        }
        case 'hologramOver': {
          const { x, y, z } = e.unit.mech;
          this.emit(this.fire, { x, y: y + e.unit.chassis.height * 0.5, z }, 26, { color: 0x60c0ff, power: 1.4, size: 1.6, speed: 5, life: 0.6, scatter: 3 });
          break;
        }
        case 'staggered':
          this.dustCloud(e.unit.mech, 12, 2.4);
          break;
        case 'absorbed':
          this.flash(torsoPoint(e.unit, { x: 0, y: 1, z: 0 }), 0x50a0ff, 260, 0.2);
          break;
        case 'shutdown':
          this.emit(this.smoke, torsoPoint(e.unit, { x: 0, y: 2.5, z: 1.5 }), 9, { color: 0xc8ccd0, size: 1.6, speed: 2, life: 2.2, growth: 2.4, lift: 3, alpha: 0.5 });
          break;
      }
    }
  }

  /** One simulation step of releasing coolant: jets of steam from the back and the sides, or steam rising past the canopy. */
  private vent(u: Unit): void {
    const start = this.venting <= 0;
    this.venting = 0.25;
    const { back, side } = VENTS[u.chassis.id] ?? VENTS.sakal!;
    const k = Math.max(0.95, u.chassis.height / 9.4);
    for (const s of [-1, 1]) {
      if (this.inside) {
        // At the edges of the view, so that the reticle stays clear
        const { y, z } = u.chassis.eye;
        if (start || Math.random() < 0.4) this.steam(u, { x: s * between(4.5, 7), y: y - 4, z: z - between(8, 11) }, { x: s * 0.5, y: 7, z: 2 }, { size: 1.6, growth: 2.6, life: 1.1, alpha: 0.4, drag: 0.8 });
        continue;
      }
      const jets = [[{ ...back, x: s * back.x }, { x: s * 9, y: 1, z: 13 }], [{ ...side, x: s * side.x }, { x: s * 15, y: 2, z: 5 }]] as const;
      for (const [at, v] of jets) {
        // A dense jet, and a cloud that hangs in the air where it ends
        for (let i = start ? 6 : 1; i > 0; i--) this.steam(u, at, v, { size: 0.8 * k, growth: 5 * k, life: 0.5, alpha: 0.8, drag: 2 });
        if (Math.random() < 0.16) this.steam(u, at, v, { size: 1.2 * k, growth: 2.4 * k, life: 1.9, alpha: 0.38, drag: 2.4 });
      }
    }
  }

  /** Coal smoke from the walkers of the plain; it stays behind them and gives them away above the fog. */
  stacks(units: readonly Unit[], dt: number): void {
    for (const u of units) {
      const at = STACKS[u.chassis.id];
      if (!at || u.team !== 1 || !alive(u) || u.shutdown || Math.random() > dt * (5 + Math.abs(u.mech.speed) * 0.7)) continue;
      const big = u.chassis.tons / 70;
      this.emit(this.smoke, torsoPoint(u, at), 1, { color: 0x35312c, size: 1.5 * big, speed: 0.7, life: 8, growth: 2 * big, lift: 3.6, drag: 0.4, alpha: 0.6, scatter: 0.2 });
    }
  }

  /** A puff of steam that leaves a moving mech at a point in the direction `v`, both in torso space. */
  private steam(u: Unit, at: Vec3, v: Vec3, p: Pick<Particle, 'size' | 'growth' | 'life' | 'alpha' | 'drag'>): void {
    const from = torsoPoint(u, at);
    const to = torsoPoint(u, { x: at.x + v.x + spread(1.6), y: at.y + v.y + spread(1.6), z: at.z + v.z + spread(1.6) });
    const { mech } = u;
    const [vx, vy, vz] = [to.x - from.x + mech.vx, to.y - from.y + mech.vy, to.z - from.z + mech.vz];
    // Several steps may fall into one frame; this keeps their puffs apart.
    const ahead = Math.random() / 40;
    this.color.set(0xe4f3ff);
    const { r, g, b } = this.color;
    const tone = between(0.95, 1.15);
    this.smoke.add({
      ...p, x: from.x + vx * ahead, y: from.y + vy * ahead, z: from.z + vz * ahead, vx, vy, vz, size: p.size * between(0.7, 1.3), life: p.life * between(0.7, 1.2),
      rotation: Math.random() * 6.28, spin: spread(1.5), r: r * tone, g: g * tone, b: b * tone, gravity: -2.5, age: 0,
    });
  }

  /** A wall of smoke that stands for a while. */
  private screen({ x, y, z }: Vec3): void {
    for (let i = 0; i < 64; i++) {
      const [a, r] = [Math.random() * 6.283, Math.sqrt(Math.random()) * SMOKE.radius * 0.85];
      this.emit(this.smoke, { x: x + Math.cos(a) * r, y: y + between(1, 11), z: z + Math.sin(a) * r }, 1, { color: 0xb4b8b8, size: 11, speed: 0.7, life: SMOKE.time * 1.05, growth: 0.6, lift: 0.05, drag: 0.3, alpha: 0.62, scatter: 1 });
    }
  }

  /** A bubble of molten rock bursts. */
  spit(at: Vec3): void {
    this.emit(this.fire, at, 6, { color: 0xff6a18, power: 1.8, size: 1.1, speed: 5, life: 1.1, lift: 9, gravity: 12, drag: 0.4 });
  }

  private muzzle(w: WeaponSpec, from: Vec3, to: Vec3): void {
    const level = w.level ?? 1;
    switch (w.shot) {
      case 'beam': {
        // From dull red to violet white while the emitter warms up; it flickers around its core.
        const warm = w.ray ?? 0;
        const color = this.color.set(0xff3a18).lerp(HOT, warm).getHex();
        this.beam(from, to, color, (0.5 + warm * 0.9) * (0.55 + 0.45 * level), 0.14);
        const [far, wild] = [Math.hypot(to.x - from.x, to.z - from.z), 0.35 + warm * 0.5];
        let last = from;
        for (let i = 1; i <= 3; i++) {
          const k = Math.min(1, (i * 22) / far);
          const next = { x: from.x + (to.x - from.x) * k + spread(wild), y: from.y + (to.y - from.y) * k + spread(wild), z: from.z + (to.z - from.z) * k + spread(wild) };
          this.beam(last, next, color, 0.22, 0.12);
          last = next;
        }
        this.emit(this.fire, from, 1, { color, power: 1.6, size: 2 + warm * 2, speed: 0.4, life: 0.16 });
        this.flash(from, color, 120 + warm * 260, 0.16);
        break;
      }
      case 'rotary': {
        // The bolts themselves are drawn on their way; here only the barrel flashes that is on top.
        const warm = w.ray ?? 0;
        const { dir } = towards(from, to);
        this.turn += 1.05;
        const [s, c] = [Math.sin(this.turn) * 0.2, Math.cos(this.turn) * 0.2];
        const start = { x: from.x + c * dir.z, y: from.y + s, z: from.z - c * dir.x };
        this.emit(this.fire, start, 2, { color: 0xffb040, power: 1.8, size: 1.5 + warm * 1.3, speed: 0.5, life: 0.07 });
        this.emit(this.fire, start, 1 + Math.round(warm * 2), { color: 0xffa030, power: 1.6, size: 0.35, speed: 7, life: 0.3, drag: 2 });
        if (warm > 0.6 && Math.random() < 0.25) this.emit(this.smoke, from, 1, { color: 0xd8d4cc, size: 0.8, speed: 1, life: 1.1, growth: 2, lift: 3, alpha: 0.3 });
        this.flash(from, 0xffb040, 90 + warm * 200, 0.09);
        break;
      }
      case 'prism': {
        const color = this.color.setHSL(((w.ray ?? 1) - 1) / 8.5, 1, 0.55).getHex();
        this.beam(from, to, color, 1.05, 0.55);
        this.emit(this.fire, from, 1, { color, power: 1.5, size: 3, speed: 1.4, life: 0.4, growth: 2 });
        if (w.ray === 4) this.flash(from, 0xffffff, 520, 0.4);
        break;
      }
      case 'lance':
        this.beam(from, to, 0xc8f0ff, 0.5 + level * 0.9, 0.5);
        this.beam(from, to, 0x3f7dff, 1.2 + level * 1.6, 0.22);
        for (let i = 1; i < 8; i++) this.emit(this.fire, along(from, towards(from, to).dir, i * 7), 2, { color: 0x70b0ff, power: 1.2, size: 2.4, speed: 3, life: 0.5, growth: 2, alpha: 0.6 });
        this.emit(this.smoke, from, 6, { color: 0xb8c4d0, size: 1.6, speed: 5, life: 1, growth: 3, alpha: 0.4 });
        this.flash(from, 0xa0d0ff, 900 * level, 0.3);
        break;
      case 'flame': {
        const { dir, distance } = towards(from, to);
        for (let i = 0; i < 4; i++) {
          this.color.set(i ? 0xff7a1c : 0xffd070);
          const [v, wild] = [between(52, 74), 5];
          this.fire.add({
            x: from.x, y: from.y, z: from.z, vx: dir.x * v + spread(wild), vy: dir.y * v + spread(wild) + 2, vz: dir.z * v + spread(wild), size: 1.1, growth: 9 * level, rotation: Math.random() * 6.28, spin: spread(3),
            r: this.color.r * 1.6, g: this.color.g * 1.6, b: this.color.b * 1.6, alpha: 0.75, gravity: -3, drag: 0.9, age: 0, life: Math.min(1, distance / 60 + 0.12),
          });
        }
        if (Math.random() < 0.4) this.emit(this.smoke, along(from, dir, Math.min(distance, 38)), 1, { color: 0x2a2624, size: 3, speed: 3, life: 1.4, growth: 3, lift: 5, alpha: 0.4 });
        this.flash(from, 0xff8030, 260, 0.16);
        break;
      }
      case 'cryo': {
        const { dir, distance } = towards(from, to);
        for (let i = 0; i < 4; i++) {
          const v = between(55, 80);
          this.smoke.add({
            x: from.x, y: from.y, z: from.z, vx: dir.x * v + spread(5), vy: dir.y * v + spread(5), vz: dir.z * v + spread(5), size: 1, growth: 8 * level, rotation: Math.random() * 6.28, spin: spread(3),
            r: 0.82, g: 0.93, b: 1, alpha: 0.42, gravity: 2, drag: 0.9, age: 0, life: Math.min(1.1, distance / 66 + 0.14),
          });
        }
        this.flash(from, 0x90d8ff, 160, 0.14);
        break;
      }
      case 'pulsar': {
        // Rings that grow on their way
        const { dir } = towards(from, to);
        for (let i = 1; i < 9; i++) {
          const at = along(from, dir, i * 13);
          for (let k = 0; k < 7; k++) {
            const a = k * 0.9 + i;
            this.color.set(0xffd890);
            this.fire.add({ x: at.x, y: at.y, z: at.z, vx: Math.cos(a) * dir.z * i * 5 + dir.x * 20, vy: Math.sin(a) * i * 5, vz: -Math.cos(a) * dir.x * i * 5 + dir.z * 20, size: 1.2, growth: 4, rotation: a, spin: 0, r: this.color.r, g: this.color.g, b: this.color.b, alpha: 0.4, gravity: 0, drag: 1.5, age: 0, life: 0.45 });
          }
        }
        this.flash(from, 0xffd080, 420, 0.25);
        break;
      }
      case 'vortex':
        this.emit(this.fire, from, 5, { color: 0xa060ff, power: 2, size: 3, speed: 2, life: 0.3 });
        this.flash(from, 0xa060ff, 480, 0.3);
        break;
      case 'blade':
        this.flash(to, 0x60d8ff, 700 * level, 0.25);
        break;
      case 'saw':
        if (Math.random() < 0.3) this.emit(this.smoke, from, 1, { color: 0x3a3836, size: 0.7, speed: 1, life: 0.8, growth: 1.6, lift: 2, alpha: 0.4 });
        break;
      case 'hammer':
        break;
      case 'laser':
      case 'pulse': {
        const color = beamColor(w);
        this.beam(from, to, color, w.shot === 'pulse' ? 0.9 : 0.55 + w.size * 0.55, w.shot === 'pulse' ? 0.16 : BEAM_LIFE);
        this.emit(this.fire, from, 2, { color, power: 1.8, size: 1.8 + w.size, speed: 0.3, life: 0.26 });
        this.emit(this.fire, from, 3, { color, power: 0.5, size: 2.6, speed: 1.8, life: 0.8, growth: 3.5, alpha: 0.35 });
        this.flash(from, color, 160 + w.size * 160, 0.32);
        break;
      }
      case 'arc': {
        // A jagged bolt with a few side branches
        const steps = 7;
        let last = from;
        for (let i = 1; i <= steps; i++) {
          const k = i / steps;
          const wild = i < steps ? 2.6 : 0;
          const next = { x: from.x + (to.x - from.x) * k + spread(wild), y: from.y + (to.y - from.y) * k + spread(wild), z: from.z + (to.z - from.z) * k + spread(wild) };
          this.beam(last, next, 0x70b8ff, 0.7, 0.2);
          last = next;
        }
        this.emit(this.fire, from, 3, { color: 0x80c0ff, power: 2, size: 2.6, speed: 2, life: 0.2 });
        this.flash(from, 0x80b8ff, 420, 0.25);
        break;
      }
      case 'scatter':
        this.tracer(from, to, true);
        this.emit(this.fire, from, 1, { color: 0xffc060, power: 2, size: 2.4, speed: 2, life: 0.09 });
        this.emit(this.smoke, from, 1, { color: 0x8a8680, size: 1.1, speed: 2.5, life: 0.8, growth: 2, alpha: 0.3 });
        break;
      case 'bullet': {
        const heavy = w.size > 1;
        this.emit(this.fire, from, 1, { color: 0xffd070, power: 1.9, size: heavy ? 2 : 1.3, speed: 0, life: 0.06 });
        if (heavy || Math.random() < 0.6) this.tracer(from, to, heavy);
        if (heavy) this.flash(from, 0xffb050, 70, 0.07);
        break;
      }
      case 'plasma':
        this.emit(this.fire, from, 3, { color: 0x5aa8ff, power: 2, size: 3.4, speed: 1, life: 0.2 });
        this.flash(from, 0x60a0ff, 380, 0.25);
        break;
      case 'slug':
        this.emit(this.fire, from, 2, { color: 0x9ac0ff, power: 2, size: 3, speed: 1, life: 0.14 });
        this.beam(from, to, 0xa0c4ff, 0.5, 0.16);
        break;
      default: {
        const big = w.shot === 'shell' ? w.size * 0.55 : 0.7;
        this.emit(this.fire, from, 2, { color: 0xffb040, power: 2, size: 2.3 * big, speed: 1.4, life: 0.1 });
        this.emit(this.smoke, from, 2, { color: 0x8a8680, size: 1.2 * big, speed: 1.6, life: 0.9, growth: 2, alpha: 0.45, lift: 0.6 });
        if (w.shot === 'shell') this.flash(from, 0xffb060, 160 * big, 0.12);
      }
    }
  }

  /** Mines and decoys. Those of the player blink; those of the enemy are buried, and only `glow` above 0 makes them stand out, in the thermal view. */
  mines(all: readonly Mine[], decoys: readonly (Vec3 & { age: number })[], eye: Vec2, seen: number, glow: number): void {
    const { o } = this;
    // From farther away they are too small to be seen.
    const list = all.filter((m) => m.team === 0 || Math.hypot(m.x - eye.x, m.z - eye.z) < seen);
    const n = Math.min(MINED - 8, list.length);
    for (let i = 0; i < n; i++) {
      const m = list[i]!;
      const fall = Math.max(0, 1 - m.age * 2.5) ** 2 * 20;
      const buried = m.team === 1;
      o.position.set(m.x, m.y + (!buried ? 0.25 : glow ? 0.35 : -0.02) + fall, m.z);
      o.rotation.set(0, i, 0);
      // Only the loose earth above it, a little darker than the ground around
      if (buried && !glow) o.scale.set(1.5, 0.3, 1.3);
      else o.scale.setScalar(buried ? 1.25 : 1);
      o.updateMatrix();
      this.mined.setMatrixAt(i, o.matrix);
      this.mined.setColorAt(i, buried ? (glow ? this.color.setRGB(glow, glow, glow) : this.color.set(this.dust).multiplyScalar(0.62)) : this.color.set(0x4a4c40));
      if (!buried && m.age > 1.2 && (m.age + i * 0.13) % 1 < 0.06) this.emit(this.fire, { x: m.x, y: m.y + 0.8, z: m.z }, 1, { color: 0xff3020, power: 1.8, size: 1.3, speed: 0, life: 0.22, scatter: 0 });
    }
    const boxes = Math.min(MINED - n, decoys.length);
    for (let i = 0; i < boxes; i++) {
      const d = decoys[i]!;
      o.position.set(d.x, d.y + 0.6, d.z);
      // It tumbles through the air and then lies still.
      const turn = Math.max(0, DECOY.flight - d.age) * 9;
      o.rotation.set(turn, i, turn * 0.6);
      o.scale.set(1.1, 2.6, 1.1);
      o.updateMatrix();
      this.mined.setMatrixAt(n + i, o.matrix);
      this.mined.setColorAt(n + i, this.color.set(0xc08a20));
    }
    this.commit(this.mined, n + boxes);
  }

  /** Exhaust of the dropship. */
  thrust(at: Vec3, scale: number): void {
    this.emit(this.fire, at, 2, { color: 0x80b8ff, power: 1.8, size: 2.4 * scale, speed: 1, life: 0.2, lift: -26 * scale, scatter: 0.3 });
    this.emit(this.fire, { ...at, y: at.y - 2 * scale }, 2, { color: 0xff8a38, power: 1.3, size: 2 * scale, speed: 1.6, life: 0.36, lift: -26 * scale, scatter: 0.4 });
  }

  /** Flame of a large engine that points in any direction */
  exhaust(at: Vec3, dir: Vec3, scale: number): void {
    const push = 26 * scale;
    for (const [color, power, size, life, back] of [[0x9cc4ff, 2, 2.2, 0.16, 0], [0xff8a38, 1.2, 1.9, 0.32, 1.6]] as const) {
      const from = { x: at.x + dir.x * back * scale, y: at.y + dir.y * back * scale, z: at.z + dir.z * back * scale };
      this.emit(this.fire, from, 2, { color, power, size: size * scale, speed: 1.4, life, lift: dir.y * push, scatter: 0.3 }, { x: dir.x * push, z: dir.z * push });
    }
  }

  /** An explosion or a light that no weapon has made */
  burst(at: Vec3, scale: number): void {
    this.explosion(at, scale);
  }

  shine(at: Vec3, color: number, power: number, life: number): void {
    this.flash(at, color, power, life);
  }

  /** The fire and the smoke of an engine that lifts a ship; near the ground they spread to all sides. */
  billow(at: Vec3, ground: number, power: number, scale: number): void {
    const up = at.y - ground;
    if (up < 140) {
      for (let i = 0; i < 5; i++) {
        const a = Math.random() * 6.28;
        const push = (30 + Math.random() * 26) * power;
        this.emit(this.smoke, { x: at.x + Math.sin(a) * 9 * scale, y: ground + 2, z: at.z + Math.cos(a) * 9 * scale }, 1, { color: 0xb9b2a0, size: 9 * scale, speed: 3, life: 3.4, growth: 7, lift: 3, alpha: 0.42 * power, drag: 0.9, scatter: 4 }, { x: Math.sin(a) * push, z: Math.cos(a) * push });
      }
      this.emit(this.fire, { x: at.x, y: ground + 3, z: at.z }, 3, { color: 0xff8a38, power: 1.4 * power, size: 7 * scale, speed: 16, life: 0.5, lift: 4, scatter: 8 * scale });
    } else this.emit(this.smoke, { x: at.x, y: at.y - 40, z: at.z }, 2, { color: 0xa8a493, size: 13 * scale, speed: 2, life: 5, growth: 3, lift: -8, alpha: 0.34, drag: 0.4, scatter: 6 });
  }

  dustCloud(at: Vec3, count: number, size: number): void {
    this.emit(this.smoke, at, count, { color: this.dust, size, speed: size * 4, life: 1.8, growth: 3, lift: 1, alpha: 0.4, scatter: size });
  }

  /** A glowing round that flies most of the way within one or two frames. */
  private tracer(from: Vec3, to: Vec3, heavy: boolean): void {
    const [dx, dy, dz] = [to.x - from.x, to.y - from.y, to.z - from.z];
    const a = Math.random() * 0.45;
    const b = Math.min(1, a + 0.3 + Math.random() * 0.3);
    const point = (k: number) => ({ x: from.x + dx * k, y: from.y + dy * k, z: from.z + dz * k });
    this.beam(point(a), point(b), heavy ? 0xffa030 : 0xffc860, heavy ? 0.34 : 0.17, heavy ? 0.08 : 0.06);
  }

  /** Now and then a round glances off and flies on somewhere else. */
  private ricochet(at: Vec3, from: Vec2, chance: number): void {
    if (Math.random() > chance) return;
    const l = Math.hypot(at.x - from.x, at.z - from.z) || 1;
    const [x, z] = [(at.x - from.x) / l + spread(1.1), (at.z - from.z) / l + spread(1.1)];
    this.beam(at, { x: at.x + x * 14, y: at.y + between(2, 11), z: at.z + z * 14 }, 0xffc050, 0.08, 0.09);
  }

  /** Splinters that fly on through the target, away from the shooter. */
  private spray(at: Vec3, from: Vec2, count: number, color: number, speed: number): void {
    const l = Math.hypot(at.x - from.x, at.z - from.z) || 1;
    const [x, z] = [(at.x - from.x) / l, (at.z - from.z) / l];
    this.emit(this.fire, at, count, { color, power: 2.2, size: 0.55, speed: speed * 0.28, life: 0.55, gravity: 14, drag: 0.7, lift: speed * 0.12, scatter: 0.2 }, { x: x * speed, z: z * speed });
  }

  private hit(w: WeaponSpec, at: Vec3, metal: boolean, building: boolean, from: Vec2): void {
    const level = w.level ?? 1;
    switch (w.shot) {
      case 'beam':
        this.sparks(at, 3, 0xffc090);
        this.emit(this.fire, at, 1, { color: 0xff9a50, power: 1.8, size: 1.8 + (w.ray ?? 0) * 1.6, speed: 0.6, life: 0.2 });
        if (Math.random() < 0.5) this.emit(this.smoke, at, 1, { color: 0x4a4540, size: 1.1, speed: 1, life: 1.2, growth: 1.8, lift: 2, alpha: 0.5 });
        return;
      case 'rotary':
        this.sparks(at, metal ? 3 : 1, 0xffd080);
        this.emit(this.fire, at, 1, { color: 0xffc060, power: 1.9, size: 1.5 + (w.ray ?? 0), speed: 0.4, life: 0.12 });
        if (Math.random() < 0.2) this.emit(this.smoke, at, 1, { color: 0x4a4540, size: 1.1, speed: 1, life: 1.2, growth: 1.8, lift: 2, alpha: 0.5 });
        return;
      case 'prism':
        this.emit(this.fire, at, 3, { color: this.color.setHSL(((w.ray ?? 1) - 1) / 8.5, 1, 0.55).getHex(), power: 1.7, size: 2.2, speed: 3, life: 0.35, growth: 2 });
        if (metal) this.sparks(at, 3);
        return;
      case 'cryo':
        this.emit(this.smoke, at, 1, { color: 0xdff4ff, size: 2.4, speed: 2, life: 0.9, growth: 2, alpha: 0.5 });
        return;
      case 'pulsar':
        this.sparks(at, 10, 0xffe0a0);
        this.dustCloud(at, 4, 1.6);
        return;
      case 'vortex':
        return;
      case 'disc':
        this.sparks(at, 9, 0xffd060);
        return;
      case 'thermite':
        this.emit(this.fire, at, 6, { color: 0xffe0a0, power: 2.2, size: 1.6, speed: 5, life: 0.8, lift: 3, gravity: 6 });
        this.sparks(at, 14, 0xfff0c0);
        return;
      case 'buster':
        this.explosion(at, 2.4);
        this.scatter(at, 16, 0.7, 15);
        return;
      case 'torpedo':
        this.explosion(at, 1.2, false);
        this.emit(this.smoke, at, 12, { color: 0xd0e8f0, size: 1.4, speed: 6, life: 1.6, growth: 1.6, lift: 6, alpha: 0.5 });
        return;
      case 'flame':
        this.emit(this.fire, at, 1, { color: 0xff7a20, power: 1.3, size: 3, speed: 2, life: 0.6, growth: 2, lift: 3, scatter: 1.4 });
        return;
      case 'blade':
        this.flash(at, 0x70d8ff, 900 * level, 0.3);
        this.sparks(at, Math.ceil(26 * level), 0xa0e8ff);
        this.emit(this.fire, at, 5, { color: 0x60c8ff, power: 1.8, size: 2.6, speed: 5, life: 0.3, growth: 3 });
        this.emit(this.smoke, at, 3, { color: 0x4a4540, size: 1.6, speed: 2, life: 1.6, growth: 2, lift: 2, alpha: 0.5 });
        return;
      case 'saw':
        this.sparks(at, 7, 0xffb050);
        if (Math.random() < 0.3) this.scatter(at, 1, 0.18, 8);
        if (Math.random() < 0.25) this.flash(at, 0xffa040, 200, 0.12);
        return;
      case 'hammer':
        this.explosion(at, 0.6 + level * 0.7, false);
        this.scatter(at, Math.ceil(8 * level), 0.4, 12);
        this.dustCloud(at, 6, 1.8);
        return;
      case 'lance':
        this.explosion(at, 0.7 + level * 0.5, false);
        this.sparks(at, 14, 0xa0d8ff);
        return;
      case 'arc':
        this.flash(at, 0x80b8ff, 420, 0.25);
        this.sparks(at, 16, 0xa0d0ff);
        return;
      case 'mortar':
        this.explosion(at, 1.35);
        this.scatter(at, 5, 0.35, 9);
        if (!metal) this.emit(this.smoke, at, 6, { color: this.dust, size: 3, speed: 5, life: 1.8, growth: 3, lift: 6, alpha: 0.6 });
        return;
      case 'scatter':
      case 'bullet':
        if (metal) {
          this.sparks(at, w.size > 1 ? 5 : 2);
          this.emit(this.fire, at, 1, { color: 0xffd890, power: 2, size: w.size > 1 ? 2.1 : 1.1, speed: 0, life: 0.09 });
          this.ricochet(at, from, w.size > 1 ? 0.3 : 0.15);
        } else if (building) {
          this.sparks(at, 2);
          this.ricochet(at, from, 0.12);
        } else if (w.size > 1 || Math.random() < 0.6) this.emit(this.smoke, at, 1, { color: this.dust, size: w.size > 1 ? 1.1 : 0.8, speed: 0.6, life: 0.75, growth: 2.2, lift: w.size > 1 ? 7 : 5, alpha: 0.6, scatter: 0.1 });
        return;
      case 'laser':
      case 'pulse':
        {
          // A white hot point, drops of molten metal and a puff of vapour, all of them after the strength of the laser
          const k = Math.min(1.4, w.damage / 10);
          this.emit(this.fire, at, 1, { color: 0xfff4e0, power: 2.6, size: 1.2 + k * 2.2, speed: 0, life: 0.13, scatter: 0 });
          this.emit(this.fire, at, 2, { color: 0xffa050, power: 1.8, size: 1.3 + k * 1.3, speed: 1 + k * 2, life: 0.32, growth: 1 + k * 2 });
          this.sparks(at, Math.round((metal ? 5 : 2) + k * 5));
          this.emit(this.fire, at, Math.round(2 + k * 6), { color: 0xff8a30, power: 2, size: 0.6 + k * 0.25, speed: 6 + k * 4, life: 0.8, lift: 4, gravity: 20, drag: 0.3, scatter: 0.2 });
          this.flash(at, 0xffa060, 90 + 260 * k, 0.16 + k * 0.1);
          this.emit(this.smoke, at, k > 0.6 ? 3 : 1, { color: 0x8a8580, size: 0.9 + k, speed: 1.5 + k * 2, life: 1 + k * 0.5, growth: 2.4, lift: 2.5, alpha: 0.42 });
        }
        return;
      case 'plasma':
        this.flash(at, 0x60a8ff, 700, 0.3);
        this.emit(this.fire, at, 8, { color: 0x4a98ff, power: 2, size: 3.4, speed: 6, life: 0.4, growth: 3 });
        this.sparks(at, 12, 0x90c8ff);
        return;
      case 'slug': {
        // It goes right through: a short flash and a long spray, no ball of fire
        const k = w.damage / 25;
        this.flash(at, 0xd0e4ff, 420 * k, 0.18);
        this.emit(this.fire, at, 1, { color: 0xeaf4ff, power: 2.6, size: 2.6 + k * 1.4, speed: 0, life: 0.1, scatter: 0 });
        this.spray(at, from, Math.round(9 + k * 9), metal || building ? 0xffd8a0 : 0xffb070, 24 + k * 10);
        this.emit(this.smoke, at, 3, { color: metal || building ? 0x55504a : this.dust, size: 1.3 + k * 0.5, speed: 3, life: 1.2, growth: 2.6, lift: metal || building ? 2 : 8, alpha: 0.55 });
        if (!metal) this.scatter(at, 3, 0.25, 9);
        return;
      }
      default:
        if (w.shot === 'shell' && w.damage > 12) {
          // The heavy cannon tears up earth and plates.
          this.scatter(at, metal ? 4 : 8, 0.4, 11);
          if (!metal) this.emit(this.smoke, at, 5, { color: building ? 0x8a8278 : this.dust, size: 2.2, speed: 3, life: 1.7, growth: 3, lift: 11, alpha: 0.65 });
        }
        this.explosion(at, w.shot === 'shell' ? 0.35 + w.size * 0.22 + (w.damage > 12 ? 0.3 : 0) : 0.42, w.shot !== 'guided' || Math.random() < 0.5);
        if (!metal) this.emit(this.smoke, at, 2, { color: building ? 0x8a8278 : this.dust, size: 1.5, speed: 3, life: 1.3, growth: 2.6, lift: 4, alpha: 0.6 });
    }
  }

  private beam(from: Vec3, to: Vec3, color: number, width: number, life = BEAM_LIFE): void {
    const b = this.beams.reduce((oldest, x) => (x.age > oldest.age ? x : oldest));
    b.age = BEAM_LIFE - life;
    b.width = width;
    b.life = life;
    const length = Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z);
    for (const mesh of [b.core, b.halo]) {
      mesh.position.set((from.x + to.x) / 2, (from.y + to.y) / 2, (from.z + to.z) / 2);
      mesh.lookAt(to.x, to.y, to.z);
      mesh.scale.z = length;
    }
    b.halo.material.color.set(color);
    b.core.material.color.set(color).lerp(this.color.set(0xffffff), 0.75);
  }

  /** Columns of yellow steam; the far ones are drawn with fewer and larger clouds. */
  vents(list: readonly (Vec2 & { radius: number })[], terrain: Terrain, eye: Vec2, dt: number): void {
    for (const v of list) {
      const far = Math.hypot(v.x - eye.x, v.z - eye.z);
      if (far > 900 || Math.random() > dt * (far < 260 ? 3.2 : 1.3)) continue;
      this.emit(this.smoke, { x: v.x, y: terrain.height(v.x, v.z) + 0.5, z: v.z }, 1, { color: 0xb2bd6a, size: far < 260 ? 2.4 : 4, speed: 0.6, life: 6.5, growth: 2.8, lift: 6.5, drag: 0.1, alpha: 0.4, scatter: 0.8 });
    }
  }

  /** Smoke and fire from buildings that are badly damaged. */
  buildings(list: readonly Building[], dt: number): void {
    for (const b of list) {
      // Smokestacks work until somebody shoots them down.
      if (b.kind === 'stack' && !b.dead && Math.random() < dt * 2.2) {
        this.emit(this.smoke, { x: b.x, y: b.y + b.h + 1.5, z: b.z }, 1, { color: 0x8d8a88, size: 4.5, speed: 0.6, life: 8, growth: 2.4, lift: 3.4, drag: 0.12, alpha: 0.34, scatter: 0.6 });
      }
      if (b.kind === 'cooler' && !b.dead && !b.idle && Math.random() < dt * 1.5) this.emit(this.smoke, { x: b.x, y: b.y + b.h + 2, z: b.z }, 1, { color: 0xb4bfa4, size: 6, speed: 0.7, life: 9, growth: 2.6, lift: 4.2, drag: 0.1, alpha: 0.24, scatter: 2 });
      const left = b.hp / b.maxHp;
      if (left > 0.65 || (b.dead && b.kind !== 'fuel')) continue;
      if (Math.random() > dt * (b.dead ? 5 : 12 * (1 - left))) continue;
      const at = { x: b.x + spread(b.w * 0.4), y: b.y + (b.dead ? 1 : b.h * (0.55 + Math.random() * 0.45)), z: b.z + spread(b.d * 0.4) };
      this.emit(this.smoke, at, 1, { color: 0x24211f, size: 3.2, speed: 0.8, life: 4, growth: 2.2, lift: 4, alpha: 0.7, drag: 0.5 });
      if (left < 0.4) this.emit(this.fire, at, 2, { color: 0xff7020, power: 1.3, size: 2.6, speed: 0.9, life: 0.8, lift: 3 });
    }
  }

  /** Flames, smoke and embers of burning woods. Many burning plots share what there is; the nearest ones get most of it. */
  wildfire(woods: Woods, eye: Vec2, dt: number): void {
    const { blaze, haze } = this;
    if (!blaze || !haze || dt <= 0) return;
    const drift = { x: woods.blows.x * woods.wind.strength * 7, z: woods.blows.z * woods.wind.strength * 7 };
    const plots = woods.burning.map((plot) => {
      const d = distance2d(plot, eye);
      return { plot, d, power: strength(plot), share: d < 45 ? 1 : Math.max(0.3, 45 / d) };
    });
    // How many would be alive at once if every plot got all it wants
    const total = plots.reduce((sum, p) => sum + p.power * p.share, 0);
    const flames = Math.min(1, (WILDFIRE.flames * 0.8) / (total * WILDFIRE.flame * 0.95 + 1));
    const puffs = Math.min(1, (WILDFIRE.smoke * 0.85) / (total * WILDFIRE.puff * 6.5 + 1));
    const often = (perSecond: number) => Math.floor(perSecond * dt + Math.random());
    const style = (batch: SpriteBatch, at: Vec3, s: Style) => this.emit(batch, at, 1, s, drift);
    for (const { plot, d, power, share } of plots) {
      const place = (): Vec3 => ({ x: plot.x + spread(PLOT / 2), y: plot.y, z: plot.z + spread(PLOT / 2) });
      // Fewer flames far away, but larger ones
      const grown = share ** -0.6;
      for (let n = often(WILDFIRE.flame * power * share * flames); n > 0; n--) {
        const tree = Math.random() < 0.6 ? plot.trees[Math.floor(Math.random() * plot.trees.length)] : undefined;
        const high = tree && !tree.fallen ? tree.height * (0.1 + Math.random() * (tree.burnt ? 0.4 : 0.8)) : 0.8;
        const at = tree ? { x: tree.x, y: tree.y + high, z: tree.z } : place();
        style(blaze, { ...at, y: at.y + (tree ? 0 : Math.random() * 2.5) }, {
          color: Math.random() < 0.35 ? 0xffa030 : 0xff6414, power: 1.35, size: between(3.2, 5.6) * grown * (0.5 + 0.5 * power), speed: 0.9, life: 0.95, growth: 1.6, lift: 5.5, drag: 0.5, alpha: 0.85, scatter: tree ? 1.3 : 1,
        });
      }
      for (let n = often(WILDFIRE.puff * power * share * puffs * (d < 30 ? 0.45 : 1)); n > 0; n--) {
        const at = place();
        style(haze, { ...at, y: at.y + between(5, 13) }, {
          color: Math.random() < 0.5 ? 0x3a3430 : 0x57504a, size: 7 * grown, speed: 0.8, life: 6.5, growth: 2.3 * grown, lift: 5, drag: 0.12, alpha: d < 30 ? 0.3 : 0.5, scatter: 2,
        });
      }
      if (d < 130) for (let n = often(WILDFIRE.ember * power); n > 0; n--) {
        const at = place();
        style(blaze, { ...at, y: at.y + between(1, 9) }, { color: 0xffb050, power: 2.2, size: 0.4, speed: 2.5, life: 2.4, lift: 7, drag: 0.4 });
      }
    }
    blaze.update(dt);
    haze.update(dt);
  }

  /** Trail of a part that has been torn off. */
  burning(at: Vec3): void {
    this.emit(this.smoke, at, 1, { color: 0x24211f, size: 1.3, speed: 0.4, life: 1.8, growth: 1.6, lift: 1.4, alpha: 0.6 });
    if (Math.random() < 0.6) this.emit(this.fire, at, 1, { color: 0xff7a20, power: 1.4, size: 1.2, speed: 0.4, life: 0.35 });
  }

  /** Continuous effects of units: jump jets, damage smoke, burning wrecks, tank dust. */
  units(units: readonly Unit[], dt: number): void {
    if (dt <= 0) return;
    for (const u of units) {
      const m = u.mech;
      let t = (this.timers.get(u.id) ?? Math.random() * 0.2) - dt;
      if (alive(u) && m.thrusting) {
        for (const side of [-0.8, 0.8]) {
          const at = torsoPoint(u, { x: side, y: 0.6, z: 1.7 });
          this.emit(this.fire, at, 1, { color: 0x70b0ff, power: 1.8, size: 1.9, speed: 0.6, life: 0.16, lift: -16, scatter: 0.15 });
          this.emit(this.fire, { ...at, y: at.y - 1.2 }, 1, { color: 0xff8030, power: 1.3, size: 1.5, speed: 1, life: 0.26, lift: -20, scatter: 0.2 });
          if (Math.random() < 0.5) this.emit(this.smoke, { ...at, y: at.y - 2.5 }, 1, { color: 0xb8b4ac, size: 1.3, speed: 1.4, life: 1.1, growth: 3, lift: -9, alpha: 0.3 });
        }
      }
      if (t <= 0) {
        t = 0.14;
        if (u.disabled) {
          // Smoke from an open cockpit; whoever has given up only cools down.
          const { y, z } = u.chassis.eye;
          if (!sectionAlive(u, 'head') && Math.random() < 0.6) this.emit(this.smoke, torsoPoint(u, { x: 0, y, z }), 1, { color: 0x2c2928, size: 1, speed: 0.4, life: 2.6, growth: 1.7, lift: 2.6, alpha: 0.55 });
        } else if (!alive(u)) {
          if (u.deadFor! < 30) {
            const at = { x: m.x, y: m.y + 2, z: m.z };
            this.emit(this.smoke, at, 1, { color: 0x1c1a19, size: 2.4, speed: 0.8, life: 4, growth: 2, lift: 4.5, alpha: 0.7, drag: 0.4 });
            if (u.deadFor! < 18) this.emit(this.fire, at, 1, { color: 0xff6a18, power: 1.2, size: 2.3, speed: 0.8, life: 0.6, lift: 3, scatter: 1.3 });
          }
        } else if (u.chassis.kind === 'mech') {
          const hurt = (['lt', 'rt', 'ct'] as const).filter((s) => !sectionAlive(u, s) || u.sections[s]!.core < u.sections[s]!.maxCore * 0.6);
          if (hurt.length > 0 || condition(u) < 0.4) {
            const x = hurt[0] === 'lt' ? -1.2 : hurt[0] === 'rt' ? 1.2 : 0;
            this.emit(this.smoke, torsoPoint(u, { x, y: 2.5, z: 1 }), 1, { color: 0x2c2928, size: 1.3, speed: 0.7, life: 2, growth: 1.8, lift: 2.4, alpha: 0.6 });
            if (Math.random() < 0.15) this.sparks(torsoPoint(u, { x, y: 2, z: -1 }), 5);
          }
        } else if (u.chassis.kind === 'tank' && Math.abs(m.speed) > 3) {
          this.emit(this.smoke, { x: m.x + Math.sin(m.heading) * 3, y: m.y + 0.5, z: m.z + Math.cos(m.heading) * 3 }, 1, { color: this.dust, size: 1.8, speed: 1, life: 1.4, growth: 2, alpha: 0.4 });
        }
      }
      this.timers.set(u.id, t);
    }
  }

  update(projectiles: readonly Projectile[], dt: number): void {
    const { o } = this;
    this.venting -= dt;
    let n = 0;
    let glowing = 0;
    for (const p of projectiles) {
      if (n >= 160) break;
      const { shot, size } = p.spec;
      const missile = p.spec.type === 'missile';
      o.position.set(p.x, p.y, p.z);
      const ahead = along(p, p.dir, 1);
      o.lookAt(ahead.x, ahead.y, ahead.z);
      const w = shot === 'rotary' ? 0.085 : shot === 'mortar' ? 0.42 : missile ? (shot === 'swarm' ? 0.11 : 0.17) : shot === 'plasma' || shot === 'vortex' ? 0.55 : shot === 'disc' ? 0.9 : shot === 'thermite' ? 0.3 : 0.12 + size * 0.07;
      o.scale.set(shot === 'buster' || shot === 'torpedo' ? 0.42 : w, shot === 'disc' ? 0.14 : shot === 'buster' || shot === 'torpedo' ? 0.42 : w, shot === 'buster' || shot === 'torpedo' ? 2.6 : shot === 'disc' ? 0.9 : shot === 'vortex' || shot === 'thermite' ? 0.6 : missile ? 1 : shot === 'plasma' ? 2.2 : shot === 'slug' ? 12 : shot === 'rotary' ? BOLT : 4.5);
      o.updateMatrix();
      this.shells.setMatrixAt(n, o.matrix);
      this.shells.setColorAt(n, this.color.set(shot === 'vortex' ? 0xc090ff : shot === 'thermite' ? 0xfff0c0 : p.spec.ammo === 'incendiary' ? 0xff7a30 : p.spec.ammo === 'piercing' ? 0x9ad8ff : p.spec.ammo === 'cluster' ? 0xa0ff80 : shot === 'mortar' ? 0x5a5048 : missile ? 0xd8d0c4 : shot === 'plasma' ? 0xb8dcff : shot === 'slug' ? 0xd0e0ff : shot === 'rotary' ? 0xfff0b8 : 0xffdf90));
      n++;
      if (shot === 'rotary') {
        // Three skins around the core that fade outwards
        for (const [wide, color] of [[0.24, 0xb06a20], [0.42, 0x5c2a06], [0.72, 0x2c1202]] as const) {
          if (glowing >= 300) break;
          o.scale.set(wide, wide, BOLT * (1.25 + wide * 0.4));
          o.updateMatrix();
          this.bolts.setMatrixAt(glowing, o.matrix);
          this.bolts.setColorAt(glowing++, this.color.set(color));
        }
      }
      if (dt <= 0) continue;
      if (shot === 'torpedo') {
        if (Math.random() < dt * 40) this.emit(this.smoke, p, 1, { color: 0xd8f0f8, size: 0.5, speed: 0.6, life: 1.4, growth: 0.6, lift: 2, alpha: 0.45, scatter: 0.2 });
      } else if (shot === 'vortex') this.emit(this.fire, p, 2, { color: 0xa060ff, power: 1.8, size: 2.2, speed: 1.5, life: 0.3, scatter: 0.6 });
      else if (shot === 'thermite') this.emit(this.fire, p, 1, { color: 0xffe8b0, power: 2, size: 1, speed: 0.8, life: 0.25 });
      else if (shot === 'mortar') {
        if (Math.random() < dt * 30) this.emit(this.smoke, p, 1, { color: 0x9a948c, size: 0.6, speed: 0.2, life: 0.8, growth: 1, alpha: 0.35, scatter: 0.1 });
      } else if (missile) {
        this.emit(this.fire, p, 1, { color: 0xff9040, power: 1.6, size: 0.9, speed: 0, life: 0.06, scatter: 0 });
        if (Math.random() < dt * (shot === 'swarm' ? 20 : 42)) this.emit(this.smoke, p, 1, { color: 0xc8c4bc, size: 0.7, speed: 0.4, life: 1.1, growth: 1.3, alpha: 0.42, scatter: 0.1 });
      } else if (shot === 'plasma') {
        this.emit(this.fire, p, 2, { color: 0x4a90ff, power: 1.8, size: 2.6, speed: 0.5, life: 0.2, scatter: 0.5 });
      }
    }
    this.commit(this.shells, n);
    this.commit(this.bolts, glowing);

    let c = 0;
    for (const k of this.chunks) {
      k.age += dt;
      if (k.age > k.life) continue;
      k.v.y -= 20 * dt;
      k.p.addScaledVector(k.v, dt);
      this.chunks[c] = k;
      o.position.copy(k.p);
      o.rotation.set(k.r.x * k.age, k.r.y * k.age, k.r.z * k.age);
      o.scale.set(k.size, k.size * 0.45, k.size * 0.8);
      o.updateMatrix();
      this.debris.setMatrixAt(c, o.matrix);
      this.debris.setColorAt(c, this.color.set(0x3a3632));
      c++;
    }
    this.chunks.length = c;
    this.commit(this.debris, c);

    for (const b of this.beams) {
      b.age += dt;
      // From 0 to 1 over the life of this beam
      const t = 1 - (BEAM_LIFE - b.age) / b.life;
      const on = t < 1;
      b.core.visible = b.halo.visible = on;
      if (!on) continue;
      const w = b.width * (1 - t * 0.7);
      b.core.scale.x = b.core.scale.y = w * 0.2;
      b.halo.scale.x = b.halo.scale.y = w * 0.8;
      b.core.material.opacity = 1 - t;
      b.halo.material.opacity = (1 - t) * 0.6;
    }
    for (const l of this.lights) {
      l.age += dt;
      l.light.intensity = Math.max(0, 1 - l.age / l.life) ** 2 * l.power;
    }
    this.smoke.update(dt);
    this.fire.update(dt);
  }

  private commit(mesh: InstancedMesh, count: number): void {
    mesh.count = count;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }
}
