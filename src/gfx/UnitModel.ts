import {
  AdditiveBlending, Color, DoubleSide, Euler, IcosahedronGeometry, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial, Quaternion, Vector3, type BufferGeometry, type Object3D,
} from 'three';
import type { Chassis } from '../sim/chassis';
import { isDevice, type Loadout } from '../sim/loadout';
import { slotOf } from '../sim/sets';
import { DUCK, strideAt, type MechState } from '../sim/mech';
import { cloaked, fall as fallOf, lowered, sectionAlive, working, type Unit } from '../sim/unit';
import { clamp, wrapAngle, type Vec3 } from '../sim/vec';
import type { WeaponSpec } from '../sim/weapons';
import { LEGS, mechParts, vehicleParts, type Paint } from './mechShapes';
import { silhouette, type Shape } from './silhouette';
import { armorSurface } from './textures';

/** In the thermal view all running machines shine. */
export function glowWarm(power: number): void {
  materials?.armor.emissive.setScalar(power);
}

let materials: { armor: MeshStandardMaterial; burnt: MeshStandardMaterial; glow: MeshBasicMaterial; ghost: MeshBasicMaterial; field: MeshBasicMaterial; light: MeshBasicMaterial; heat: MeshBasicMaterial[] } | null = null;
function shared() {
  if (materials) return materials;
  const { map, normal } = armorSurface();
  const base = { map, normalMap: normal, vertexColors: true };
  return (materials = {
    armor: new MeshStandardMaterial({ ...base, roughness: 0.52, metalness: 0.42 }),
    burnt: new MeshStandardMaterial({ ...base, color: new Color(0.16, 0.14, 0.13), roughness: 0.95, metalness: 0.1 }),
    // From dark to glowing
    heat: Array.from({ length: 8 }, (_, i) => new MeshBasicMaterial({ vertexColors: true, color: new Color(1, 1, 1).multiplyScalar(((i + 1) / 8) ** 2.2 * 1.4), blending: AdditiveBlending, transparent: true, depthWrite: false })),
    glow: new MeshBasicMaterial({ vertexColors: true, color: new Color(1.5, 1.5, 1.5) }),
    ghost: new MeshBasicMaterial({ color: 0x5a88a8, transparent: true, opacity: 0.13, depthWrite: false }),
    light: new MeshBasicMaterial({ color: 0x58b8ff, transparent: true, opacity: 0.34, depthWrite: false, blending: AdditiveBlending }),
    field: new MeshBasicMaterial({ color: 0x2f7dff, transparent: true, opacity: 0.16, depthWrite: false, side: DoubleSide }),
  });
}

/** Damped spring that settles at a goal; gives heavy parts their inertia. */
export class Spring {
  value = 0;
  velocity = 0;
  constructor(private readonly stiffness: number, private readonly damping: number) {}

  step(goal: number, dt: number): number {
    // Small steps keep stiff springs stable at low frame rates.
    for (let left = Math.min(dt, 0.1); left > 1e-5; left -= 1 / 120) {
      const h = Math.min(left, 1 / 120);
      this.velocity += ((goal - this.value) * this.stiffness - this.velocity * this.damping) * h;
      this.value += this.velocity * h;
    }
    return this.value;
  }
}

/** Sink of the body after each footfall: 0 when a foot lands, 1 a third of a step later. */
export const dip = (cycle: number) => Math.sin(Math.PI * (((cycle * 2) % 1) + (cycle < 0 ? 1 : 0)) ** 0.6);

/** A blow with an arm: how long ago it began and how heavy it is. */
export interface Swing {
  age: number;
  heavy: boolean;
  level: number;
}
/** Raise of the arm over the time of a blow: it is drawn back, comes down fast and returns. In radians. */
export function swingAngle({ age, heavy, level }: Swing): number {
  const [wind, blow, back] = heavy ? [0.24, 0.12, 0.7] : [0.1, 0.12, 0.4];
  const high = (heavy ? 1.9 : 1.3) * (0.5 + level * 0.5);
  if (age < wind) return high * Math.sin((age / wind) * 1.57);
  if (age < wind + blow) return high - (high + 0.45) * ((age - wind) / blow) ** 1.6;
  return -0.45 * Math.max(0, 1 - (age - wind - blow) / back);
}

