import { BufferAttribute, BufferGeometry, DataTexture, Group, LinearFilter, Mesh, MeshStandardMaterial, Sphere, Vector3 } from 'three';
import type { Terrain } from '../sim/terrain';
import { fbm, noise, smoothstep } from '../sim/terrain';
import type { Vec2 } from '../sim/vec';
import { PLAN, QUAY, cityPlan } from '../sim/streets';
import { roughLight } from './light';
import { regolith } from './Regolith';
import type { groundSurfaces } from './textures';

const CHUNK = 24;

/** Terrain mesh in chunks, so that only the visible part is drawn. */
export function buildGround(terrain: Terrain, surfaces: ReturnType<typeof groundSurfaces>): Group {
  const { cells, heights, size, biome } = terrain;
  const n = cells + 1;
  const cell = size / cells;
  const at = (i: number, j: number) => heights[Math.max(0, Math.min(cells, j)) * n + Math.max(0, Math.min(cells, i))]!;
  const track = biome === 'forest' ? [1.5, 1.22, 0.95] : biome === 'arctic' ? [0.62, 0.56, 0.52] : biome === 'plain' ? [0.66, 0.58, 0.5] : [0.82, 0.78, 0.76];
  const material = biome === 'verdigris' ? regolith() : groundMaterial(surfaces, biome === 'city', biome === 'arctic');
  const group = new Group();

  const index: number[] = [];
  const w = CHUNK + 1;
  for (let j = 0; j < CHUNK; j++) {
    for (let i = 0; i < CHUNK; i++) {
      const a = j * w + i;
      index.push(a, a + w, a + 1, a + 1, a + w, a + w + 1);
    }
  }
  for (let cj = 0; cj < cells; cj += CHUNK) {
    for (let ci = 0; ci < cells; ci += CHUNK) {
      const position = new Float32Array(w * w * 3);
      const normal = new Float32Array(w * w * 3);
      const color = new Float32Array(w * w * 3);
      let low = Infinity;
      let high = -Infinity;
      for (let j = 0; j < w; j++) {
        for (let i = 0; i < w; i++) {
          const k = (j * w + i) * 3;
          const x = terrain.coord(ci + i);
          const z = terrain.coord(cj + j);
          const h = at(ci + i, cj + j);
          low = Math.min(low, h);
          high = Math.max(high, h);
          position.set([x, h, z], k);
          const fall = (before: number, after: number) => {
            // At the corners of a cliff the two sides would cancel out and leave a stripe of snow on the rock.
            if (terrain.works && Math.max(Math.abs(before - h), Math.abs(h - after)) > cell * 2) return (Math.abs(before - h) > Math.abs(h - after) ? before - h : h - after) / cell;
            return (before - after) / (2 * cell);
          };
          let dx = fall(at(ci + i - 1, cj + j), at(ci + i + 1, cj + j));
          let dz = fall(at(ci + i, cj + j - 1), at(ci + i, cj + j + 1));
          if (terrain.works && Math.hypot(dx, dz) < 2) {
            // Triangles are cut along this diagonal, so a cliff can also begin there.
            const across = fall(at(ci + i - 1, cj + j + 1), at(ci + i + 1, cj + j - 1)) / 2;
            if (Math.abs(across) > 1) [dx, dz] = [across, -across];
          }
          const l = Math.hypot(dx, 1, dz);
          normal.set([dx / l, 1 / l, dz / l], k);
          // Large scale variation; hollows are darker.
          const hollow = (at(ci + i - 2, cj + j) + at(ci + i + 2, cj + j) + at(ci + i, cj + j - 2) + at(ci + i, cj + j + 2)) / 4 - h;
          const tone = (0.8 + fbm(x / 120, z / 120, 91, 3) * 0.42) * (1 - smoothstep(0.5, 9, hollow) * 0.4);
          color.set([tone, tone, tone], k);
          if (biome === 'arctic') {
            // The wind has blown the snow off some places, down to the frozen soil.
            const bare = smoothstep(0.54, 0.66, fbm(x / 62, z / 62, 17, 4) * 0.72 + fbm(x / 13, z / 13, 5, 2) * 0.28) * 0.86;
            color.set([tone * (1 - bare * 0.74), tone * (1 - bare * 0.8), tone * (1 - bare * 0.83)], k);
          }
          if (biome === 'abyss' && h > 58) {
            // Snow lies on the shore, down to the line where the waves wash it away.
            const lies = smoothstep(61, 65, h + fbm(x / 14, z / 14, 7, 2) * 2) * (1 - smoothstep(0.55, 1, Math.hypot(dx, dz)) * 0.8);
            color.set([tone * (1 + lies * 1.9), tone * (1 + lies * 1.7), tone * (1 + lies * 3)], k);
          }
          if (biome === 'forest') {
            // Brown needles under the trees, lighter grass in the clearings
            const shade = terrain.wood(x, z);
            color.set([tone * (1 - shade * 0.38), tone * (1 - shade * 0.5), tone * (1 - shade * 0.42)], k);
          }
          if (biome === 'plain') {
            // Strips of stubble, ploughed earth and pasture, their edges a little crooked
            const [u, v] = [x + (fbm(x / 90, z / 90, 61, 2) - 0.5) * 30, z + (fbm(x / 90, z / 90, 71, 2) - 0.5) * 30];
            const [row, turned] = [Math.floor(v / 168), Math.floor(v / 168) % 2 !== 0];
            const lot = noise(Math.floor((turned ? u : u + 60) / (turned ? 62 : 96)) * 7.3, row * 5.7, 83);
            const shade = lot < 0.3 ? [0.44, 0.4, 0.4] : lot < 0.52 ? [0.6, 0.84, 0.56] : lot < 0.75 ? [1.4, 1.26, 0.92] : [0.96, 0.92, 0.84];
            color.set(shade.map((q) => q * tone), k);
          }
          if (biome === 'verdigris') {
            // Not colours, but what its material wants to know: how much salt, how much sulphur, how dark
            const flat = 1 - smoothstep(0.12, 0.4, Math.hypot(dx, dz));
            const salt = Math.max(smoothstep(0.44, 0.66, fbm(x / 150, z / 150, 33, 3)), smoothstep(0, 5, hollow * -1)) * flat;
            let sulphur = 0;
            for (const v of terrain.works?.vents ?? []) {
              const r = Math.hypot(x - v.x, z - v.z) / v.radius;
              if (r > 3.4) continue;
              const vein = 1 - smoothstep(0.03, 0.12, Math.abs(fbm(x / 30, z / 30, 77, 2) - 0.5));
              sulphur = Math.max(sulphur, 1 - smoothstep(0.3, 1.05, r), vein * (1 - smoothstep(0.7, 3.4, r)) * 0.8);
            }
            color.set([salt * (1 - terrain.track(x, z)), sulphur, tone * (1 - terrain.track(x, z) * 0.3)], k);
            continue;
          }
          // Wheels and tracks have worn the roads down.
          const worn = terrain.track(x, z) * 0.85;
          if (worn > 0) for (let q = 0; q < 3; q++) color[k + q] = color[k + q]! * (1 - worn) + tone * track[q]! * worn;
        }
      }
      const g = new BufferGeometry();
      g.setAttribute('position', new BufferAttribute(position, 3));
      g.setAttribute('normal', new BufferAttribute(normal, 3));
      g.setAttribute('color', new BufferAttribute(color, 3));
      // Rooms under the ground have floors of their own.
      const roofed = (k: number) => terrain.room(terrain.coord(ci + (k % CHUNK) + 0.5), terrain.coord(cj + Math.floor(k / CHUNK) + 0.5)) !== null;
      const holes = terrain.works?.rooms.length ? Array.from({ length: CHUNK * CHUNK }, (_, k) => roofed(k)) : [];
      g.setIndex(holes.includes(true) ? index.filter((_, k) => !holes[Math.floor(k / 6)]) : index);
      const half = (CHUNK * cell) / 2;
      const centre = new Vector3(terrain.coord(ci) + half, (low + high) / 2, terrain.coord(cj) + half);
      g.boundingSphere = new Sphere(centre, Math.hypot(half, half, (high - low) / 2));
      const mesh = new Mesh(g, material);
      mesh.receiveShadow = true;
      group.add(mesh);
    }
  }
  return group;
}

