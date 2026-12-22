import {
  AdditiveBlending, BufferAttribute, BufferGeometry, Color, ConeGeometry, Group, IcosahedronGeometry, InstancedMesh, Matrix4, MeshBasicMaterial,
  MeshStandardMaterial, Object3D, Points, ShaderMaterial, Vector3, type Material,
} from 'three';
import type { Arena } from '../sim/arena';
import { createRandom, distance2d, type Vec2 } from '../sim/vec';
import { PAVEMENT, QUAY, cityPlan, toKerb } from '../sim/streets';
import type { BiomeLook } from './biomes';
import { broadleaf, cactus, plantMaterial, shrub, snag, spruce } from './plants';
import { ShapeBuilder } from './shapes';
import type { Surface } from './textures';

/** Rock with an uneven surface; the seed picks the shape. */
function rock(seed: number): BufferGeometry {
  const g = new IcosahedronGeometry(1, 2);
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
    const n = 0.78 + 0.2 * Math.sin(x * 3.1 + seed) * Math.cos(z * 2.7 + seed * 2) + 0.16 * Math.sin(y * 5.3 + x * 4 + seed * 3);
    p.setXYZ(i, x * n, y * n * 0.78, z * n);
  }
  g.computeVertexNormals();
  return g;
}

/** Something that a mech can walk down. */
interface Tree {
  mesh: InstancedMesh;
  index: number;
  x: number;
  z: number;
  /** Place, turn and size of the standing tree */
  stand: Matrix4;
  axis: Vector3;
  angle: number;
  speed: number;
}
const CELL = 16;
const cellOf = (x: number, z: number) => Math.floor(x / CELL) * 1000 + Math.floor(z / CELL);
const turned = new Matrix4();
const moved = new Matrix4();

/** Small things without collision: rocks, trees, street lamps, and falling snow or drifting dust. */
export class Scenery {
  readonly group = new Group();
  private readonly trees = new Map<number, Tree[]>();
  private falling: Tree[] = [];
  private readonly weather: Points<BufferGeometry, ShaderMaterial> | null;

  /** Colours of the street lamps */
  readonly lights: Color[] = [];