/** Place of a foot relative to the body: right, up, back, and its turn. */
interface Foot {
  x: number;
  y: number;
  z: number;
  yaw: number;
}

interface Leg {
  thigh: Object3D;
  shin: Object3D;
  foot: Object3D;
  side: number;
  phase: number;
  /** World position while the foot carries weight. */
  anchor: { x: number; z: number; yaw: number } | null;
  /** Where the foot left the ground. */
  from: Foot;
  now: Foot;
}

const SHOULDER: Record<string, number> = { lelek: 0.95, rys: 1.35, sakal: 2.45, kondor: 1.85, kolos: 3.15 };
const FALLS = [[1.38, 0], [-1.3, 0], [0.5, 1.25], [0.5, -1.25]] as const;
const q1 = new Quaternion();
const q2 = new Quaternion();
const euler = new Euler();
const smooth = (t: number) => t * t * (3 - 2 * t);
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/** Model of a unit: a walking mech, a tank or a turret. */
export class UnitModel {
  readonly root = new Group();
  private readonly body = new Group();
  private readonly top = new Group();
  private readonly legs: Leg[] = [];
  private readonly arms: { mesh: Mesh; side: number; push: Spring; swing: Swing | null; sawing: number }[] = [];
  private readonly glow: Mesh;
  /** `glow` and the lights of the weapons in the arms */
  private readonly lights = new Set<Object3D>();
  /** Barrels that turn, and how hot they are */
  private readonly spinners: { id: string; mesh: Mesh; heat: Mesh; speed: number; warm: number }[] = [];
  private readonly heats = new Set<Object3D>();
  private rotor: Mesh | null = null;
  private burnt = false;
  private legless = false;
  private hidden = false;
  private bubble: Mesh | null = null;
  private last: { speed: number; heading: number; airborne: boolean; vy: number } | null = null;
  private turning = 0;
  private air = 0;
  private slump = 0;
  private time = Math.random() * 10;
  private readonly lean = new Spring(60, 11);
  private readonly roll = new Spring(60, 11);
  private readonly crouch = new Spring(70, 9);
  /** Torso rocking from recoil and hits. */
  private readonly nod = new Spring(110, 10);
  private readonly rock = new Spring(110, 10);

  private outline: Shape | null = null;
  /** How far the arms hang down without power, 0..1 */
  limp = 0;

  constructor(private readonly chassis: Chassis, private readonly loadout: Loadout | null, private readonly paint: Paint) {
    const m = shared();
    const mesh = (g: BufferGeometry, material: MeshStandardMaterial | MeshBasicMaterial = m.armor) => {
      const x = new Mesh(g, material);
      x.castShadow = x.receiveShadow = material instanceof MeshStandardMaterial;
      return x;
    };
    this.root.add(this.body);
    this.body.add(this.top);
    if (loadout) {
      const { parts, spinners } = mechParts(chassis, loadout, paint);
      const spec = LEGS[chassis.id]!;
      this.glow = mesh(parts.glow, m.glow);
      this.body.add(mesh(parts.hips));
      this.top.add(mesh(parts.torso), this.glow);
      for (const [g, side, lamps] of [[parts.armL, -1, parts.glowL], [parts.armR, 1, parts.glowR]] as const) {
        const arm = mesh(g);
        if (lamps) {
          const light = mesh(lamps, m.glow);
          arm.add(light);
          this.lights.add(light);
        }
        this.top.add(arm);
        this.arms.push({ mesh: arm, side, push: new Spring(160, 16), swing: null, sawing: 0 });
      }
      for (const s of spinners) {
        const [turning, heat] = [mesh(s.barrels), mesh(s.heat, m.heat[0])];
        turning.position.set(s.at.x, s.at.y, s.at.z);
        heat.visible = false;
        turning.add(heat);
        (this.arms.find((a) => a.side === s.side)?.mesh ?? this.top).add(turning);
        this.spinners.push({ id: s.id, mesh: turning, heat, speed: 0, warm: 0 });
        this.heats.add(heat);
      }
      for (const side of [-1, 1]) {
        const [thigh, shin, foot] = [mesh(parts.thigh), mesh(parts.shin), mesh(parts.foot)];
        thigh.position.set(side * spec.spread, 0, 0);
        thigh.rotation.order = 'ZXY';
        shin.position.y = -spec.thigh;
        foot.position.y = -spec.shin;
        thigh.add(shin);
        shin.add(foot);
        this.body.add(thigh);
        const rest = { x: side * spec.spread, y: 0, z: 0, yaw: 0 };
        this.legs.push({ thigh, shin, foot, side, phase: side < 0 ? 0 : 0.5, anchor: null, from: rest, now: { ...rest } });
      }
    } else {
      const parts = vehicleParts(chassis, paint);
      this.root.add(mesh(parts.hull));
      this.glow = mesh(parts.glow, m.glow);
      this.top.add(mesh(parts.head), this.glow);
      if (parts.rotor) {
        this.rotor = mesh(parts.rotor);
        this.rotor.position.y = 3.65;
        this.root.add(this.rotor);
      }
    }
    this.lights.add(this.glow);
  }