/** Blacken the ground around a place where the wood has burnt down. `group` is what `buildGround` has made. */
export function scorch(group: Group, terrain: Terrain, at: Vec2, radius: number): void {
  const cell = terrain.size / terrain.cells;
  const across = Math.ceil(terrain.cells / CHUNK);
  const w = CHUNK + 1;
  const chunk = (v: number) => Math.floor((v / terrain.size + 0.5) * across);
  for (let cj = Math.max(0, chunk(at.z - radius)); cj <= Math.min(across - 1, chunk(at.z + radius)); cj++) {
    for (let ci = Math.max(0, chunk(at.x - radius)); ci <= Math.min(across - 1, chunk(at.x + radius)); ci++) {
      const color = (group.children[cj * across + ci] as Mesh).geometry.getAttribute('color') as BufferAttribute;
      const [x0, z0] = [terrain.coord(ci * CHUNK), terrain.coord(cj * CHUNK)];
      for (let j = Math.max(0, Math.floor((at.z - radius - z0) / cell)); j <= Math.min(CHUNK, Math.ceil((at.z + radius - z0) / cell)); j++) {
        for (let i = Math.max(0, Math.floor((at.x - radius - x0) / cell)); i <= Math.min(CHUNK, Math.ceil((at.x + radius - x0) / cell)); i++) {
          const k = 1 - 0.45 * (1 - smoothstep(0.35, 1, Math.hypot(x0 + i * cell - at.x, z0 + j * cell - at.z) / radius));
          const n = j * w + i;
          // Neighbouring places overlap; it never gets blacker than soot.
          color.setXYZ(n, Math.max(0.09, color.getX(n) * k), Math.max(0.085, color.getY(n) * k), Math.max(0.08, color.getZ(n) * k));
        }
      }
      color.needsUpdate = true;
    }
  }
}