  constructor(arena: Arena, look: BiomeLook, surface: Surface, keepClear: readonly Vec2[]) {
    const { terrain } = arena;
    const random = createRandom(terrain.seed * 91 + 3);
    const o = new Object3D();
    const scatter = (g: BufferGeometry, m: Material, count: number, size: () => number, sink: number, clear: number, allowed: (x: number, z: number, slope: number) => boolean, breaks = false) => {
      const list: Matrix4[] = [];
      const goal = Math.round(count * more);
      for (let tries = 0; list.length < goal && tries < goal * 14; tries++) {
        const x = (random() - 0.5) * arena.edge * 2;
        const z = (random() - 0.5) * arena.edge * 2;
        const h = terrain.height(x, z);
        const slope = Math.hypot(terrain.height(x + 3, z) - h, terrain.height(x, z + 3) - h) / 3;
        if (!allowed(x, z, slope) || keepClear.some((p) => distance2d(p, { x, z }) < clear) || terrain.track(x, z) > 0.15 || arena.obstacle(x, z, h, 3)) continue;
        const s = size();
        o.position.set(x, h - s * sink, z);
        o.rotation.set(0, random() * 6.28, 0);
        o.scale.set(s, s * (0.8 + random() * 0.4), s);
        o.updateMatrix();
        list.push(o.matrix.clone());
      }
      this.place(g, m, list, breaks);
    };

    const city = terrain.biome === 'city';
    // Bigger battlefields get more of everything.
    const more = (terrain.size / 1728) ** 2;
    const stone = new MeshStandardMaterial({ map: surface.map, normalMap: surface.normal, roughness: 1, color: 0xd8d8d8 });
    const outside = (x: number, z: number) => !city || (x < QUAY - 4 && toKerb(x, z) > 22);
    for (let i = 0; i < 3; i++) {
      scatter(rock(i * 7 + 1), stone, 170, () => 0.5 + random() ** 4 * 3.4, 0.2, 14, (x, z, slope) => slope < 0.7 && outside(x, z));
    }
    const plants = plantMaterial(terrain.biome === 'arctic');
    if (terrain.biome === 'arctic') {
      const wood = (x: number, z: number, slope: number) => slope < 0.6 && random() < terrain.wood(x, z);
      for (let i = 0; i < 3; i++) scatter(spruce(i * 5 + 2, i / 2), plants, 520, () => 0.85 + random() ** 1.5 * 1.25, 0.02, 34, wood, true);
      scatter(snag(4, 9, 0x8a8078), plants, 110, () => 0.6 + random() * 0.7, 0.02, 30, (_x, _z, slope) => slope < 0.5, true);
    }
    if (terrain.biome === 'forest') {
      // Tall trunks close together, with undergrowth at the edges of the clearings
      const wood = (x: number, z: number, slope: number) => slope < 0.75 && random() < terrain.wood(x, z);
      for (let i = 0; i < 3; i++) scatter(spruce(i * 5 + 2, i / 2), plants, 760, () => 1.1 + random() ** 1.4 * 1.15, 0.02, 26, wood, true);
      for (let i = 0; i < 2; i++) scatter(broadleaf(i + 3), plants, 210, () => 0.9 + random() * 0.9, 0.02, 26, (x, z, slope) => slope < 0.5 && terrain.wood(x, z) < 0.8, true);
      scatter(shrub(5), plants, 700, () => 0.7 + random() ** 2 * 1.4, 0.05, 6, (_x, _z, slope) => slope < 0.6);
      scatter(snag(4, 9, 0x6a5c50), plants, 60, () => 0.7 + random() * 0.7, 0.02, 26, (_x, _z, slope) => slope < 0.5, true);
    }
    if (terrain.biome === 'desert' || terrain.biome === 'mesa') {
      for (let i = 0; i < 2; i++) scatter(shrub(i + 3), plants, 520, () => 0.8 + random() ** 2 * 1.7, 0.05, 6, (_x, _z, slope) => slope < 0.4);
      const flat = (x: number, z: number, slope: number) => slope < 0.3 && Math.sin(x / 70 + 1) * Math.cos(z / 60) > 0;
      for (let i = 0; i < 2; i++) scatter(cactus(i * 3 + 1), plants, 150, () => 0.75 + random() * 0.7, 0.02, 24, flat, true);
      scatter(snag(9, 7, 0xb09a80), plants, 130, () => 0.6 + random() * 0.7, 0.02, 24, (_x, _z, slope) => slope < 0.4, true);
    }
    if (city) {
      this.lamps(arena);
      this.streets(arena, plants, random);
      for (let i = 0; i < 2; i++) scatter(broadleaf(i + 1), plants, 420, () => 0.7 + random() * 0.8, 0.02, 24, (x, z, slope) => slope < 0.5 && outside(x, z), true);
    }

    this.weather = look.weather === 'none' ? null : this.particles(look);
  }

  /** Divided into squares of the map, so that only those in view are drawn. */
  private place(g: BufferGeometry, m: Material, list: readonly Matrix4[], breaks: boolean, colors?: readonly number[]): void {
    const parts = new Map<number, number[]>();
    list.forEach(({ elements: e }, i) => {
      const key = Math.floor((e[12]! + 1200) / 267) * 9 + Math.floor((e[14]! + 1200) / 267);
      parts.set(key, [...(parts.get(key) ?? []), i]);
    });
    for (const part of parts.values()) {
      const mesh = new InstancedMesh(g, m, part.length);
      part.forEach((i, index) => {
        const stand = list[i]!;
        mesh.setMatrixAt(index, stand);
        if (colors) mesh.setColorAt(index, new Color(colors[i]!));
        if (!breaks) return;
        const [x, z] = [stand.elements[12]!, stand.elements[14]!];
        const cell = cellOf(x, z);
        const tree = { mesh, index, x, z, stand, axis: new Vector3(), angle: 0, speed: 0 };
        this.trees.set(cell, [...(this.trees.get(cell) ?? []), tree]);
      });
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.computeBoundingSphere();
      // Room for trees that fall over
      if (breaks) mesh.boundingSphere!.radius += 12;
      this.group.add(mesh);
    }
  }