  /** Whether legs and arms throw shadows too; from afar those of the body are enough. */
  shade(all: boolean): void {
    const casts = all && !this.hidden;
    for (const { thigh, shin, foot } of this.legs) thigh.castShadow = shin.castShadow = foot.castShadow = casts;
    for (const { mesh } of this.arms) mesh.castShadow = casts;
  }

  /** Its outline for the instruments, standing still. */
  shape(): Shape {
    if (this.outline) return this.outline;
    const still = this.legs.length ? new UnitModel(this.chassis, this.loadout, this.paint) : this;
    if (still !== this) {
      const rest: MechState = { x: 0, y: 0, z: 0, heading: 0, torsoYaw: 0, torsoPitch: 0, speed: 0, cycle: 0, vx: 0, vy: 0, vz: 0, airborne: false, thrusting: false, fuel: 1, crouch: 0, cling: null, claws: false, wet: false };
      for (let i = 0; i < 40; i++) still.update(rest, null, null, 0.05);
    }
    still.root.updateMatrixWorld(true);
    const pieces: Parameters<typeof silhouette>[2][number][] = [];
    still.root.traverse((o) => {
      if (!(o instanceof Mesh) || still.lights.has(o) || still.heats.has(o) || o === still.bubble) return;
      const arm = still.arms.find((a) => a.mesh === o || a.mesh === o.parent);
      const leg = still.legs.find((l) => l.thigh === o || l.shin === o || l.foot === o);
      pieces.push({ mesh: o, section: this.chassis.kind === 'turret' && o.parent === still.top ? 'head' : arm ? (arm.side < 0 ? 'la' : 'ra') : leg ? (leg.side < 0 ? 'll' : 'rl') : 'torso' });
    });
    return (this.outline = silhouette(this.chassis, still.root.matrixWorld, pieces));
  }

  /** A copy of an arm that has been shot off, placed where the arm was. */
  severed(section: string): Mesh | null {
    const arm = this.arms.find((a) => a.side === (section === 'la' ? -1 : section === 'ra' ? 1 : 0));
    if (!arm) return null;
    arm.mesh.updateWorldMatrix(true, false);
    // Turn around its own middle instead of the hips.
    const g = arm.mesh.geometry.clone();
    g.computeBoundingBox();
    const middle = g.boundingBox!.getCenter(new Vector3());
    g.translate(-middle.x, -middle.y, -middle.z);
    const part = new Mesh(g, shared().burnt);
    part.castShadow = true;
    arm.mesh.getWorldQuaternion(part.quaternion);
    part.position.copy(arm.mesh.localToWorld(middle));
    return part;
  }

