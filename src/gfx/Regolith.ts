import { DataTexture, LinearFilter, LinearMipmapLinearFilter, MeshStandardMaterial, RepeatWrapping } from 'three';
import { roughLight } from './light';
import { tileFbm } from './textures';

/** Ground of the green moon. Its pictures are small and soft on purpose, like those of old games; only their grid must never show. */

const SIZE = 128;

/** One small picture: slope in x and z, tone, and a second tone with larger blots */
function surface(height: (u: number, v: number) => number, blots: (u: number, v: number) => number, strength: number): DataTexture {
  const h = Float32Array.from({ length: SIZE * SIZE }, (_, i) => height((i % SIZE) / SIZE, Math.floor(i / SIZE) / SIZE));
  const at = (x: number, y: number) => h[((y + SIZE) % SIZE) * SIZE + ((x + SIZE) % SIZE)]!;
  const byte = (v: number) => Math.max(0, Math.min(255, Math.round(v * 255)));
  const data = new Uint8Array(SIZE * SIZE * 4);
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    data.set([byte(0.5 + (at(x - 1, y) - at(x + 1, y)) * strength), byte(0.5 + (at(x, y - 1) - at(x, y + 1)) * strength), byte(at(x, y)), byte(blots(x / SIZE, y / SIZE))], (y * SIZE + x) * 4);
  }
  const t = new DataTexture(data, SIZE, SIZE);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.minFilter = LinearMipmapLinearFilter;
  t.magFilter = LinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

/** Stretches the middle of the noise, which seldom comes near 0 or 1 */
const wide = (n: number) => Math.max(0, Math.min(1, (n - 0.5) * 1.9 + 0.5));

let made: Record<'soil' | 'rock', DataTexture> | null = null;
const surfaces = (): Record<'soil' | 'rock', DataTexture> => (made ??= {
  soil: surface((u, v) => wide(tileFbm(u, v, 5, 11, 4)), (u, v) => wide(tileFbm(u, v, 3, 47, 3)), 0.9),
  rock: surface((u, v) => {
    const warp = tileFbm(u, v, 4, 14, 3);
    return wide(tileFbm(u, v, 6, 41, 4) * 0.7 + Math.abs(((v * 5 + warp * 1.4) % 1) - 0.5) * 0.6);
  }, (u, v) => wide(tileFbm(u, v, 3, 53, 3)), 1.1),
});

export function regolith(): MeshStandardMaterial {
  const material = new MeshStandardMaterial({ vertexColors: true, roughness: 0.96, metalness: 0 });
  material.onBeforeCompile = (shader) => {
    const { soil, rock } = surfaces();
    Object.assign(shader.uniforms, { soilMap: { value: soil }, rockMap: { value: rock } });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', /* glsl */ `#include <common>
        varying vec3 vWorld, vUp, vSlow;
        uniform sampler2D soilMap, rockMap;`)
      .replace('#include <begin_vertex>', /* glsl */ `#include <begin_vertex>
        vWorld = position;
        vUp = normal;
        // Slow noise from the same pictures, laid out over hundreds of metres in directions that never meet again. It is so soft that each corner of the land is enough.
        vec2 q1 = vec2(position.x * 0.80 - position.z * 0.60, position.x * 0.60 + position.z * 0.80);
        vec2 q2 = vec2(position.x * 0.28 + position.z * 0.96, position.z * 0.28 - position.x * 0.96);
        vSlow = vec3(textureLod(soilMap, q1 / 1130.0 + 0.13, 0.0).a, textureLod(rockMap, q2 / 470.0, 0.0).a, textureLod(soilMap, q1 / 173.0 + 0.41, 1.0).a);`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', /* glsl */ `#include <common>
        varying vec3 vWorld, vUp, vSlow;
        uniform sampler2D soilMap, rockMap;
        vec3 gBent;
        // Slow noise picks one of eight places in the picture and fades to the next, so no two tiles of the grid look alike.
        vec4 strewn(sampler2D map, vec2 uv, float pick) {
          float k = pick * 8.0, i = floor(k), f = fract(k);
          vec2 dx = dFdx(uv), dy = dFdy(uv);
          vec4 a = textureGrad(map, uv + sin(vec2(3.0, 7.0) * i), dx, dy);
          vec4 b = textureGrad(map, uv + sin(vec2(3.0, 7.0) * (i + 1.0)), dx, dy);
          return mix(a, b, smoothstep(0.2, 0.8, f - 0.1 * (a.z - b.z)));
        }`)
      .replace('#include <map_fragment>', /* glsl */ `
        vec3 gN = normalize(vUp);
        vec2 p = vWorld.xz;
        vec2 q1 = vec2(p.x * 0.80 - p.y * 0.60, p.x * 0.60 + p.y * 0.80);
        vec2 q2 = vec2(p.x * 0.28 + p.y * 0.96, p.y * 0.28 - p.x * 0.96);
        float n1 = vSlow.x, n2 = vSlow.y, n3 = vSlow.z;
        // Vertex colours say where the hollows with salt are (red), and where sulphur has come out (green).
        float steep = smoothstep(0.93, 0.76, gN.y + (n3 - 0.5) * 0.06);
        float salt = smoothstep(0.25, 0.95, vColor.r + (n3 - 0.5) * 0.7) * (1.0 - steep);
        float sulphur = smoothstep(0.2, 0.9, vColor.g + (n3 - 0.5) * 0.5);

        // The same picture again five times larger takes over where the fine one melts into one grey.
        vec4 far = strewn(soilMap, q2 / 109.0, n2);
        float away = smoothstep(380.0, 700.0, distance(vWorld, cameraPosition));
        vec4 near = away < 1.0 ? mix(strewn(soilMap, q1 / 21.0, n1 * 0.6 + n3 * 0.4), vec4(0.5), away) : vec4(0.5);
        float grain = near.z * 0.6 + far.z * 0.4;
        vec2 slope = near.xy - 0.5;
        vec3 c = mix(vec3(0.050, 0.056, 0.070), vec3(0.165, 0.172, 0.190), grain);
        c *= mix(vec3(1.08, 1.0, 0.88), vec3(0.90, 0.99, 1.10), n1) * (0.72 + 0.56 * n2);
        c = mix(c, mix(vec3(0.155, 0.165, 0.150), vec3(0.285, 0.295, 0.262), grain), salt * 0.7);
        if (steep > 0.0) {
          // Slopes are seen from the side, or the picture would run down them in stripes.
          float side = step(abs(gN.x), abs(gN.z));
          vec4 r = strewn(rockMap, mix(vWorld.zy, vWorld.xy, side) / 26.0, n3);
          c = mix(c, mix(vec3(0.034, 0.037, 0.043), vec3(0.135, 0.136, 0.140), r.z * 0.75 + far.z * 0.25), steep);
          slope = mix(slope, r.xy - 0.5, steep);
        }
        c = mix(c, mix(vec3(0.10, 0.095, 0.03), vec3(0.30, 0.32, 0.075), sulphur * (0.4 + 0.6 * grain)), sulphur * 0.85);
        diffuseColor.rgb = c * vColor.b;
        gBent = normalize(gN + vec3(slope.x, 0.0, slope.y) * 1.1);`)
      .replace('#include <color_fragment>', '')
      .replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(gBent, 0.0)).xyz);');
    roughLight(shader);
  };
  return material;
}