  /** Whoever walks into a tree knocks it over. Returns the places where one has just been hit. */
  trample(walkers: readonly { x: number; z: number; radius: number }[], dt: number): Vec2[] {
    const hit: Vec2[] = [];
    for (const w of walkers) {
      for (let i = -1; i <= 1; i++) {
        for (let j = -1; j <= 1; j++) {
          const cell = cellOf(w.x + i * CELL, w.z + j * CELL);
          const list = this.trees.get(cell);
          if (!list) continue;
          const left = list.filter((tree) => {
            const [dx, dz] = [tree.x - w.x, tree.z - w.z];
            const d = Math.hypot(dx, dz);
            if (d > w.radius + 0.4) return true;
            // Falls away from the one who hit it
            tree.axis.set(dz, 0, -dx).normalize();
            if (d < 0.01) tree.axis.set(1, 0, 0);
            tree.speed = 0.7;
            this.falling.push(tree);
            hit.push(tree);
            return false;
          });
          if (left.length < list.length) this.trees.set(cell, left);
        }
      }
    }
    for (const tree of this.falling) {
      tree.speed += Math.sin(tree.angle + 0.15) * 3.2 * dt;
      tree.angle = Math.min(1.5, tree.angle + tree.speed * dt);
      const { elements: e } = tree.stand;
      // Turn around the foot of the tree
      turned.makeRotationAxis(tree.axis, tree.angle);
      moved.copy(tree.stand).setPosition(0, 0, 0).premultiply(turned).setPosition(e[12]!, e[13]!, e[14]!);
      tree.mesh.setMatrixAt(tree.index, moved);
      tree.mesh.instanceMatrix.needsUpdate = true;
    }
    this.falling = this.falling.filter((tree) => tree.angle < 1.5);
    return hit;
  }