  /** Kick of a weapon; the arm that holds it slides back. */
  recoil(w: WeaponSpec, from: Vec3): void {
    const strength = w.shot === 'shell' ? w.size : w.shot === 'slug' ? 3 : w.shot === 'plasma' ? 1.5 : w.type === 'missile' ? 0.22 : w.shot === 'bullet' ? 0.16 : w.shot === 'scatter' ? 0.35 : 0;
    if (strength === 0) return;
    const { x, z } = this.root.position;
    const yaw = this.root.rotation.y + this.top.rotation.y;
    const side = (from.x - x) * Math.cos(yaw) - (from.z - z) * Math.sin(yaw);
    const k = strength * (60 / (this.chassis.tons + 25));
    this.nod.velocity += k * 0.3;
    this.rock.velocity -= Math.sign(side) * k * 0.16;
    const arm = this.arms.find((a) => a.side === Math.sign(side) && Math.abs(side) > this.chassis.radius * 0.72);
    if (arm) arm.push.velocity += strength * 2.4;
  }

  /** Strike with the arm on one side, or keep a running saw stretched out. */
  swing(side: number, w: WeaponSpec): void {
    const arm = this.arms.find((a) => a.side === side);
    if (!arm) return;
    if (w.shot === 'saw') arm.sawing = 0.25;
    else arm.swing = { age: 0, heavy: w.shot === 'hammer', level: w.level ?? 1 };
  }

  flinch(damage: number, at: Vec3): void {
    const { x, z } = this.root.position;
    const yaw = this.root.rotation.y + this.top.rotation.y;
    const k = Math.min(1.2, damage * 0.045) * (70 / (this.chassis.tons + 20));
    this.nod.velocity += k * Math.sign(-(at.x - x) * Math.sin(yaw) - (at.z - z) * Math.cos(yaw) || 1) * 0.8;
    this.rock.velocity -= k * Math.sign((at.x - x) * Math.cos(yaw) - (at.z - z) * Math.sin(yaw) || 1) * 0.6;
  }

  /** `ground` gives the terrain height, so that feet follow slopes. */
  update(m: MechState, unit: Unit | null, ground: ((x: number, z: number) => number) | null, dt: number): void {
    const last = this.last ?? { speed: m.speed, heading: m.heading, airborne: m.airborne, vy: 0 };
    const acceleration = dt > 0 ? (m.speed - last.speed) / dt : 0;
    const turn = dt > 0 ? wrapAngle(m.heading - last.heading) / dt : 0;
    this.turning += (turn - this.turning) * Math.min(1, dt * 9);
    if (last.airborne && !m.airborne) this.crouch.velocity += Math.min(9, 1.5 - last.vy * 0.42);
    this.last = { speed: m.speed, heading: m.heading, airborne: m.airborne, vy: m.airborne ? m.vy : 0 };
    this.time += dt;

    if (unit && (unit.loadout?.tools.some(isDevice) || unit.hologram !== null)) this.equipment(unit);
    this.root.position.set(m.x, m.y, m.z);
    this.root.rotation.set(0, m.heading, 0, 'YXZ');
    const nod = this.nod.step(0, dt);
    const rock = this.rock.step(0, dt);
    if (this.chassis.kind === 'mech') this.updateMech(m, unit, ground, acceleration, nod, rock, dt);
    else this.updateVehicle(m, unit, ground, acceleration, nod, rock, dt);
  }

