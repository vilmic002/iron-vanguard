import { Color, DynamicDrawUsage, Euler, Group, InstancedMesh, Matrix4, MeshStandardMaterial, Quaternion, Vector3, type BufferGeometry } from 'three';
import type { Infantry } from '../sim/infantry';
import type { Vec2 } from '../sim/vec';
import { ShapeBuilder, coarsely } from './shapes';

const MOST = 4000;
/** Two steps of walking, and standing with the rifle at the shoulder */
type Pose = 'left' | 'right' | 'aim';
const POSES: readonly Pose[] = ['left', 'right', 'aim'];
/** Farther than this a simple model will do. */
const CLOSE = 60;

/** A soldier with helmet, pack and rifle, looking along -Z; a little larger than life so that he can be seen from a cockpit. */
function soldier(pose: Pose): BufferGeometry {
  const CLOTH = 0xffffff;
  const [GEAR, SKIN, IRON] = [0x6a6a60, 0xb08a68, 0x1c1e20];
  const swing = pose === 'left' ? 0.55 : pose === 'right' ? -0.55 : 0.16;
  const b = new ShapeBuilder(1);
  for (const s of [-1, 1]) {
    const a = swing * s;
    b.box(0.2, 0.9, 0.24, [s * 0.15, 0.46, -Math.sin(a) * 0.4], { color: CLOTH, rot: [a, 0, 0], top: [1.1, 1.1] }).box(0.2, 0.14, 0.34, [s * 0.15, 0.08, -Math.sin(a) * 0.85 - 0.04], { color: IRON });
  }
  b.box(0.54, 0.68, 0.34, [0, 1.22, 0], { color: CLOTH, top: [1.12, 1] }).box(0.56, 0.4, 0.4, [0, 1.26, -0.02], { color: GEAR }).box(0.42, 0.56, 0.24, [0, 1.26, 0.28], { color: GEAR })
    .box(0.24, 0.24, 0.24, [0, 1.68, -0.02], { color: SKIN }).box(0.34, 0.2, 0.38, [0, 1.8, 0], { color: GEAR, top: [0.7, 0.7] });
  const lift = pose === 'aim' ? 1.44 : 1.14;
  for (const s of [-1, 1]) b.box(0.15, 0.15, 0.56, [s * 0.27, lift - 0.02, -0.26], { color: CLOTH, rot: [pose === 'aim' ? 0.1 : -0.4, s * 0.45, 0] });
  b.box(0.07, 0.13, 1.05, [0.06, lift + 0.03, -0.52], { color: IRON, rot: [pose === 'aim' ? 0 : -0.25, pose === 'aim' ? 0 : 0.5, 0] });
  return b.build();
}

const UNIFORMS = [[0x5f7a68, 0x54705e, 0x6a8272], [0x7a5a44, 0x6c4c3a, 0x86664c]].map((l) => l.map((c) => new Color(c)));

/** Everybody on foot: a batch for each pose, up close and from afar. */
export class Troops {
  readonly group = new Group();
  private readonly material = new MeshStandardMaterial({ vertexColors: true, roughness: 0.9 });
  private readonly meshes = [...POSES.map((p) => soldier(p)), ...POSES.map((p) => coarsely(() => soldier(p)))].map((g, i) => {
    const mesh = new InstancedMesh(g, this.material, MOST);
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.setColorAt(0, UNIFORMS[0]![0]!);
    // From afar the shadow of a man cannot be seen.
    mesh.castShadow = i < POSES.length;
    mesh.frustumCulled = false;
    mesh.count = 0;
    this.group.add(mesh);
    return mesh;
  });
  private readonly m = new Matrix4();
  private readonly q = new Quaternion();
  private readonly e = new Euler(0, 0, 0, 'YXZ');
  private readonly at = new Vector3();
  private readonly size = new Vector3();

  /** Bodies are warm: they shine in the thermal view. */
  warm(power: number): void {
    this.material.emissive.setScalar(power);
  }

  update(infantry: Infantry, eye: Vec2): void {
    const n = this.meshes.map(() => 0);
    for (const s of infantry.squads) {
      s.soldiers.forEach((p, i) => {
        // Whoever rides on a mech cannot be seen.
        if (p.inside) return;
        const pose = (p.moving ? (p.walked % 1 < 0.5 ? 0 : 1) : s.target ? 2 : p.down !== null ? 0 : 2) + (Math.hypot(p.x - eye.x, p.z - eye.z) < CLOSE ? 0 : POSES.length);
        const k = n[pose]!;
        if (k >= MOST) return;
        n[pose] = k + 1;
        // The fallen lie on their back and sink into the ground after a while.
        const fall = p.down === null ? 0 : Math.min(1, p.down * 2.4);
        const sink = p.down === null ? 0 : Math.max(0, p.down - 22) * 0.12;
        this.e.set(fall * 1.5, p.heading + fall * i, 0);
        this.at.set(p.x, p.y + fall * 0.22 - sink + (p.moving ? Math.abs(Math.sin(p.walked * Math.PI * 2)) * 0.06 : 0), p.z);
        this.m.compose(this.at, this.q.setFromEuler(this.e), this.size.setScalar(1.18));
        this.meshes[pose]!.setMatrixAt(k, this.m);
        this.meshes[pose]!.setColorAt(k, UNIFORMS[s.team]![i % 3]!);
      });
    }
    this.meshes.forEach((mesh, i) => {
      mesh.count = n[i]!;
      mesh.visible = mesh.count > 0;
      if (!mesh.visible) return;
      // Send only the part that is in use.
      for (const a of [mesh.instanceMatrix, mesh.instanceColor!]) {
        a.clearUpdateRanges();
        a.addUpdateRange(0, mesh.count * a.itemSize);
        a.needsUpdate = true;
      }
    });
  }
}
