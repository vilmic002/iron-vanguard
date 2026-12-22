import { BufferAttribute, BufferGeometry, Color, CylinderGeometry, Euler, Matrix4, Vector3 } from 'three';

type V3 = readonly [number, number, number];

export interface ShapeOptions {
  color: number;
  /** Rotation in radians. */
  rot?: V3;
  /** Width of the bevelled edges. */
  bevel?: number;
  /** Scale of the top face in x and z. */
  top?: readonly [number, number];
  /** Scale of the front (-Z) face in x and y. */
  front?: readonly [number, number];
  /** Shift of the top face along z. */
  lean?: number;
  /** Radius of the far end of a cylinder relative to the near end. */
  cone?: number;
  sides?: number;
}

/**
 * Builds hard-surface models out of bevelled boxes and cylinders, merged into one geometry.
 * Texture coordinates come from the position, so plates keep the same scale everywhere.
 */
export class ShapeBuilder {
  private readonly positions: number[] = [];
  private readonly colors: number[] = [];
  private readonly m = new Matrix4();

  constructor(private readonly tile = 4) {}

  box(w: number, h: number, d: number, at: V3, o: ShapeOptions): this {
    const c = Math.min(o.bevel ?? Math.min(w, h, d) * 0.12, Math.min(w, h, d) * 0.45);
    const [hx, hy, hz] = [w / 2, h / 2, d / 2];
    const warp = (p: Vector3): Vector3 => {
      if (o.top && p.y > 0) {
        p.x *= o.top[0];
        p.z *= o.top[1];
      }
      if (o.front && p.z < 0) {
        p.x *= o.front[0];
        p.y *= o.front[1];
      }
      if (o.lean) p.z += o.lean * (p.y / h + 0.5);
      return p;
    };
    // Each corner of the box becomes three points, one on each adjoining face.
    const point = (sx: number, sy: number, sz: number, face: 0 | 1 | 2) => warp(new Vector3(
      sx * (face === 0 ? hx : hx - c), sy * (face === 1 ? hy : hy - c), sz * (face === 2 ? hz : hz - c),
    ));
    const S = [-1, 1] as const;
    const faces: Vector3[][] = [];
    for (const s of S) {
      faces.push([point(s, -1, -1, 0), point(s, 1, -1, 0), point(s, 1, 1, 0), point(s, -1, 1, 0)]);
      faces.push([point(-1, s, -1, 1), point(1, s, -1, 1), point(1, s, 1, 1), point(-1, s, 1, 1)]);
      faces.push([point(-1, -1, s, 2), point(1, -1, s, 2), point(1, 1, s, 2), point(-1, 1, s, 2)]);
    }
    for (const a of S) {
      for (const b of S) {
        faces.push([point(a, b, -1, 0), point(a, b, 1, 0), point(a, b, 1, 1), point(a, b, -1, 1)]);
        faces.push([point(a, -1, b, 0), point(a, 1, b, 0), point(a, 1, b, 2), point(a, -1, b, 2)]);
        faces.push([point(-1, a, b, 1), point(1, a, b, 1), point(1, a, b, 2), point(-1, a, b, 2)]);
        for (const e of S) faces.push([point(a, b, e, 0), point(a, b, e, 1), point(a, b, e, 2)]);
      }
    }
    const centre = warp(new Vector3(0, 0, 0));
    const triangles: Vector3[] = [];
    const normal = new Vector3();
    const edge = new Vector3();
    for (const f of faces) {
      normal.subVectors(f[1]!, f[0]!).cross(edge.subVectors(f[2]!, f[0]!));
      const mid = f.reduce((s, p) => s.add(p), new Vector3()).divideScalar(f.length).sub(centre);
      const list = normal.dot(mid) >= 0 ? f : [...f].reverse();
      for (let i = 1; i < list.length - 1; i++) triangles.push(list[0]!, list[i]!, list[i + 1]!);
    }
    return this.push(triangles, at, o);
  }

  /** Cylinder along Y; use `rot` to turn it. */
  cylinder(radius: number, length: number, at: V3, o: ShapeOptions): this {
    const g = new CylinderGeometry(radius * (o.cone ?? 1), radius, length, o.sides ?? 12).toNonIndexed();
    const p = g.getAttribute('position');
    const list: Vector3[] = [];
    for (let i = 0; i < p.count; i++) list.push(new Vector3().fromBufferAttribute(p, i));
    return this.push(list, at, o);
  }

  /** Cylinder pointing forward (-Z), starting at `at`. */
  barrel(radius: number, length: number, at: V3, o: ShapeOptions): this {
    return this.cylinder(radius, length, [at[0], at[1], at[2] - length / 2], { ...o, rot: [-Math.PI / 2, 0, 0] });
  }

  /** Cylinder along X, for joints. */
  axle(radius: number, width: number, at: V3, o: ShapeOptions): this {
    return this.cylinder(radius, width, at, { ...o, rot: [0, 0, Math.PI / 2] });
  }

  private push(points: Vector3[], at: V3, o: ShapeOptions): this {
    const [rx, ry, rz] = o.rot ?? [0, 0, 0];
    this.m.makeRotationFromEuler(new Euler(rx, ry, rz)).setPosition(...at);
    const c = new Color(o.color);
    const q = new Vector3();
    for (const p of points) {
      q.copy(p).applyMatrix4(this.m);
      this.positions.push(q.x, q.y, q.z);
      this.colors.push(c.r, c.g, c.b);
    }
    return this;
  }

  get empty(): boolean {
    return this.positions.length === 0;
  }

  build(): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(this.positions), 3));
    g.setAttribute('color', new BufferAttribute(new Float32Array(this.colors), 3));
    g.computeVertexNormals();
    const n = g.getAttribute('normal');
    const p = this.positions;
    const uv = new Float32Array((p.length / 3) * 2);
    for (let i = 0; i < n.count; i++) {
      const [ax, ay, az] = [Math.abs(n.getX(i)), Math.abs(n.getY(i)), Math.abs(n.getZ(i))];
      const [x, y, z] = [p[i * 3]!, p[i * 3 + 1]!, p[i * 3 + 2]!];
      const [u, v] = ax > ay && ax > az ? [z, y] : ay > az ? [x, z] : [x, y];
      uv[i * 2] = u / this.tile;
      uv[i * 2 + 1] = v / this.tile;
    }
    g.setAttribute('uv', new BufferAttribute(uv, 2));
    return g;
  }
}