  private updateVehicle(m: MechState, unit: Unit | null, ground: ((x: number, z: number) => number) | null, acceleration: number, nod: number, rock: number, dt: number): void {
    const { root, body, top, chassis } = this;
    body.position.y = chassis.hip;
    top.rotation.set(m.torsoPitch * 0.8, m.torsoYaw, 0, 'YXZ');
    if (chassis.kind === 'tank') {
      let pitch = this.lean.step(clamp(acceleration * 0.006, -0.08, 0.08), dt) + nod * 0.5;
      let roll = this.roll.step(clamp(this.turning * m.speed * 0.004, -0.06, 0.06), dt) + rock * 0.4;
      // Rattle over rough ground
      pitch += Math.sin(this.time * 17) * 0.004 * Math.min(1, Math.abs(m.speed) / 6);
      if (ground) {
        const l = 2.6;
        const [s, c] = [Math.sin(m.heading), Math.cos(m.heading)];
        pitch += Math.atan2(ground(m.x - s * l, m.z - c * l) - ground(m.x + s * l, m.z + c * l), l * 2);
        roll += Math.atan2(ground(m.x + c * 2, m.z - s * 2) - ground(m.x - c * 2, m.z + s * 2), 4);
      }
      root.rotation.set(pitch, m.heading, roll, 'YXZ');
    } else if (chassis.kind === 'air') {
      const falling = unit?.deadFor ?? 0;
      root.rotation.set(
        this.lean.step(clamp(-m.speed * 0.007 - acceleration * 0.008, -0.28, 0.22), dt) + nod * 0.3 - Math.min(0.6, falling * 0.4),
        m.heading + falling * 3.2, this.roll.step(clamp(this.turning * 0.42, -0.5, 0.5), dt) + rock * 0.3 + Math.sin(this.time * 1.7) * 0.02, 'YXZ',
      );
      if (this.rotor) this.rotor.rotation.y += dt * (unit?.deadFor != null ? 9 : 31);
    } else top.rotation.x += nod;
    const dead = unit?.deadFor ?? null;
    if (dead === null) return;
    if (unit!.disabled) {
      // The guns of a tower are gone: its burnt head hangs down.
      if (!this.burnt) {
        this.glow.visible = false;
        for (const o of top.children) if (o instanceof Mesh && o !== this.glow) o.material = shared().burnt;
      }
      const sink = Math.min(1, dead * 1.6) ** 2;
      top.rotation.x += (-0.42 - top.rotation.x) * sink;
      top.rotation.z = 0.14 * sink;
      return;
    }
    this.burn();
    if (chassis.kind === 'air') return;
    const t = Math.min(1, dead * 2.2);
    // The turret is thrown up and lands crooked.
    top.position.y = Math.max(0, dead * 7 - dead * dead * 9);
    top.rotation.z = t * 0.35;
    top.rotation.x = -t * 0.2;
    body.position.y = chassis.hip - t * 0.3;
  }

