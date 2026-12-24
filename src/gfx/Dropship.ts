import { Color, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial, Vector3 } from 'three';
import type { Vec3 } from '../sim/vec';
import { HANG, type Craft } from './cinema';
import { ShapeBuilder } from './shapes';
import { armorSurface } from './textures';

/** Middles of the four engine pods; the front ones sit on short wings. */
const PODS = [[-13.4, 1.2, -7.5, 0.86], [13.4, 1.2, -7.5, 0.86], [-15.6, 2.6, 9.5, 1.12], [15.6, 2.6, 9.5, 1.12]] as const;
const [HULL, SECOND, DARK, METAL, STRIPE] = [0x7c8288, 0x4a5058, 0x26292c, 0x646a6e, 0xb8742c];

/** Transport that brings the mech to the battlefield; about 44 m long, nose to -Z. Its engine pods turn from lift to flight, and a frame below the belly holds the load. */
export class Dropship {
  readonly root = new Group();
  private readonly pods: Group[] = [];
  private readonly arms: Group[] = [];
  private readonly spot = new Vector3();
  private readonly way = new Vector3();

  constructor() {
    const { map, normal } = armorSurface('plain');
    const steel = new MeshStandardMaterial({ map, normalMap: normal, vertexColors: true, roughness: 0.5, metalness: 0.45 });
    const light = new MeshBasicMaterial({ vertexColors: true, color: new Color(1.8, 1.8, 1.8) });
    const add = (to: Group, b: ShapeBuilder, g?: ShapeBuilder) => {
      const mesh = new Mesh(b.build(), steel);
      mesh.castShadow = mesh.receiveShadow = true;
      to.add(mesh);
      if (g && !g.empty) to.add(new Mesh(g.build(), light));
    };

    const b = new ShapeBuilder(7);
    const g = new ShapeBuilder();
    // A deep-bellied hull in four sections, each with its own frame
    b.box(10.5, 6.2, 9, [0, 0.4, -6.2], { color: HULL, front: [0.86, 0.86], top: [0.66, 1], bevel: 0.7 }).box(11.4, 7, 10.5, [0, 0.4, 3.6], { color: HULL, top: [0.7, 1], bevel: 0.7 }).box(10.2, 6, 8, [0, 0.9, 12.8], { color: HULL, top: [0.66, 0.9], bevel: 0.7 });
    for (const z of [-10.8, -1.6, 8.8]) b.box(11.9, 7.3, 0.8, [0, 0.4, z], { color: SECOND, top: [0.7, 1], bevel: 0.25 });
    // Nose: chin, cockpit in two storeys, sensors
    b.box(7.6, 4.2, 9.4, [0, 0.1, -15], { color: HULL, front: [0.56, 0.5], top: [0.72, 0.86], bevel: 0.7 }).box(5, 1.5, 6, [0, -2.4, -15.4], { color: SECOND, front: [0.6, 0.5], bevel: 0.35 }).box(4.4, 1.7, 5, [0, 2.9, -11.8], { color: SECOND, front: [0.7, 0.4], top: [0.7, 0.7], bevel: 0.3 });
    b.cylinder(0.9, 1.5, [0, -3.5, -15.8], { color: DARK, sides: 14 }).cylinder(0.14, 6, [-1.4, -0.6, -21.4], { color: METAL, sides: 6, rot: [Math.PI / 2, 0, 0] }).cylinder(0.1, 4.6, [1.2, 0.2, -21], { color: METAL, sides: 6, rot: [Math.PI / 2, 0, 0] });
    g.box(4.3, 1, 2.3, [0, 1.6, -18], { color: 0xffb050, front: [0.7, 0.35], top: [0.76, 0.7], rot: [-0.26, 0, 0] }).box(3, 0.6, 0.3, [0, 3.2, -14.2], { color: 0xffc070, rot: [-0.3, 0, 0] });
    b.box(0.25, 1.4, 2.8, [0, 1.75, -18.1], { color: DARK, rot: [-0.26, 0, 0] }).box(0.2, 1.4, 2.8, [-1.35, 1.7, -18.05], { color: DARK, rot: [-0.26, 0, 0] }).box(0.2, 1.4, 2.8, [1.35, 1.7, -18.05], { color: DARK, rot: [-0.26, 0, 0] });
    // Back: spine with vents, tail fins, two main engines, a ramp
    b.box(3.4, 1.7, 21, [0, 4.4, 4], { color: SECOND, front: [0.6, 0.5], top: [0.7, 0.96], bevel: 0.3 });
    for (let i = 0; i < 6; i++) b.box(2.7, 0.35, 0.8, [0, 5.35, -2.6 + i * 2.1], { color: DARK, rot: [0.4, 0, 0] });
    b.box(7.6, 0.6, 4.6, [0, -1.4, 17.4], { color: SECOND, rot: [0.5, 0, 0], bevel: 0.2 });
    for (const s of [-1, 1]) {
      b.box(0.9, 7.4, 6.4, [s * 5.4, 6.4, 14.2], { color: SECOND, top: [0.6, 0.5], lean: 2.6, rot: [0, 0, s * -0.24] }).box(0.98, 1.5, 4.6, [s * 6, 8.4, 15], { color: STRIPE, top: [0.7, 0.7], lean: 0.6, rot: [0, 0, s * -0.24] });
      b.barrel(1.9, 6, [s * 3.1, 1.6, 16.4], { color: DARK, sides: 16 }).barrel(2.2, 1.2, [s * 3.1, 1.6, 15], { color: METAL, sides: 16 });
      g.barrel(1.45, 0.3, [s * 3.1, 1.6, 19.4], { color: 0x90c0ff, sides: 16 });
      // Wings, struts, intakes, a door with steps, and pipes along the side
      b.box(9, 1.3, 8.4, [s * 9.4, 2.4, 9], { color: SECOND, front: [1, 0.6], bevel: 0.3 }).box(8.2, 1, 5, [s * 8.6, 1.2, -7], { color: SECOND, front: [1, 0.6], bevel: 0.25 }).box(4.4, 1.36, 1.2, [s * 10.6, 2.42, 12], { color: STRIPE });
      b.box(2, 3, 5.4, [s * 5.8, 1.7, -2.4], { color: SECOND, front: [0.8, 0.9], bevel: 0.4 }).box(1.7, 2.3, 0.4, [s * 5.8, 1.7, -5.2], { color: DARK }).box(0.4, 3, 3.6, [s * 5.75, -0.4, 4.6], { color: METAL, bevel: 0.15 }).cylinder(0.28, 15, [s * 5.9, -2.2, 3], { color: METAL, sides: 7, rot: [Math.PI / 2, 0, 0] }).cylinder(0.2, 15, [s * 5.7, -2.9, 3], { color: STRIPE, sides: 7, rot: [Math.PI / 2, 0, 0] });
      for (let i = 0; i < 4; i++) g.box(0.12, 0.5, 0.8, [s * 5.5, 1.4, 0.4 + i * 2.6], { color: 0xffd090 });
      g.box(0.5, 0.5, 0.5, [s * 16.9, 4.6, 9.5], { color: s < 0 ? 0xff2010 : 0x20ff50 }).cylinder(0.7, 0.2, [s * 3.2, -3.3, -10], { color: 0xfff0d0, sides: 12 });
    }
    // Belly: rails, a winch, padded cradle
    b.box(7.4, 1, 20, [0, -3.3, 3], { color: DARK }).box(0.8, 1.2, 18, [-2.6, -4, 3], { color: METAL }).box(0.8, 1.2, 18, [2.6, -4, 3], { color: METAL }).barrel(1.2, 4, [0, -3.9, 4], { color: SECOND, sides: 12 });
    g.box(0.4, 0.3, 0.4, [0, -4, -6], { color: 0xff3018 });
    add(this.root, b, g);

    // The frame that holds the load by its back. Nothing of it reaches lower than HANG, so the mech can drop straight out of it.
    const frame = new ShapeBuilder(5).box(5.2, 0.7, 4.4, [0, -HANG + 0.45, 0], { color: SECOND, bevel: 0.15 }).box(6.4, 0.45, 1, [0, -HANG + 0.95, 0], { color: STRIPE, bevel: 0.1 });
    for (const x of [-1, 1]) for (const z of [-1, 1]) frame.box(0.42, HANG - 4.6, 0.42, [x * 2.35, -(HANG + 4) / 2 + 0.6, z * 2.6], { color: METAL, rot: [z * -0.14, 0, x * 0.05] });
    add(this.root, frame, new ShapeBuilder().box(0.5, 0.3, 0.5, [-3, -HANG + 1.3, 0], { color: 0xffb040 }).box(0.5, 0.3, 0.5, [3, -HANG + 1.3, 0], { color: 0xffb040 }));
    // Two clamps that swing up when they let go
    for (const s of [-1, 1]) {
      const arm = new Group();
      arm.position.set(s * 2.9, -HANG + 0.7, 0);
      add(arm, new ShapeBuilder(5).box(1.5, 0.5, 2.4, [s * 0.75, 0, 0], { color: METAL, bevel: 0.12 }).box(0.45, 0.8, 2.4, [s * 1.4, -0.2, 0], { color: STRIPE, bevel: 0.12 }));
      this.arms.push(arm);
      this.root.add(arm);
    }
    for (const [x, y, z, k] of PODS) {
      const pod = new Group();
      pod.position.set(x, y, z);
      add(pod, new ShapeBuilder(5)
        .lathe([[1.5, -4], [2.1, -3.2], [2.5, -1.2], [2.6, 1.6], [2.2, 3.1], [1.9, 3.3], [1.6, 2.4], [0, 2.2]], [0, 0, 0], { color: HULL, sides: 18, paint: (r) => [DARK, SECOND, HULL, SECOND, METAL, DARK, DARK][r] ?? HULL })
        .lathe([[2.66, 0.1], [2.72, 0.9]], [0, 0, 0], { color: STRIPE, sides: 18 }).cylinder(0.6, 1.4, [0, 2.8, 0], { color: METAL, sides: 10, cone: 0.3 }).box(0.5, 5, 1.3, [0, 0, 2.7], { color: SECOND, bevel: 0.15 }),
      new ShapeBuilder().cylinder(1.45, 0.2, [0, -3.9, 0], { color: 0xffc080, sides: 16 }));
      pod.scale.setScalar(k);
      this.pods.push(pod);
      this.root.add(pod);
    }
  }

  pose(at: Craft): void {
    this.root.position.set(at.x, at.y, at.z);
    this.root.rotation.set(at.tilt, at.yaw, at.roll, 'YXZ');
    for (const [i, pod] of this.pods.entries()) pod.rotation.x = -at.cruise * 1.25 - at.tilt * 0.5 + (i % 2 ? 1 : -1) * at.roll * 0.3;
    for (const [i, arm] of this.arms.entries()) arm.rotation.z = (i ? 1 : -1) * at.open * 1.25;
    this.root.updateMatrixWorld(true);
  }

  /** Where the flames come out, and where they go */
  nozzles(): { at: Vec3; dir: Vec3 }[] {
    return this.pods.map((pod) => {
      const { x, y, z } = this.spot.set(0, -4.2, 0).applyMatrix4(pod.matrixWorld);
      const dir = this.way.set(0, -1, 0).transformDirection(pod.matrixWorld);
      return { at: { x, y, z }, dir: { x: dir.x, y: dir.y, z: dir.z } };
    });
  }
}