/** Plan of the streets for the shader: distances in steps of an eighth of a metre, 128 being the kerb. */
let streetMap: DataTexture | null = null;
function streets(): DataTexture {
  if (streetMap) return streetMap;
  const { edge, middle, second } = cityPlan();
  const data = new Uint8Array(edge.length * 4);
  const byte = (v: number) => Math.max(0, Math.min(255, 128 + v * 8));
  for (let k = 0; k < edge.length; k++) data.set([byte(edge[k]!), byte(middle[k]!), byte(second[k]!), Math.max(0, Math.min(255, 255 - edge[k]! * 5))], k * 4);
  streetMap = new DataTexture(data, PLAN.cells, PLAN.cells);
  streetMap.magFilter = streetMap.minFilter = LinearFilter;
  streetMap.needsUpdate = true;
  return streetMap;
}

/** Soil on flat ground, rock on slopes, projected from three sides so that cliffs do not smear. */
function groundMaterial({ soil, rock }: ReturnType<typeof groundSurfaces>, city: boolean, snow: boolean): MeshStandardMaterial {
  const material = new MeshStandardMaterial({ vertexColors: true, roughness: snow ? 0.72 : 0.95, metalness: 0 });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      soilMap: { value: soil.map }, soilNormal: { value: soil.normal }, rockMap: { value: rock.map }, rockNormal: { value: rock.normal },
      ...(city ? { streetMap: { value: streets() } } : {}),
    });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWorld;\nvarying vec3 vUp;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWorld = position;\nvUp = normal;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', /* glsl */ `#include <common>
        varying vec3 vWorld;
        varying vec3 vUp;
        uniform sampler2D soilMap, soilNormal, rockMap, rockNormal;
        ${city ? 'uniform sampler2D streetMap;' : ''}
        float gRock;`)
      .replace('#include <map_fragment>', /* glsl */ `
        vec3 gN = normalize(vUp);
        float edge = texture2D(soilNormal, vWorld.xz * 0.03).a;
        gRock = smoothstep(0.86, 0.66, gN.y + (edge - 0.5) * 0.16);
        // Most of the ground is only soil or only rock, so the other one is not even looked up.
        // At the edge of each branch its share is nearly zero, which hides a wrong mip level there.
        float side = step(abs(gN.x), abs(gN.z));
        vec2 soilUv = vWorld.xz;
        vec2 rockUv = mix(vWorld.zy, vWorld.xy, side) * 0.052;
        vec3 soilC = vec3(0.0), rockC = vec3(0.0);
        vec2 sn = vec2(0.0), rn = vec2(0.0);
        if (gRock < 1.0) {
          vec3 far = texture2D(soilMap, soilUv * 0.0137).rgb;
          soilC = texture2D(soilMap, soilUv * 0.085).rgb * mix(vec3(1.0), far / max(0.12, dot(far, vec3(0.333))), 0.35) * (0.62 + dot(far, vec3(0.333)) * 0.75);
          sn = (texture2D(soilNormal, soilUv * 0.085).xy - 0.5) * 1.5 + (texture2D(soilNormal, soilUv * 0.019).xy - 0.5) * 0.7;
        }
        if (gRock > 0.0) {
          rockC = texture2D(rockMap, rockUv).rgb * (0.7 + texture2D(rockMap, rockUv * 0.23).g * 0.75);
          rn = (texture2D(rockNormal, rockUv).xy - 0.5) * 2.4;
        }
        ${city ? /* glsl */ `
        // Distance to the kerb, to the middle of the street, and to the kerb of the street that crosses it
        vec4 plan = texture2D(streetMap, (vWorld.xz + ${PLAN.half}.0) / ${PLAN.cell * PLAN.cells}.0 + ${(0.5 / PLAN.cells).toFixed(7)});
        vec3 far = (plan.rgb * 255.0 - 128.0) / 8.0;
        float inside = smoothstep(0.32, 0.5, plan.a) * step(vWorld.x, ${QUAY}.0);
        float road = 1.0 - smoothstep(-0.15, 0.15, far.x);
        float curb = smoothstep(-0.1, 0.1, far.x) * (1.0 - smoothstep(0.5, 0.7, far.x));
        float cross = 1.0 - smoothstep(0.0, 1.5, far.z);
        float line = (1.0 - smoothstep(0.22, 0.34, far.y)) * step(0.5, fract((vWorld.x * 0.8 + vWorld.z) / 7.0)) * (1.0 - cross);
        line += (1.0 - smoothstep(0.12, 0.24, abs(far.x + 0.9))) * (1.0 - cross);
        vec2 slab = abs(fract(vWorld.xz / 4.0) - 0.5);
        soilC *= mix(1.0, 0.72, inside * smoothstep(0.485, 0.495, max(slab.x, slab.y)));
        soilC = mix(soilC, soilC * vec3(0.33, 0.34, 0.37), road);
        soilC = mix(soilC, vec3(0.5), curb * 0.6);
        soilC = mix(soilC, vec3(0.55, 0.5, 0.36), line * road * 0.75);` : ''}
        diffuseColor.rgb *= mix(soilC, rockC, gRock);`)
      .replace('#include <normal_fragment_maps>', /* glsl */ `
        vec3 bent = gN + mix(vec3(sn.x, 0.0, sn.y) * ${city ? '0.4' : '0.8'}, mix(vec3(0.0, rn.y, rn.x), vec3(rn.x, rn.y, 0.0), side), gRock);
        normal = normalize((viewMatrix * vec4(normalize(bent), 0.0)).xyz);`);
    if (!snow) roughLight(shader);
  };
  return material;
}