  private updateMech(m: MechState, unit: Unit | null, ground: ((x: number, z: number) => number) | null, acceleration: number, nod: number, rock: number, dt: number): void {
    const { root, body, top, chassis } = this;
    const spec = LEGS[chassis.id]!;
    // An abandoned machine keeps standing or lying as it was, without power.
    const off = unit?.disabled ?? false;
    const dead = off ? null : (unit?.deadFor ?? null);
    const fallen = unit ? fallOf(unit) : 0;
    if (fallen > 0) this.scorchLegs();
    if (!this.burnt) this.lit(!off);
    const ease = (rate: number) => Math.min(1, dt * rate);
    this.air += ((m.airborne ? 1 : 0) - this.air) * ease(m.airborne ? 6 : 14);
    this.slump += ((unit?.shutdown || off || dead !== null ? 1 : 0) - this.slump) * ease(unit?.shutdown ? 2.2 : 3.5);

    const speed = Math.abs(m.speed);
    const pace = Math.min(1, speed / 4) * (1 - this.air);
    const run = Math.min(1, speed / 24) * (1 - this.air);
    const shuffle = Math.min(1, Math.abs(this.turning) * 1.6) * (1 - pace) * (1 - this.air);
    const effort = Math.max(pace, shuffle * 0.45);
    const weight = 0.7 + chassis.tons / 160;
    const wave = Math.sin(m.cycle * Math.PI * 2);
    const breath = off ? 0 : Math.sin(this.time * 1.1);

    const press = clamp(this.crouch.step(0, dt), -0.25, 1.5);
    const buckle = dead === null || fallen > 0 ? 0 : Math.min(1, dead / 0.5) * 0.9;
    const hip = chassis.hip - 0.14 - pace * 0.2 - dip(m.cycle) * 0.32 * weight * effort - press - (unit ? lowered(unit) : m.crouch * DUCK * chassis.hip) - this.slump * 0.4 * (1 - fallen) - buckle + breath * 0.012;
    const lean = this.lean.step(clamp(-acceleration * 0.0065, -0.13, 0.13) - run * 0.07 * Math.sign(m.speed) - this.air * clamp(m.speed * 0.012, -0.16, 0.16), dt);
    const roll = this.roll.step(clamp(this.turning * m.speed * 0.0055, -0.11, 0.11) - wave * 0.028 * effort, dt);
    // Weight moves over the leg that stands; the hips turn with the stride.
    const swing = Math.cos(m.cycle * Math.PI * 2) * 0.075 * pace;
    body.position.set(-wave * 0.2 * spec.spread * effort, hip, 0);
    // The hull comes to rest crooked, but the torso levels itself as long as somebody steers it.
    const list = fallen * ((unit?.id ?? 0) % 2 ? 0.16 : -0.16);
    body.rotation.set(lean + fallen * 0.1, swing, roll + list, 'YXZ');
    top.rotation.set(
      m.torsoPitch - lean * 0.75 - fallen * 0.1 + nod - this.slump * (off ? 0.3 : 0.2) - press * 0.1 + breath * 0.004, m.torsoYaw - swing, rock - roll * 0.6 - list * (off ? 0 : 1), 'YXZ',
    );

    for (const arm of this.arms) {
      arm.mesh.visible = !unit || sectionAlive(unit, arm.side < 0 ? 'la' : 'ra');
      let a = Math.cos(m.cycle * Math.PI * 2) * 0.05 * pace * arm.side - this.slump * 0.5 + press * 0.07 + breath * 0.006 * arm.side + this.air * 0.07;
      const y = SHOULDER[chassis.id]!;
      if (arm.swing && (arm.swing.age += dt) > 1.4) arm.swing = null;
      arm.sawing = Math.max(0, arm.sawing - dt);
      const blow = (arm.swing ? swingAngle(arm.swing) : 0) + (arm.sawing > 0 ? 0.12 + Math.sin(this.time * 60) * 0.02 : 0);
      if (arm.swing) top.rotation.y -= arm.side * blow * 0.16;
      a += blow - this.limp * 0.45;
      arm.mesh.rotation.x = a;
      arm.mesh.position.set(0, y * (1 - Math.cos(a)), -y * Math.sin(a) + clamp(arm.push.step(0, dt), -0.1, 0.7));
    }

    this.turn(unit, dt);

    const reach = spec.thigh + spec.shin - 0.05;
    const drop = hip - spec.ankle;
    // As far as the foot can go with the body at this height
    const farthest = Math.sqrt(Math.max(0.5, reach * reach - drop * drop)) * 0.97;
    const stride = strideAt(chassis, m.speed);
    const duty = clamp((2 * farthest) / stride, 0.3, 0.64);
    const step = Math.min(farthest, (duty * stride) / 2) * pace * Math.sign(m.speed || 1);
    const [sin, cos] = [Math.sin(m.heading), Math.cos(m.heading)];
    const cycles = dt > 0 ? speed / stride : 0;
    const lead = clamp(this.turning * (duty / Math.max(0.5, cycles + shuffle)) * 0.5, -0.35, 0.35);

    for (const leg of this.legs) {
      const p = (((m.cycle + leg.phase) % 1) + 1) % 1;
      const home = leg.side * spec.spread * (1 - run * 0.28);
      const standing = effort < 0.03 && !m.airborne;
      const down = (standing ? leg.anchor !== null || leg.now.y < 0.05 : m.speed >= 0 ? p < duty : p > 1 - duty) && !m.airborne && dead === null && fallen === 0;
      let f: Foot;
      let toe = 0;
      if (down) {
        leg.anchor ??= { x: m.x + leg.now.x * cos + leg.now.z * sin, z: m.z - leg.now.x * sin + leg.now.z * cos, yaw: m.heading + leg.now.yaw };
        const { x, z, yaw } = leg.anchor;
        // The foot stays where it was put; the body moves over it.
        f = { x: (x - m.x) * cos - (z - m.z) * sin, y: 0, z: (x - m.x) * sin + (z - m.z) * cos, yaw: wrapAngle(yaw - m.heading) };
        const far = farthest * 1.12;
        if (Math.abs(f.z) > far || Math.abs(f.x - home) > 1.6 || Math.abs(f.yaw) > 0.8) {
          f.z = clamp(f.z, -far, far);
          f.x = home + clamp(f.x - home, -1.6, 1.6);
          f.yaw = clamp(f.yaw, -0.8, 0.8);
          leg.anchor = { x: m.x + f.x * cos + f.z * sin, z: m.z - f.x * sin + f.z * cos, yaw: m.heading + f.yaw };
        }
        leg.from = f;
        // The heel lifts at the end of a stride.
        toe = smooth(clamp((f.z * Math.sign(m.speed || 1) - farthest * 0.45) / farthest, 0, 1)) * 0.45 * pace;
      } else {
        leg.anchor = null;
        const t = clamp(m.speed >= 0 ? (p - duty) / (1 - duty) : 1 - p / (1 - duty), 0, 1);
        const k = smooth(t);
        f = {
          x: mix(leg.from.x, home, k), z: mix(leg.from.z, -step, k), yaw: mix(leg.from.yaw, lead, k),
          y: Math.sin(Math.PI * t ** 0.8) * reach * (0.07 + 0.12 * pace + 0.09 * run) * Math.min(1, effort * 1.6),
        };
        toe = Math.sin(Math.PI * Math.min(1, t * 1.15)) * 0.55 * pace - smooth(clamp((t - 0.7) / 0.3, 0, 1)) * 0.2 * pace;
        if (this.air > 0.01 || dead !== null) {
          // Legs trail behind in flight and reach for the ground before landing.
          const falling = clamp(-m.vy / 12, 0, 1);
          const w = Math.max(this.air, dead === null ? 0 : 1);
          const hang: Foot = { x: home * 1.12, y: mix(1.05, 0.35, falling), z: mix(1.15, -0.25, falling) + leg.side * 0.4 * (1 - falling), yaw: 0 };
          if (dead !== null) Object.assign(hang, { y: 0, z: leg.side * 0.7 });
          f = { x: mix(f.x, hang.x, w), y: mix(f.y, hang.y, w), z: mix(f.z, hang.z, w), yaw: mix(f.yaw, hang.yaw, w) };
          toe = mix(toe, dead !== null ? 0 : mix(0.75, -0.1, falling), w);
          leg.from = { ...f, y: 0 };
        }
      }
      // Broken legs lie stretched out, one to the front and one to the back.
      if (fallen > 0) f = { x: mix(f.x, home * 1.7, fallen), y: 0, z: mix(f.z, leg.side * reach * 0.8, fallen), yaw: leg.side * -0.5 * fallen };
      leg.now = f;

      let lift = 0;
      let tilt = 0;
      if (ground && !m.airborne && dead === null) {
        const [wx, wz] = [m.x + f.x * cos + f.z * sin, m.z - f.x * sin + f.z * cos];
        const h = ground(wx, wz);
        lift = clamp(h - m.y, -0.9, 1.6);
        tilt = clamp(Math.atan2(ground(wx - sin, wz - cos) - h, 1), -0.6, 0.6) * (down ? 1 : 0.4);
      }
      this.solve(leg, f, spec.ankle + f.y + lift, tilt - toe);
    }

    if (dead === null) return;
    if (dead > 0.12) this.burn();
    const [pitch, side] = FALLS[(unit?.id ?? 0) % FALLS.length]!;
    const t = fallen > 0 ? 0 : clamp((dead - 0.35) / 1.25, 0, 1);
    // Accelerating fall with one small bounce
    const after = fallen > 0 ? 0 : clamp((dead - 1.6) / 0.45, 0, 1);
    const fall = t ** 2.6 - Math.sin(after * Math.PI) * 0.045;
    root.rotation.x = -pitch * fall;
    root.rotation.z = side * fall;
    root.position.y += fall * chassis.radius * 0.45;
    top.rotation.z += fall * 0.25;
  }

