import { BufferAttribute, BufferGeometry, Group, Mesh, MeshStandardMaterial, Sphere, Vector3 } from 'three';
import type { Terrain } from '../sim/terrain';
import { fbm, smoothstep } from '../sim/terrain';
import type { groundSurfaces } from './textures';

const CHUNK = 24;

/** Rough surfaces reflect the sky almost evenly, so they reuse the diffuse light instead of a costly second lookup. */
export function roughLight(shader: { fragmentShader: string }): void {
  shader.fragmentShader = shader.fragmentShader.replace('#include <lights_fragment_maps>', `
    #ifdef USE_ENVMAP
      vec3 skyLight = getIBLIrradiance(geometryNormal);
      irradiance += skyLight;
      radiance += skyLight * RECIPROCAL_PI;
    #endif`);
}

/** Terrain mesh in chunks, so that only the visible part is drawn. */
export function buildGround(terrain: Terrain, surfaces: ReturnType<typeof groundSurfaces>): Group {
  const { cells, heights, size, biome } = terrain;
  const n = cells + 1;
  const cell = size / cells;
  const at = (i: number, j: number) => heights[Math.max(0, Math.min(cells, j)) * n + Math.max(0, Math.min(cells, i))]!;
  const material = groundMaterial(surfaces, biome === 'city', biome === 'arctic');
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
          const dx = (at(ci + i - 1, cj + j) - at(ci + i + 1, cj + j)) / (2 * cell);
          const dz = (at(ci + i, cj + j - 1) - at(ci + i, cj + j + 1)) / (2 * cell);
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
        }
      }
      const g = new BufferGeometry();
      g.setAttribute('position', new BufferAttribute(position, 3));
      g.setAttribute('normal', new BufferAttribute(normal, 3));
      g.setAttribute('color', new BufferAttribute(color, 3));
      g.setIndex(index);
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

/** Soil on flat ground, rock on slopes, projected from three sides so that cliffs do not smear. */
function groundMaterial({ soil, rock }: ReturnType<typeof groundSurfaces>, city: boolean, snow: boolean): MeshStandardMaterial {
  const material = new MeshStandardMaterial({ vertexColors: true, roughness: snow ? 0.72 : 0.95, metalness: 0 });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      soilMap: { value: soil.map }, soilNormal: { value: soil.normal }, rockMap: { value: rock.map }, rockNormal: { value: rock.normal },
    });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWorld;\nvarying vec3 vUp;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWorld = position;\nvUp = normal;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', /* glsl */ `#include <common>
        varying vec3 vWorld;
        varying vec3 vUp;
        uniform sampler2D soilMap, soilNormal, rockMap, rockNormal;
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
        vec2 inCity = step(abs(vWorld.xz), vec2(400.0, 440.0));
        float inside = inCity.x * inCity.y;
        vec2 toRoad = vec2(abs(mod(vWorld.x, 66.0) - 33.0), abs(mod(vWorld.z + 33.0, 66.0) - 33.0));
        float nearest = min(toRoad.x, toRoad.y);
        float road = (1.0 - smoothstep(9.0, 9.3, nearest)) * inside;
        float curb = smoothstep(9.0, 9.2, nearest) * (1.0 - smoothstep(9.7, 9.9, nearest)) * inside;
        float cross = step(toRoad.x, 9.0) * step(toRoad.y, 9.0);
        float alongRoad = toRoad.x < toRoad.y ? vWorld.z : vWorld.x;
        float line = (1.0 - smoothstep(0.16, 0.24, nearest)) * step(0.5, fract(alongRoad / 7.0)) * (1.0 - cross);
        line += (1.0 - smoothstep(0.1, 0.18, abs(nearest - 8.2))) * (1.0 - cross);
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
