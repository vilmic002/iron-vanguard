import { InstancedMesh, Sphere, Vector3, type BufferGeometry, type Color, type Material, type Matrix4 } from 'three';
import { wrapAngle } from '../sim/vec';

/** Something of which there are many: a tree, a stone, a house. */
export interface Item {
  matrix: Matrix4;
  x: number;
  z: number;
  /** Which of the fine models it has */
  variant: number;
  color?: Color;
  /** Where it is drawn at the moment */
  mesh: InstancedMesh | null;
  index: number;
}

export interface Watcher {
  x: number;
  z: number;
  yaw: number;
  /** Magnification of the zoom window, 0 when it is closed */
  zoom: number;
}

export interface DetailOptions {
  /** Distance up to which the fine models are drawn */
  reach: number;
  /** Side of the squares into which the distant ones are divided, so that only those in view are drawn */
  cell?: number;
  /** Room around the squares for things that fall over */
  margin?: number;
  /** Distance up to which the fine ones throw shadows; all of them without it */
  shade?: number;
  /** Whether the distant ones throw shadows too */
  distantShadows?: boolean;
  shadows?: boolean;
}

interface Cell {
  items: Item[];
  mesh: InstancedMesh | null;
  x: number;
  z: number;
  radius: number;
  /** All of it is drawn from afar already */
  settled: boolean;
}

/** The player has to move this far before the things around are sorted again. */
const STEP = 10;
/** Half of the angle around the zoom window in which distant things are fine too */
const WINDOW = 0.16;

/** Whether a thing needs its fine model. */
export function isNear(p: { x: number; z: number }, w: Watcher, reach: number): boolean {
  const [dx, dz] = [p.x - w.x, p.z - w.z];
  const d = Math.hypot(dx, dz);
  if (d < reach) return true;
  return w.zoom > 1 && d < reach * w.zoom && Math.abs(wrapAngle(Math.atan2(-dx, -dz) - w.yaw)) < WINDOW;
}

/** Many copies of a few models: fine ones around the player and simple ones farther away. */
export class Detail {
  readonly meshes: InstancedMesh[] = [];
  /** Fine models: first those that throw shadows, one mesh for each variant, then those that do not */
  private readonly near: InstancedMesh[];
  private readonly cells: Cell[];
  private last: Watcher | null = null;

  /** Without a `coarse` model the distant ones are not drawn at all. */
  constructor(fine: readonly BufferGeometry[], coarse: BufferGeometry | null, material: Material, readonly items: readonly Item[], private readonly o: DetailOptions) {
    const { cell = 400, margin = 0, shadows = true, distantShadows = false } = o;
    const make = (g: BufferGeometry, n: number, casts: boolean) => {
      const mesh = new InstancedMesh(g, material, Math.max(1, n));
      mesh.castShadow = casts;
      mesh.receiveShadow = shadows && g !== coarse;
      mesh.count = 0;
      mesh.visible = false;
      this.meshes.push(mesh);
      return mesh;
    };
    this.near = (o.shade === undefined ? [shadows] : [shadows, false]).flatMap((casts) => fine.map((g, variant) => {
      const mesh = make(g, items.filter((i) => i.variant === variant).length, casts);
      mesh.frustumCulled = false;
      return mesh;
    }));
    const parts = new Map<string, Item[]>();
    for (const i of items) {
      const key = `${Math.floor(i.x / cell)} ${Math.floor(i.z / cell)}`;
      parts.set(key, [...(parts.get(key) ?? []), i]);
    }
    this.cells = [...parts.values()].map((list) => {
      const mesh = coarse && make(coarse, list.length, shadows && distantShadows);
      const sphere = new Sphere();
      if (mesh) {
        list.forEach((i, k) => mesh.setMatrixAt(k, i.matrix));
        mesh.count = list.length;
        mesh.computeBoundingSphere();
        sphere.copy(mesh.boundingSphere!);
        mesh.boundingSphere!.radius += margin;
      } else sphere.setFromPoints(list.map((i) => new Vector3(i.x, 0, i.z)));
      return { items: list, mesh, x: sphere.center.x, z: sphere.center.z, radius: sphere.radius, settled: false };
    });
  }

  /** Move or turn one of them. */
  move(item: Item, matrix: Matrix4): void {
    item.matrix.copy(matrix);
    if (!item.mesh) return;
    item.mesh.setMatrixAt(item.index, matrix);
    // Send only this one, not thousands of others.
    item.mesh.instanceMatrix.addUpdateRange(item.index * 16, 16);
    item.mesh.instanceMatrix.needsUpdate = true;
  }

  update(w: Watcher): void {
    const { last } = this;
    const still = last && Math.hypot(w.x - last.x, w.z - last.z) < STEP && w.zoom === last.zoom && (w.zoom <= 1 || Math.abs(wrapAngle(w.yaw - last.yaw)) < WINDOW / 4);
    if (still) return;
    this.last = { ...w };
    const { reach, shade = Infinity } = this.o;
    const variants = this.near.length / (this.o.shade === undefined ? 1 : 2);
    const fine = (i: Item) => this.near[i.variant + (Math.hypot(i.x - w.x, i.z - w.z) < shade ? 0 : variants)]!;
    const put = (mesh: InstancedMesh | null, item: Item) => {
      item.mesh = mesh;
      if (!mesh) return;
      item.index = mesh.count++;
      mesh.setMatrixAt(item.index, item.matrix);
      if (item.color) mesh.setColorAt(item.index, item.color);
    };
    const finish = (mesh: InstancedMesh) => {
      mesh.visible = mesh.count > 0;
      for (const a of [mesh.instanceMatrix, mesh.instanceColor]) {
        if (!a || !mesh.count) continue;
        a.clearUpdateRanges();
        a.addUpdateRange(0, mesh.count * a.itemSize);
        a.needsUpdate = true;
      }
    };
    for (const mesh of this.near) mesh.count = 0;
    for (const c of this.cells) {
      const far = w.zoom <= 1 && Math.hypot(c.x - w.x, c.z - w.z) - c.radius > reach;
      if (far && c.settled) continue;
      if (c.mesh) c.mesh.count = 0;
      for (const i of c.items) put(!far && isNear(i, w, reach) ? fine(i) : c.mesh, i);
      if (c.mesh) finish(c.mesh);
      c.settled = far;
    }
    this.near.forEach(finish);
  }

  dispose(): void {
    for (const m of this.meshes) {
      m.removeFromParent();
      m.dispose();
    }
  }
}
