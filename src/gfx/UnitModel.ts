import { Color, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial, type BufferGeometry, type Object3D } from 'three';
import type { Chassis } from '../sim/chassis';
import type { Loadout } from '../sim/loadout';
import type { MechState } from '../sim/mech';
import { sectionAlive, type Unit } from '../sim/unit';
import { LEGS, mechParts, vehicleParts, type Paint } from './mechShapes';
import { armorSurface } from './textures';

let materials: { armor: MeshStandardMaterial; burnt: MeshStandardMaterial; glow: MeshBasicMaterial } | null = null;
function shared() {
  if (materials) return materials;
  const { map, normal } = armorSurface();
  const base = { map, normalMap: normal, vertexColors: true };
  return (materials = {
    armor: new MeshStandardMaterial({ ...base, roughness: 0.52, metalness: 0.42 }),
    burnt: new MeshStandardMaterial({ ...base, color: new Color(0.16, 0.14, 0.13), roughness: 0.95, metalness: 0.1 }),
    glow: new MeshBasicMaterial({ vertexColors: true, color: new Color(1.5, 1.5, 1.5) }),
  });
}

interface Leg {
  thigh: Object3D;
  shin: Object3D;
  foot: Object3D;
  side: number;
  phase: number;
}

const UP_SPEED = 3;

/** Model of a unit: a walking mech, a tank or a turret. */
export class UnitModel {
  readonly root = new Group();
  private readonly body = new Group();
  private readonly top = new Group();
  private readonly legs: Leg[] = [];
  private readonly arms: { la?: Mesh; ra?: Mesh } = {};
  private readonly glow: Mesh;
  private burnt = false;
  private lean = 0;
  private lastSpeed = 0;
  private air = 0;
  private bump = 0;

  constructor(private readonly chassis: Chassis, loadout: Loadout | null, paint: Paint) {
    const m = shared();
    const mesh = (g: BufferGeometry, material = m.armor as MeshStandardMaterial | MeshBasicMaterial) => {
      const x = new Mesh(g, material);
      x.castShadow = x.receiveShadow = material !== m.glow;
      return x;
    };
    this.root.add(this.body);
    this.body.add(this.top);
    if (loadout) {
      const parts = mechParts(chassis, loadout, paint);
      const spec = LEGS[chassis.id]!;
      this.body.add(mesh(parts.hips));
      this.glow = mesh(parts.glow, m.glow);
      this.arms.la = mesh(parts.armL);
      this.arms.ra = mesh(parts.armR);
      this.top.add(mesh(parts.torso), this.glow, this.arms.la, this.arms.ra);
      for (const side of [-1, 1]) {
        const thigh = mesh(parts.thigh);
        const shin = mesh(parts.shin);
        const foot = mesh(parts.foot);
        thigh.position.set(side * spec.spread, 0, 0);
        thigh.scale.x = shin.scale.x = 1;
        shin.position.y = -spec.thigh;
        foot.position.y = -spec.shin;
        thigh.add(shin);
        shin.add(foot);
        this.body.add(thigh);
        this.legs.push({ thigh, shin, foot, side, phase: side < 0 ? 0 : 0.5 });
      }
    } else {
      const parts = vehicleParts(chassis, paint);
      this.root.add(mesh(parts.hull));
      this.glow = mesh(parts.glow, m.glow);
      this.top.add(mesh(parts.head), this.glow);
    }
  }

