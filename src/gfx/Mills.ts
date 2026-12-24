import { DoubleSide, Group, Mesh, MeshStandardMaterial } from 'three';
import type { Arena, Building } from '../sim/arena';
import { MILL, sails } from './farm';

/** The sails of the windmills. A mill that has been shot down loses them. */
export class Mills {
  readonly group = new Group();
  private readonly list: { b: Building; mesh: Mesh; pace: number }[] = [];

  constructor(arena: Arena) {
    const mills = arena.buildings.filter((b) => b.kind === 'mill');
    if (!mills.length) return;
    const [shape, cloth] = [sails(), new MeshStandardMaterial({ vertexColors: true, roughness: 1, side: DoubleSide })];
    for (const b of mills) {
      const mesh = new Mesh(shape, cloth);
      mesh.castShadow = true;
      // Before the tower, on the side to which its door looks
      const out = b.d * 0.5 + 0.9;
      mesh.position.set(b.x - Math.sin(b.yaw) * out, b.y + MILL.hub * b.tall, b.z - Math.cos(b.yaw) * out);
      mesh.rotation.set(0, b.yaw, b.id, 'YXZ');
      this.list.push({ b, mesh, pace: 0.42 + (b.id % 3) * 0.07 });
      this.group.add(mesh);
    }
  }

  update(dt: number): void {
    for (const { b, mesh, pace } of this.list) {
      mesh.rotation.z += pace * dt;
      if (!b.dead) continue;
      mesh.position.y -= dt * 9;
      if (mesh.position.y < b.y - MILL.sail) mesh.visible = false;
    }
  }
}