  /** Two-bone inverse kinematics from the hip to a foot given relative to the unit. */
  private solve(leg: Leg, f: Foot, height: number, pitch: number): void {
    const { thigh: a, shin: b, spread } = LEGS[this.chassis.id]!;
    const { position: hip, rotation: tilt } = this.body;
    // Into the frame of the leaning body; the angles are small.
    const x0 = f.x - hip.x;
    const y0 = height - hip.y;
    const x1 = x0 * Math.cos(tilt.y) - f.z * Math.sin(tilt.y);
    const z1 = x0 * Math.sin(tilt.y) + f.z * Math.cos(tilt.y);
    const y2 = y0 * Math.cos(tilt.x) + z1 * Math.sin(tilt.x);
    const z = -y0 * Math.sin(tilt.x) + z1 * Math.cos(tilt.x);
    const x = x1 * Math.cos(tilt.z) + y2 * Math.sin(tilt.z) - leg.side * spread;
    const y = -x1 * Math.sin(tilt.z) + y2 * Math.cos(tilt.z);

    const down = Math.max(0.3, Math.hypot(x, y));
    const d = clamp(Math.hypot(z, down), Math.abs(a - b) + 0.05, a + b - 0.02);
    const hipAngle = Math.acos(clamp((a * a + d * d - b * b) / (2 * a * d), -1, 1));
    const knee = Math.PI - Math.acos(clamp((a * a + b * b - d * d) / (2 * a * b), -1, 1));
    const bend = this.chassis.legs === 'human' ? 1 : -1;
    leg.thigh.rotation.set(Math.atan2(-z, down) + hipAngle * bend, 0, Math.atan2(x, -y), 'ZXY');
    leg.shin.rotation.x = -knee * bend;
    // The sole keeps its own angle whatever the leg does.
    q1.copy(this.body.quaternion).multiply(leg.thigh.quaternion).multiply(leg.shin.quaternion).invert();
    leg.foot.quaternion.copy(q1).multiply(q2.setFromEuler(euler.set(pitch, f.yaw, 0, 'YXZ')));
  }

