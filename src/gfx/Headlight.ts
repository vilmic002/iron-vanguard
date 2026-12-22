import { AdditiveBlending, BufferAttribute, ConeGeometry, DoubleSide, Group, Mesh, MeshBasicMaterial, SpotLight } from 'three';
import type { CameraPose } from '../sim/camera';

const POWER = 2200;
const REACH = 300;
const ANGLE = 0.42;
/** Length of the visible beam, in metres */
const BEAM = 46;

/**
 * The lamp on the player's mech. It is always part of the scene and only goes dark, because a new light would
 * make the browser build every shader anew and stop the picture for a moment. Without shadows, which would cost too much.
 */
export class Headlight {
  readonly group = new Group();
  private readonly lamp = new SpotLight(0xfff0d4, 0, REACH, ANGLE, 0.6, 1.2);
  private readonly beam: Mesh<ConeGeometry, MeshBasicMaterial>;

  constructor() {
    const shape = new ConeGeometry(Math.tan(ANGLE * 0.6) * BEAM, BEAM, 28, 6, true).translate(0, -BEAM / 2, 0).rotateX(Math.PI / 2);
    const at = shape.getAttribute('position');
    // Bright at the lamp, gone at the end
    const colors = Array.from({ length: at.count }, (_, i) => (1 + at.getZ(i) / BEAM) ** 2).flatMap((v) => [v, v * 0.93, v * 0.8]);
    shape.setAttribute('color', new BufferAttribute(new Float32Array(colors), 3));
    this.beam = new Mesh(shape, new MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.2, blending: AdditiveBlending, depthWrite: false, side: DoubleSide, fog: false }));
    this.beam.visible = false;
    this.lamp.target.position.set(0, 0, -100);
    this.group.add(this.lamp, this.lamp.target, this.beam);
  }

  /** `pose` is the pilot's view; the beam itself is only drawn when seen from `outside`. */
  update(pose: CameraPose, on: boolean, outside: boolean): void {
    this.lamp.intensity = on ? POWER : 0;
    this.beam.visible = on && outside;
    this.group.position.set(pose.x, pose.y - 0.8, pose.z);
    this.group.rotation.set(pose.pitch, pose.yaw, 0, 'YXZ');
  }
}
