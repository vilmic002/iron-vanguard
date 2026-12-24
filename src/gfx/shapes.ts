import { BufferAttribute, BufferGeometry, Color, CylinderGeometry, Euler, Matrix4, Vector3 } from 'three';

type V3 = readonly [number, number, number];

export interface ShapeOptions {
  color: number;
  /** Rotation in radians. */
  rot?: V3;
  /** Turns around its own Z and X axis before `rot`: braces in a wall that looks in any direction, and what leans towards the middle of a ring */
  lie?: number;
  nod?: number;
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

export interface HullOptions {
  color: number;
  bevel?: number;
  nose?: number;
  tail?: number;
  crown?: number;
  base?: number;
  /** Turn around the vertical axis at `x`. */
  yaw?: number;
}

let coarse = false;
/** Build models for a distance, where nobody can tell a sharp edge from a bevelled one. */
export function coarsely<T>(build: () => T): T {
  coarse = true;
  try {
    return build();
  } finally {
    coarse = false;
  }
}

/**
 * Builds hard-surface models out of bevelled boxes and cylinders, merged into one geometry.
 * Texture coordinates come from the position, so plates keep the same scale everywhere.
 */
export class ShapeBuilder {
  private readonly positions: number[] = [];
  private readonly colors: number[] = [];
  private readonly m = new Matrix4();
  /** Where the next pieces are put, and how much smaller they are across */
  private origin = { x: 0, y: 0, z: 0, k: 1 };

  constructor(private readonly tile = 4) {}

  /** Draw what follows around another point, `k` times as thick but equally long. Without arguments everything is as usual again. */
  from(at: { x: number; y: number; z: number } = { x: 0, y: 0, z: 0 }, k = 1): this {
    this.origin = { x: at.x, y: at.y, z: at.z, k };
    return this;
  }

