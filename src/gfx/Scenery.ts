import {
  AdditiveBlending, BufferAttribute, BufferGeometry, Color, ConeGeometry, Group, IcosahedronGeometry, InstancedMesh, MeshBasicMaterial,
  MeshStandardMaterial, Object3D, Points, ShaderMaterial, type Material,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Arena } from '../sim/arena';
import { createRandom, distance2d, type Vec2 } from '../sim/vec';
import type { BiomeLook } from './biomes';
import { ShapeBuilder } from './shapes';
import type { Surface } from './textures';

function tint(g: BufferGeometry, color: number, top?: number): BufferGeometry {
  const a = new Color(color);
  const b = new Color(top ?? color);
  const p = g.getAttribute('position');
  g.computeBoundingBox();
  const { min, max } = g.boundingBox!;
  const data = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const t = (p.getY(i) - min.y) / (max.y - min.y || 1);
    data.set([a.r + (b.r - a.r) * t, a.g + (b.g - a.g) * t, a.b + (b.b - a.b) * t], i * 3);
  }
  g.setAttribute('color', new BufferAttribute(data, 3));
  return g;
}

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

function pine(): BufferGeometry {
  const parts: BufferGeometry[] = [tint(new ConeGeometry(0.35, 3, 6).translate(0, 1.2, 0).toNonIndexed(), 0x3a2c22)];
  for (let i = 0; i < 4; i++) parts.push(tint(new ConeGeometry(2.5 - i * 0.52, 3.4, 8, 1, true).translate(0, 3.2 + i * 1.9, 0).toNonIndexed(), 0x1d3428, 0xd8e4ea));
  return mergeGeometries(parts);
}

/** Small things without collision: rocks, trees, street lamps, and falling snow or drifting dust. */
export class Scenery {
  readonly group = new Group();
  private readonly weather: Points<BufferGeometry, ShaderMaterial> | null;

  constructor(arena: Arena, look: BiomeLook, surface: Surface, keepClear: readonly Vec2[]) {
    const { terrain } = arena;
    const random = createRandom(terrain.seed * 91 + 3);
    const o = new Object3D();
    const scatter = (g: BufferGeometry, m: Material, count: number, size: () => number, sink: number, clear: number, allowed: (x: number, z: number, slope: number) => boolean) => {
      const mesh = new InstancedMesh(g, m, count);
      let n = 0;
      for (let tries = 0; n < count && tries < count * 6; tries++) {
        const x = (random() - 0.5) * 1560;
        const z = (random() - 0.5) * 1560;
        const h = terrain.height(x, z);
        const slope = Math.hypot(terrain.height(x + 3, z) - h, terrain.height(x, z + 3) - h) / 3;
        if (!allowed(x, z, slope) || keepClear.some((p) => distance2d(p, { x, z }) < clear) || arena.obstacle(x, z, h, 3)) continue;
        const s = size();
        o.position.set(x, h - s * sink, z);
        o.rotation.set(0, random() * 6.28, 0);
        o.scale.set(s, s * (0.8 + random() * 0.4), s);
        o.updateMatrix();
        mesh.setMatrixAt(n++, o.matrix);
      }
      mesh.count = n;
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.computeBoundingSphere();
      this.group.add(mesh);
    };

    const city = terrain.biome === 'city';
    const stone = new MeshStandardMaterial({ map: surface.map, normalMap: surface.normal, roughness: 1, color: 0xd8d8d8 });
    const outside = (x: number, z: number) => !city || Math.abs(x) > 410 || Math.abs(z) > 450;
    for (let i = 0; i < 3; i++) {
      scatter(rock(i * 7 + 1), stone, 170, () => 0.5 + random() ** 4 * 3.4, 0.2, 14, (x, z, slope) => slope < 0.7 && outside(x, z));
    }
    if (terrain.biome === 'arctic') {
      const wood = new MeshStandardMaterial({ vertexColors: true, roughness: 0.95, flatShading: true });
      scatter(pine(), wood, 620, () => 0.85 + random() * 0.95, 0.02, 34, (x, z, slope) => slope < 0.5 && Math.sin(x / 95) * Math.cos(z / 80) > 0.05);
    }
    if (terrain.biome === 'desert') {
      const bush = new MeshStandardMaterial({ color: 0x7a6a3c, roughness: 1, flatShading: true });
      scatter(new IcosahedronGeometry(0.8, 0), bush, 420, () => 0.5 + random() * 0.9, 0.1, 6, (_x, _z, slope) => slope < 0.35);
    }
    if (city) this.lamps(arena);

    this.weather = look.weather === 'none' ? null : this.particles(look);
  }

  private lamps(arena: Arena): void {
    const post = new ShapeBuilder().cylinder(0.14, 9, [0, 4.5, 0], { color: 0x3c4044, sides: 6 }).box(0.18, 0.18, 2.6, [0, 9, -1.2], { color: 0x3c4044 }).build();
    const bulb = new ShapeBuilder().box(0.5, 0.16, 1.1, [0, 8.86, -2.3], { color: 0xffc888 }).build();
    const pool = new ConeGeometry(4.6, 8.8, 14, 1, true).translate(0, 4.4, -2.3);
    const spots: [number, number, number][] = [];
    for (let i = -5; i <= 5; i++) {
      for (let j = -6; j <= 5; j++) spots.push([i * 66 + 23.2, j * 66 - 33 + ((i + j) % 2 ? 14 : -14), -Math.PI / 2]);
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
