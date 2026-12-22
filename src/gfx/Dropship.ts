import { Color, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial } from 'three';
import type { Vec3 } from '../sim/vec';
import { ShapeBuilder } from './shapes';
import { armorSurface } from './textures';

const NOZZLES = [[-9, -6], [9, -6], [-10, 11], [10, 11]] as const;

/** Transport that brings the mech to the battlefield; about 40 m long, nose to -Z. */
export class Dropship {
  readonly root = new Group();

  constructor() {
    const b = new ShapeBuilder(7);
    const g = new ShapeBuilder();
    const [MAIN, SECOND, DARK, METAL] = [0x7c8288, 0x4a5058, 0x2a2d30, 0x606468];
    b.box(11, 6.5, 26, [0, 0, 2], { color: MAIN, front: [0.8, 0.8], top: [0.72, 0.92], bevel: 0.8 })
      .box(7.6, 4.6, 11, [0, 0.4, -14.5], { color: MAIN, front: [0.5, 0.42], top: [0.66, 0.8], bevel: 0.7 })
      .box(8, 1.2, 20, [0, -3.5, 2], { color: DARK })
      .box(26, 1.3, 10, [0, 1.6, 6], { color: SECOND, front: [0.72, 0.7], bevel: 0.3 }).box(20, 1, 5, [0, 1, -7], { color: SECOND, front: [0.7, 0.7], bevel: 0.25 })
      .box(1, 6, 7, [-4.5, 6, 13], { color: SECOND, top: [0.6, 0.55], lean: 2 }).box(1, 6, 7, [4.5, 6, 13], { color: SECOND, top: [0.6, 0.55], lean: 2 })
      .box(0.6, 5.5, 1.4, [-3.4, -6.2, 0], { color: METAL, rot: [0, 0, 0.16] }).box(0.6, 5.5, 1.4, [3.4, -6.2, 0], { color: METAL, rot: [0, 0, -0.16] })
      .box(1.8, 0.7, 1.2, [-2.4, -8.6, 0], { color: 0xc09030 }).box(1.8, 0.7, 1.2, [2.4, -8.6, 0], { color: 0xc09030 });
    for (const [x, z] of NOZZLES) {
      b.cylinder(2.3, 5.4, [x, 0.4, z], { color: MAIN, sides: 14, cone: 0.8 }).cylinder(1.9, 1.2, [x, -2.7, z], { color: DARK, sides: 14, cone: 1.15 });
      g.cylinder(1.5, 0.2, [x, -3.3, z], { color: 0xffc080, sides: 14 });
    }
    for (const s of [-1, 1]) {
      b.cylinder(1.6, 5, [s * 3, 0.6, 16], { color: DARK, rot: [Math.PI / 2, 0, 0], sides: 14 });
      g.cylinder(1.2, 0.2, [s * 3, 0.6, 18.6], { color: 0x90c0ff, rot: [Math.PI / 2, 0, 0], sides: 14 }).box(0.4, 0.4, 0.4, [s * 12.8, 1.7, 6], { color: s < 0 ? 0xff2010 : 0x20ff50 });
    }
    g.box(3.4, 0.9, 2.6, [0, 2.1, -16.2], { color: 0xffb050, front: [0.7, 0.4], top: [0.7, 0.7], rot: [-0.24, 0, 0] });
    const { map, normal } = armorSurface('plain');
    const hull = new Mesh(b.build(), new MeshStandardMaterial({ map, normalMap: normal, vertexColors: true, roughness: 0.5, metalness: 0.45 }));
    hull.castShadow = hull.receiveShadow = true;
    this.root.add(hull, new Mesh(g.build(), new MeshBasicMaterial({ vertexColors: true, color: new Color(1.8, 1.8, 1.8) })));
  }

  nozzles(): Vec3[] {
    const { x, y, z } = this.root.position;
    const [s, c] = [Math.sin(this.root.rotation.y), Math.cos(this.root.rotation.y)];
    return NOZZLES.map(([a, b]) => ({ x: x + a * c + b * s, y: y - 3.5, z: z - a * s + b * c }));
  }
}