  box(w: number, h: number, d: number, at: V3, o: ShapeOptions): this {
    const c = coarse ? 0 : Math.min(o.bevel ?? Math.min(w, h, d) * 0.12, Math.min(w, h, d) * 0.45);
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
    if (c > 0) for (const a of S) {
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

  /**
   * Armour with any outline: a side view given as points [z, y], extruded to `width` along X with
   * bevelled edges. The width can change towards the front (`nose`), back (`tail`), top (`crown`) and
   * bottom (`base`).
   */
  hull(width: number, outline: readonly (readonly [number, number])[], x: number, o: HullOptions): this {
    const n = outline.length;
    const [zs, ys] = [outline.map((p) => p[0]), outline.map((p) => p[1])];
    const [z0, z1, y0, y1] = [Math.min(...zs), Math.max(...zs), Math.min(...ys), Math.max(...ys)];
    const [mz, my] = [zs.reduce((a, b) => a + b) / n, ys.reduce((a, b) => a + b) / n];
    const half = width / 2;
    const c = Math.min(o.bevel ?? Math.min(width, z1 - z0, y1 - y0) * 0.14, half * 0.8);
    const small = 1 - c / Math.max(0.2, Math.min(z1 - z0, y1 - y0) / 2);
    const at = (px: number, z: number, y: number) => {
      const [k, h] = [(z - z0) / (z1 - z0), (y - y0) / (y1 - y0)];
      return new Vector3(px * ((o.nose ?? 1) * (1 - k) + (o.tail ?? 1) * k) * ((o.base ?? 1) * (1 - h) + (o.crown ?? 1) * h), y, z);
    };
    const rings = ([[-half, small], [c - half, 1], [half - c, 1], [half, small]] as const).map(([px, k]) => outline.map(([z, y]) => at(px, mz + (z - mz) * k, my + (y - my) * k)));
    const centre = at(0, mz, my);
    const triangles: Vector3[] = [];
    const add = (a: Vector3, b: Vector3, d: Vector3) => {
      const normal = new Vector3().subVectors(b, a).cross(new Vector3().subVectors(d, a));
      const out = new Vector3().add(a).add(b).add(d).divideScalar(3).sub(centre);
      if (normal.dot(out) >= 0) triangles.push(a, b, d);
      else triangles.push(a, d, b);
    };
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      for (let r = 0; r < 3; r++) {
        const [p, q] = [rings[r]!, rings[r + 1]!];
        add(p[i]!, p[j]!, q[j]!);
        add(p[i]!, q[j]!, q[i]!);
      }
      add(at(-half, mz, my), rings[0]![i]!, rings[0]![j]!);
      add(at(half, mz, my), rings[3]![i]!, rings[3]![j]!);
    }
    return this.push(triangles, [x, 0, 0], { color: o.color, ...(o.yaw && { rot: [0, o.yaw, 0] as const }) });
  }

  /** Cylinder along Y; use `rot` to turn it. */
  cylinder(radius: number, length: number, at: V3, o: ShapeOptions): this {
    const g = new CylinderGeometry(radius * (o.cone ?? 1), radius, length, coarse ? Math.min(6, o.sides ?? 6) : (o.sides ?? 12)).toNonIndexed();
    const p = g.getAttribute('position');
    const list: Vector3[] = [];
    for (let i = 0; i < p.count; i++) list.push(new Vector3().fromBufferAttribute(p, i));
    return this.push(list, at, o);
  }

  /**
   * A body of rotation around Y from a side view given as points [radius, height], from the bottom to the top.
   * Listed from the top to the bottom it is seen from the inside. `paint` colours single plates.
   */
  lathe(profile: readonly (readonly [number, number])[], at: V3, o: { color: number; sides?: number; rot?: V3; paint?: (ring: number, side: number) => number }): this {
    const n = coarse ? Math.max(8, Math.round((o.sides ?? 24) / 3)) : (o.sides ?? 24);
    const point = ([r, y]: readonly [number, number], k: number) => new Vector3(Math.sin((k / n) * Math.PI * 2) * r, y, Math.cos((k / n) * Math.PI * 2) * r);
    for (let i = 0; i < profile.length - 1; i++) {
      const [a, b] = [profile[i]!, profile[i + 1]!];
      for (let k = 0; k < n; k++) {
        const list: Vector3[] = [];
        if (a[0] > 0) list.push(point(a, k), point(a, k + 1), point(b, k + 1));
        if (b[0] > 0) list.push(point(a, k), point(b, k + 1), point(b, k));
        this.push(list, at, { color: o.paint && !coarse ? o.paint(i, k) : o.color, ...(o.rot && { rot: o.rot }) });
      }
    }
    return this;
  }

  /** Cylinder pointing forward (-Z), starting at `at`. */
  barrel(radius: number, length: number, at: V3, o: ShapeOptions): this {
    return this.cylinder(radius, length, [at[0], at[1], at[2] - length / 2], { ...o, rot: [-Math.PI / 2, 0, 0] });
  }

  /** Cylinder along X, for joints. */
  axle(radius: number, width: number, at: V3, o: ShapeOptions): this {
    return this.cylinder(radius, width, at, { ...o, rot: [0, 0, Math.PI / 2] });
  }

  /** A flat piece with any outline and no thickness, which shows its face to `eye`. */
  sheet(outline: readonly V3[], color: number, eye: V3 = [0, 0, 0]): this {
    const p = outline.map((v) => new Vector3(...v));
    const normal = new Vector3().subVectors(p[1]!, p[0]!).cross(new Vector3().subVectors(p[2]!, p[0]!));
    if (normal.dot(new Vector3(...eye).sub(p[0]!)) < 0) p.reverse();
    const triangles: Vector3[] = [];
    for (let i = 1; i < p.length - 1; i++) triangles.push(p[0]!, p[i]!, p[i + 1]!);
    return this.push(triangles, [0, 0, 0], { color });
  }

  private push(points: Vector3[], at: V3, o: ShapeOptions): this {
    const [rx, ry, rz] = o.rot ?? [0, 0, 0];
    this.m.makeRotationFromEuler(new Euler(rx, ry, rz));
    if (o.nod) this.m.multiply(new Matrix4().makeRotationX(o.nod));
    if (o.lie) this.m.multiply(new Matrix4().makeRotationZ(o.lie));
    this.m.setPosition(...at);
    const c = new Color(o.color);
    const q = new Vector3();
    const { x, y, z, k } = this.origin;
    for (const p of points) {
      q.copy(p).applyMatrix4(this.m);
      this.positions.push(q.x * k + x, q.y * k + y, q.z + z);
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