  /** Parked cars and trees along the pavements. */
  private streets(arena: Arena, plants: Material, random: () => number): void {
    const car = new ShapeBuilder(3).box(1.9, 0.75, 4.5, [0, 0.75, 0], { color: 0xffffff, bevel: 0.16, front: [0.94, 0.86] }).box(1.65, 0.68, 2.4, [0, 1.42, 0.25], { color: 0x20262c, top: [0.84, 0.66], bevel: 0.1 })
      .box(1.42, 0.08, 1.5, [0, 1.78, 0.25], { color: 0xffffff }).box(1.95, 0.24, 0.2, [0, 0.55, -2.2], { color: 0x303234 }).box(1.95, 0.24, 0.2, [0, 0.55, 2.2], { color: 0x303234 });
    for (const x of [-0.88, 0.88]) for (const z of [-1.4, 1.4]) car.axle(0.36, 0.26, [x, 0.36, z], { color: 0x101112, sides: 10 });
    for (const x of [-0.65, 0.65]) car.box(0.36, 0.16, 0.08, [x, 0.86, -2.24], { color: 0xe8e4d0 }).box(0.36, 0.16, 0.08, [x, 0.86, 2.24], { color: 0x90180c });
    const PAINTS = [0x7a2a22, 0x2a4058, 0x8a8c8e, 0x34383a, 0x8c7a4a, 0x3e5a46, 0xb4b0a6];
    const cars: Matrix4[] = [];
    const colors: number[] = [];
    const trees: Matrix4[] = [];
    const o = new Object3D();
    for (const { half, line } of cityPlan().streets) {
      for (let k = 2; k < line.length; k += 2) {
        const [a, b] = [line[k - 1]!, line[k]!];
        const l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
        const [tx, tz] = [(b.x - a.x) / l, (b.z - a.z) / l];
        const put = (off: number, turn: number, size: number, sink: number, kerb: number) => {
          const [x, z] = [b.x - tz * off, b.z + tx * off];
          const h = arena.terrain.height(x, z);
          if (toKerb(x, z) < kerb || arena.obstacle(x, z, h, 1)) return null;
          o.position.set(x, h - sink, z);
          o.rotation.set(0, Math.atan2(-tx, -tz) + turn, 0);
          o.scale.setScalar(size);
          o.updateMatrix();
          return o.matrix.clone();
        };
        const side = random() < 0.5 ? 1 : -1;
        const roll = random();
        if (roll < 0.26) {
          // Parked at the kerb; what stands farther in lies on another street
          const m = put((half - 1.6) * side, (random() < 0.5 ? Math.PI : 0) + (random() - 0.5) * 0.12, 1, 0, -2.4);
          if (!m) continue;
          cars.push(m);
          colors.push(PAINTS[Math.floor(random() * PAINTS.length)]!);
        } else if (roll < 0.42) {
          const m = put((half + 1.6) * side, random() * 6, 0.7 + random() * 0.3, 0.05, 0.8);
          if (m) trees.push(m);
        }
      }
    }
    this.place(car.build(), new MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.25 }), cars, false, colors);
    this.place(broadleaf(7), plants, trees, true);
  }

  private lamps(arena: Arena): void {
    const post = new ShapeBuilder().cylinder(0.14, 9, [0, 4.5, 0], { color: 0x3c4044, sides: 6 }).box(0.18, 0.18, 2.6, [0, 9, -1.2], { color: 0x3c4044 }).build();
    const bulb = new ShapeBuilder().box(0.5, 0.16, 1.1, [0, 8.86, -2.3], { color: 0xffc888 }).build();
    const pool = new ConeGeometry(4.6, 8.8, 14, 1, true).translate(0, 4.4, -2.3);
    const spots: [number, number, number][] = [];
    for (const { half, line } of cityPlan().streets) {
      for (let k = 4, side = 1; k < line.length; k += 7, side = -side) {
        const [a, b] = [line[k - 1]!, line[k]!];
        const l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
        const [nx, nz] = [(-(b.z - a.z) / l) * side, ((b.x - a.x) / l) * side];
        const [x, z] = [b.x + nx * (half + 0.9), b.z + nz * (half + 0.9)];
        const kerb = toKerb(x, z);
        // The arm of the lamp points at the street.
        if (kerb > 0.4 && kerb < PAVEMENT && !arena.obstacle(x, z, arena.terrain.height(x, z), 0.4)) spots.push([x, z, Math.atan2(nx, nz)]);
      }
    }
    const meshes = [
      new InstancedMesh(post, new MeshStandardMaterial({ vertexColors: true, roughness: 0.7 }), spots.length),
      new InstancedMesh(bulb, new MeshBasicMaterial({ vertexColors: true, color: new Color(2.4, 2.4, 2.4) }), spots.length),
      new InstancedMesh(pool, new MeshBasicMaterial({ color: 0xffb060, transparent: true, opacity: 0.045, blending: AdditiveBlending, depthWrite: false, side: 2 }), spots.length),
    ];
    const o = new Object3D();
    spots.forEach(([x, z, r], i) => {
      o.position.set(x, arena.terrain.height(x, z), z);
      o.rotation.y = r;
      o.updateMatrix();
      for (const m of meshes) m.setMatrixAt(i, o.matrix);
    });
    for (const m of meshes) m.computeBoundingSphere();
    this.lights.push(...meshes.slice(1).map((m) => (m.material as MeshBasicMaterial).color));
    this.group.add(...meshes);
  }

  private particles(look: BiomeLook): Points<BufferGeometry, ShaderMaterial> {
    const snow = look.weather === 'snow';
    const count = snow ? 1500 : 500;
    const g = new BufferGeometry();
    const data = new Float32Array(count * 3);
    for (let i = 0; i < data.length; i++) data[i] = Math.random();
    g.setAttribute('position', new BufferAttribute(data, 3));
    const points = new Points(g, new ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { time: { value: 0 }, eye: { value: [0, 0, 0] }, color: { value: new Color(look.dust) }, scale: { value: 400 } },
      vertexShader: /* glsl */ `
        uniform float time, scale; uniform vec3 eye; varying float vAlpha;
        void main() {
          vec3 box = vec3(${snow ? '70.0, 40.0, 70.0' : '90.0, 26.0, 90.0'});
          vec3 drift = vec3(${snow ? '3.0, -5.5, 1.5' : '9.0, 0.3, 3.0'}) * time;
          drift.x += sin(time * 0.7 + position.y * 40.0) * 0.8;
          vec3 p = mod(position * box + drift - eye, box) - box * 0.5;
          vec4 v = viewMatrix * vec4(p + eye, 1.0);
          float d = -v.z;
          vAlpha = smoothstep(1.0, 5.0, d) * (1.0 - smoothstep(20.0, 38.0, length(p)));
          gl_PointSize = ${snow ? '0.13' : '0.09'} * scale / max(d, 1.0);
          gl_Position = projectionMatrix * v;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 color; varying float vAlpha;
        void main() {
          float r = length(gl_PointCoord - 0.5) * 2.0;
          gl_FragColor = vec4(color, vAlpha * smoothstep(1.0, 0.3, r) * ${snow ? '0.85' : '0.4'});
          #include <colorspace_fragment>
        }`,
    }));
    points.frustumCulled = false;
    points.renderOrder = 8;
    this.group.add(points);
    return points;
  }

  update(time: number, eye: { x: number; y: number; z: number }, pixels: number): void {
    if (!this.weather) return;
    const u = this.weather.material.uniforms;
    u.time!.value = time;
    u.eye!.value = [eye.x, eye.y, eye.z];
    u.scale!.value = pixels;
  }
}
