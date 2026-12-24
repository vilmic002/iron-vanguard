import { BackSide, Color, Mesh, Scene, ShaderMaterial, SphereGeometry, Vector3, type PMREMGenerator, type Texture, type WebGLRenderer, WebGLRenderTarget } from 'three';
import type { BiomeLook } from './biomes';
import { RANGE, Space } from './Space';

const VERTEX = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  vec4 p = projectionMatrix * mat4(mat3(modelViewMatrix)) * vec4(position, 1.0);
  gl_Position = p.xyww;
}`;

const FRAGMENT = /* glsl */ `
uniform vec3 zenith, horizon, haze, sunColor, sunDir, cloudColor;
uniform float clouds, stars, night, time;
uniform sampler2D noiseMap;
varying vec3 vDir;

float hash(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }

void main() {
  vec3 d = normalize(vDir);
  float up = max(d.y, 0.0);
  float toSun = max(dot(d, sunDir), 0.0);
  float side = dot(normalize(d.xz + 1e-5), normalize(sunDir.xz)) * 0.5 + 0.5;
  vec3 low = mix(haze, horizon, side);
  vec3 c = mix(low, zenith, pow(smoothstep(0.0, 0.75, up), 0.55));

  if (stars > 0.0) {
    vec3 cell = floor(d * 190.0);
    float h = hash(cell);
    float dist = length(fract(d * 190.0) - 0.5);
    c += stars * step(0.9965, h) * smoothstep(0.42, 0.0, dist) * (0.4 + fract(h * 911.0)) * smoothstep(0.0, 0.25, up + (1.0 - night));
  }

  if (clouds > 0.0 && d.y > 0.01) {
    vec2 uv = d.xz / (d.y + 0.12);
    float n = texture2D(noiseMap, uv * 0.09 + time * 0.0012).r * 0.65 + texture2D(noiseMap, uv * 0.27 - time * 0.002).r * 0.35;
    float cover = smoothstep(0.62 - clouds * 0.2, 0.86 - clouds * 0.12, n);
    float lit = 0.72 + 0.5 * pow(toSun, 3.0) - smoothstep(0.6, 0.95, n) * 0.28;
    c = mix(c, cloudColor * lit, cover * smoothstep(0.01, 0.2, d.y) * 0.85);
  }

  float disc = night > 0.5 ? 0.99955 : 0.9994;
  c += sunColor * (pow(toSun, 7.0) * 0.16 * (1.0 - night * 0.6) + pow(toSun, 90.0) * 0.3 * (1.0 - night * 0.7));
  c += sunColor * smoothstep(disc - 0.0004, disc, toSun) * (night > 0.5 ? 1.0 : 4.0);
  gl_FragColor = vec4(c, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/** Where the sky has been painted beforehand, only what moves and what is too bright for the painting is added. */
const PAINTED = /* glsl */ `
uniform samplerCube painting;
uniform vec3 sunColor, sunDir, cloudColor;
uniform float time, ring;
uniform sampler2D noiseMap;
varying vec3 vDir;
void main() {
  vec3 d = normalize(vDir);
  vec3 c = textureCube(painting, d).rgb;
  c *= c * ${RANGE.toFixed(1)};
  float toSun = max(dot(d, sunDir), 0.0);
  if (d.y > 0.01) {
    // Shreds of vapour drift below the clouds.
    vec2 uv = d.xz / (d.y + 0.16);
    float n = texture2D(noiseMap, uv * 0.11 + time * 0.0022).r * 0.6 + texture2D(noiseMap, uv * 0.31 + vec2(time * 0.0031, 0.4)).r * 0.4;
    c = mix(c, cloudColor * (0.55 + 0.9 * pow(toSun, 3.0)), smoothstep(0.54, 0.8, n) * smoothstep(0.02, 0.14, d.y) * (1.0 - smoothstep(0.2, 0.6, d.y)) * 0.45);
  }
  float away = acos(clamp(dot(d, sunDir), -1.0, 1.0));
  float above = smoothstep(-0.01, 0.05, d.y);
  c += sunColor * above * (smoothstep(0.034, 0.031, away) * 5.0 + exp(-away * 26.0) * 0.55);
  // Ice in the air bends the light into a ring.
  float bow = (away - ring) / 0.012;
  c += mix(vec3(1.0, 0.62, 0.36), vec3(0.8, 0.95, 0.8), smoothstep(-1.0, 1.4, bow)) * exp(-bow * bow) * 0.2 * above + sunColor * exp(-pow((away - ring * 0.52) / 0.02, 2.0)) * 0.05 * above;
  gl_FragColor = vec4(c, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export class Sky {
  private readonly space: Space | null;
  readonly mesh: Mesh<SphereGeometry, ShaderMaterial>;

  constructor(look: BiomeLook, noise: Texture, private readonly renderer: WebGLRenderer) {
    this.space = look.space ? new Space(look) : null;
    this.space?.paint(renderer);
    const u = (v: unknown) => ({ value: v });
    this.mesh = new Mesh(new SphereGeometry(500, 40, 24), new ShaderMaterial({
      vertexShader: VERTEX, fragmentShader: this.space ? PAINTED : FRAGMENT, side: BackSide, depthWrite: false,
      uniforms: {
        ...(this.space && { painting: u(this.space.texture), ring: u(look.space!.ring) }),
        zenith: u(new Color(look.zenith)), horizon: u(new Color(look.horizon)), haze: u(new Color(look.haze)),
        sunColor: u(new Color(look.sun)), sunDir: u(new Vector3().copy(look.sunDir).normalize()), cloudColor: u(new Color(look.cloudColor)),
        clouds: u(look.clouds), stars: u(look.stars), night: u(look.night ? 1 : 0), time: u(0), noiseMap: u(noise),
      },
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -10;
  }

  set time(t: number) {
    this.mesh.material.uniforms.time!.value = t;
  }

  /** Share of the cities on the planet that still have light */
  set cities(share: number) {
    if (!this.space) return;
    this.space.cities = share;
    this.space.paint(this.renderer);
  }

  /** Reflections and ambient light that match the sky. */
  environment(generator: PMREMGenerator): WebGLRenderTarget {
    const scene = new Scene();
    const copy = this.mesh.clone();
    copy.material = this.mesh.material.clone();
    copy.material.toneMapped = false;
    Object.assign(copy.material.uniforms, { noiseMap: this.mesh.material.uniforms.noiseMap!, ...(this.space && { painting: this.mesh.material.uniforms.painting! }) });
    scene.add(copy);
    const target = generator.fromScene(scene, 0.03, 1, 1000);
    copy.material.dispose();
    return target;
  }

  dispose(): void {
    this.space?.dispose();
  }
}