  /** Cloak and shield as seen from outside. */
  private equipment(unit: Unit): void {
    const { armor, ghost, field, glow, light } = shared();
    const picture = unit.hologram !== null;
    const hide = (picture || cloaked(unit)) && !this.burnt;
    if (picture) this.root.visible = Math.sin(this.time * 47) > -0.93;
    if (hide !== this.hidden) {
      this.hidden = hide;
      this.root.traverse((o) => {
        if (!(o instanceof Mesh) || o === this.bubble || this.burnt || this.heats.has(o)) return;
        o.material = picture ? light : hide ? ghost : this.lights.has(o) ? glow : armor;
        o.castShadow = !hide && !this.lights.has(o);
      });
    }
    const shielded = working(unit, 'shield');
    if (shielded && !this.bubble) {
      this.bubble = new Mesh(new IcosahedronGeometry(this.chassis.height * 0.68, 3), field);
      this.bubble.position.y = this.chassis.height * 0.5;
      this.root.add(this.bubble);
    }
    if (!this.bubble) return;
    this.bubble.visible = shielded;
    this.bubble.scale.setScalar(1 + Math.sin(this.time * 9) * 0.015);
    this.bubble.rotation.y = this.time * 0.5;
  }

  /** Rotary barrels run up while they fire, coast to a stop and cool down slowly. */
  private turn(unit: Unit | null, dt: number): void {
    const { heat } = shared();
    for (const s of this.spinners) {
      const mount = unit?.mounts.find((m) => slotOf(m.slot.id) === s.id);
      const warm = mount && !this.burnt && !unit!.shutdown ? mount.warm : 0;
      s.speed += (warm * 32 - s.speed) * Math.min(1, dt * (warm * 32 > s.speed ? 7 : 1.6));
      s.mesh.rotation.z += s.speed * dt;
      s.warm += (warm - s.warm) * Math.min(1, dt * (warm > s.warm ? 2.2 : 0.55));
      const step = Math.round(s.warm * heat.length) - 1;
      s.heat.visible = step >= 0 && !this.hidden && !this.burnt;
      if (step >= 0) s.heat.material = heat[step]!;
    }
  }

  private scorchLegs(): void {
    if (this.legless) return;
    this.legless = true;
    for (const { thigh, shin, foot } of this.legs) for (const o of [thigh, shin, foot]) (o as Mesh).material = shared().burnt;
  }

  private lit(on: boolean): void {
    for (const o of this.lights) o.visible = on;
  }

  private burn(): void {
    if (this.burnt) return;
    this.burnt = true;
    this.lit(false);
    const { burnt } = shared();
    this.root.traverse((o) => {
      if (o instanceof Mesh && !this.lights.has(o) && !this.heats.has(o)) o.material = burnt;
    });
  }
}