  /** `ground` gives the terrain height, so that feet follow slopes. */
  update(m: MechState, unit: Unit | null, ground: ((x: number, z: number) => number) | null, dt: number): void {
    const { root, body, top, chassis } = this;
    root.position.set(m.x, m.y, m.z);
    root.rotation.set(0, m.heading, 0, 'YXZ');
    const dead = unit?.deadFor ?? null;

    if (chassis.kind !== 'mech') {
      body.position.y = chassis.hip;
      top.rotation.set(m.torsoPitch * 0.8, m.torsoYaw, 0, 'YXZ');
      if (chassis.kind === 'tank' && ground) {
        const l = 2.6;
        const [s, c] = [Math.sin(m.heading), Math.cos(m.heading)];
        const pitch = Math.atan2(ground(m.x - s * l, m.z - c * l) - ground(m.x + s * l, m.z + c * l), l * 2);
        const roll = Math.atan2(ground(m.x + c * 2, m.z - s * 2) - ground(m.x - c * 2, m.z + s * 2), 4);
        root.rotation.set(pitch, m.heading, roll, 'YXZ');
      }
      if (dead !== null) {
        this.burn();
        const t = Math.min(1, dead * 2);
        top.rotation.z = t * 0.35;
        top.rotation.x = -t * 0.2;
        body.position.y = chassis.hip - t * 0.3;
      }
      return;
    }

    if (this.arms.la) this.arms.la.visible = !unit || sectionAlive(unit, 'la');
    if (this.arms.ra) this.arms.ra.visible = !unit || sectionAlive(unit, 'ra');

    const acceleration = dt > 0 ? (m.speed - this.lastSpeed) / dt : 0;
    this.lastSpeed = m.speed;
    this.lean += (Math.max(-0.1, Math.min(0.1, -acceleration * 0.006)) - this.lean) * Math.min(1, dt * 5);
    this.air += ((m.airborne ? 1 : 0) - this.air) * Math.min(1, dt * 7);

    const spec = LEGS[chassis.id]!;
    const stride = Math.min(1, Math.abs(m.speed) / UP_SPEED) * (1 - this.air);
    const cycle = m.walked / chassis.stride;
    const beat = Math.abs(Math.cos(cycle * Math.PI * 2));
    this.bump = beat ** 3 * 0.34 * stride;
    const crouch = 0.12 + stride * 0.14;
    const hip = chassis.hip - crouch - this.bump;
    body.position.set(Math.sin(cycle * Math.PI * 2) * 0.16 * stride, hip, 0);
    body.rotation.set(this.lean, 0, Math.sin(cycle * Math.PI * 2) * 0.025 * stride);
    top.rotation.set(m.torsoPitch, m.torsoYaw, 0, 'YXZ');

    const reach = spec.thigh + spec.shin - 0.03;
    const step = Math.min(chassis.stride * 0.3, reach * 0.62);
    const [sin, cos] = [Math.sin(m.heading), Math.cos(m.heading)];
    for (const leg of this.legs) {
      const p = (((cycle + leg.phase) % 1) + 1) % 1;
      const duty = 0.56;
      const planted = p < duty;
      const t = planted ? p / duty : (p - duty) / (1 - duty);
      let z = planted ? -step + 2 * step * t : step - 2 * step * (t * t * (3 - 2 * t));
      let lift = planted ? 0 : Math.sin(t * Math.PI) * reach * 0.27;
      z *= stride;
      lift *= stride;
      const toe = planted ? 0 : Math.sin(t * Math.PI) * 0.5 * stride;
      if (this.air > 0.01) {
        z += (leg.side * 0.35 + 0.5 - z) * this.air;
        lift += (0.75 - lift) * this.air;
      }
      let slope = 0;
      if (ground && !m.airborne && dead === null) {
        const wx = m.x + cos * leg.side * spec.spread + sin * z;
        const wz = m.z - sin * leg.side * spec.spread + cos * z;
        slope = Math.max(-1.1, Math.min(1.1, ground(wx, wz) - m.y));
      }
      this.solve(leg, z, spec.ankle + lift + slope - hip, toe - this.air * 0.4);
    }

    if (dead !== null) {
      if (dead > 0.12) this.burn();
      const fall = Math.min(1, dead / 1.5) ** 2.2;
      root.rotation.x = fall * 1.36;
      root.position.y += fall * chassis.radius * 0.5;
      top.rotation.z = fall * 0.3;
    }
  }

  /** Two-bone inverse kinematics in the plane of the leg. */
  private solve(leg: Leg, z: number, y: number, toe: number): void {
    const { thigh: a, shin: b } = LEGS[this.chassis.id]!;
    const d = Math.max(Math.abs(a - b) + 0.05, Math.min(a + b - 0.02, Math.hypot(z, y)));
    const toFoot = Math.atan2(-z, -y);
    const hipAngle = Math.acos((a * a + d * d - b * b) / (2 * a * d));
    const knee = Math.PI - Math.acos((a * a + b * b - d * d) / (2 * a * b));
    const forward = this.chassis.legs === 'human' ? 1 : -1;
    leg.thigh.rotation.x = toFoot + hipAngle * forward - this.lean;
    leg.shin.rotation.x = -knee * forward;
    leg.foot.rotation.x = -(leg.thigh.rotation.x + leg.shin.rotation.x) - toe;
  }

  private burn(): void {
    if (this.burnt) return;
    this.burnt = true;
    this.glow.visible = false;
    const { burnt } = shared();
    this.root.traverse((o) => {
      if (o instanceof Mesh && o !== this.glow) o.material = burnt;
    });
  }
}
