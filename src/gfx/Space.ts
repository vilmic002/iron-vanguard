import { BackSide, Color, CubeCamera, LinearFilter, Mesh, Scene, ShaderMaterial, SphereGeometry, Vector3, WebGLCubeRenderTarget, type CubeTexture, type WebGLRenderer } from 'three';
import type { BiomeLook } from './biomes';

/** The sky of a moon, painted once into a cube when the mission starts. So it can hold far more than could be worked out for each picture: it costs one look into a texture. */

const VERTEX = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

/** Brightest value that the cube can hold */
export const RANGE = 4;

/** Noise in space: no seams, no poles, and nothing repeats. */
const NOISE = /* glsl */ `
uint mixed(uvec3 p) {
  p = p * 1664525u + 1013904223u;
  p.x += p.y * p.z; p.y += p.z * p.x; p.z += p.x * p.y;
  p ^= p >> 16u;
  p.x += p.y * p.z;
  return p.x ^ (p.x >> 13u);
}
uvec3 cellOf(vec3 c) { return uvec3(ivec3(c) + 100000); }
float hash(vec3 c) { return float(mixed(cellOf(c)) & 0xffffffu) / 16777215.0; }
vec3 hash3(vec3 c) { uint h = mixed(cellOf(c)); return vec3(uvec3(h, h >> 10u, h >> 20u) & 1023u) / 1023.0; }
float noise(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  return mix(
    mix(mix(hash(i), hash(i + vec3(1, 0, 0)), f.x), mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), f.x), mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
const mat3 TURN = mat3(0.0, 0.8, 0.6, -0.8, 0.36, -0.48, -0.6, -0.48, 0.64);
float fbm(vec3 p, int octaves) {
  float sum = 0.0, w = 0.5, all = 0.0;
  for (int i = 0; i < octaves; i++) { sum += noise(p) * w; all += w; w *= 0.52; p = TURN * p * 2.03; }
  return sum / all;
}
/** Sharp crests: threads of gas, mountain chains */
float ridged(vec3 p, int octaves) {
  float sum = 0.0, w = 0.5, all = 0.0, last = 1.0;
  for (int i = 0; i < octaves; i++) {
    float n = 1.0 - abs(noise(p) * 2.0 - 1.0);
    n *= n;
    sum += n * w * last; all += w; last = clamp(n * 1.6, 0.0, 1.0); w *= 0.55; p = TURN * p * 2.07;
  }
  return sum / all;
}`;

const FRAGMENT = /* glsl */ `
uniform vec3 zenith, horizon, haze, sunColor, sunDir, cloudColor, planetDir, planetDay, nebula;
uniform float planetSize, cities;
varying vec3 vDir;
${NOISE}

/** Bowls with raised rims; returns the height, and the freshness of the youngest one in y */
vec2 craters(vec3 p, float share) {
  vec3 i = floor(p);
  vec2 best = vec2(0.0);
  for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) for (int z = -1; z <= 1; z++) {
    vec3 c = i + vec3(x, y, z);
    vec3 at = hash3(c);
    if (hash(c + 31.0) > share) continue;
    float size = 0.16 + 0.5 * pow(hash(c + 57.0), 3.0);
    float r = length(p - c - at) / size;
    if (r > 2.0) continue;
    float bowl = r < 1.0 ? r * r * 1.15 - 0.95 : 0.2 * exp(-(r - 1.0) * 5.0);
    bowl += size > 0.34 ? 0.3 * exp(-r * r * 26.0) : 0.0;
    best.x += bowl * size;
    best.y = max(best.y, (1.0 - smoothstep(1.0, 2.0, r)) * hash(c + 91.0));
  }
  return best;
}
float crust(vec3 n) {
  return fbm(n * 2.6 + 4.0, 3) * 0.5 + craters(n * 2.7, 0.5).x * 0.3 + craters(n * 6.0 + 5.0, 0.4).x * 0.1;
}

vec3 sphere(vec3 c, vec3 empty, vec3 d, vec3 dir, float size, vec3 tint, vec3 sun, float towns) {
  float off = acos(clamp(dot(d, dir), -1.0, 1.0)) / size;
  if (off > 1.25) return c;
  vec3 east = normalize(cross(vec3(0.0, 1.0, 0.0), dir));
  vec3 north = cross(dir, east);
  vec2 p = vec2(dot(d, east), dot(d, north)) / sin(size);
  vec3 n = vec3(p, sqrt(max(0.0, 1.0 - dot(p, p))));
  float inside = smoothstep(1.005, 0.985, off);
  if (off < 1.0) {
    float e = 0.02;
    float h = crust(n);
    vec3 slope = vec3(crust(normalize(n + vec3(e, 0.0, 0.0))) - h, crust(normalize(n + vec3(0.0, e, 0.0))) - h, 0.0) / e;
    vec3 bent = normalize(n - slope * 0.16);
    float flat_ = dot(n, sun);
    float light = max(0.0, dot(bent, sun)) * smoothstep(-0.06, 0.2, flat_);
    // Dark seas of old lava, pale highlands, and rays of dust around young bowls
    float sea = smoothstep(0.47, 0.56, fbm(n * 1.5 + 17.0, 4));
    float rays = pow(craters(n * 2.7, 0.5).y, 2.0);
    vec3 ground = tint * mix(1.05, 0.5, sea) * (0.75 + 0.5 * fbm(n * 7.0, 3)) * (1.0 + rays * 0.2);
    ground = mix(ground, ground * vec3(1.06, 0.98, 0.82), fbm(n * 3.0 + 40.0, 3));
    vec3 ball = ground * light * 1.35;
    if (towns > 0.0) {
      // Nets of streets in the night, thickest along the shores of the seas
      float shore = smoothstep(0.1, 0.0, abs(fbm(n * 1.5 + 17.0, 4) - 0.5)) * smoothstep(0.42, 0.62, fbm(n * 7.0 + 3.0, 4));
      vec3 q = n * 34.0;
      float lamp = step(0.6, hash(floor(q))) * smoothstep(0.55, 0.0, length(fract(q) - 0.5));
      float alive = step(hash(floor(n * 11.0)), towns);
      ball += vec3(1.0, 0.7, 0.34) * shore * alive * (0.06 + lamp * 0.7) * smoothstep(0.1, -0.1, flat_);
    }
    // A thin shell of air over the lit side
    ball += vec3(0.5, 0.62, 0.46) * pow(1.0 - n.z, 3.5) * smoothstep(-0.15, 0.6, flat_) * 0.5;
    c = mix(c, empty * 0.8 + ball, inside * smoothstep(0.01, 0.2, d.y));
  }
  c += vec3(0.3, 0.38, 0.27) * exp(-max(0.0, off - 1.0) * 22.0) * (1.0 - inside) * 0.5 * smoothstep(-0.2, 0.8, dot(normalize(p), normalize(sun.xy)));
  return c;
}

/** Stars of one size; each stands somewhere in its own cell. */
vec3 stars(vec3 d, float n, float share, float size) {
  vec3 q = d * n, i = floor(q);
  vec3 at = hash3(i) * 0.6 + 0.2;
  float bright = hash(i + 7.0);
  float warm = hash(i + 13.0);
  float r = length(q - i - at) / size;
  return step(1.0 - share, hash(i + 3.0)) * exp(-r * r) * (0.25 + pow(bright, 4.0) * 1.6) * mix(vec3(1.0, 0.72, 0.5), vec3(0.72, 0.86, 1.0), warm);
}

/** Layer of clouds at a height; x is how thick it is, y how much light comes through from the sun */
vec2 layer(vec3 d, float high, float scale, float from, float to) {
  vec2 uv = d.xz / (d.y + high) * scale;
  vec3 p = vec3(uv.x, high * 9.0, uv.y);
  vec3 bend = vec3(fbm(p * 0.8 + 3.0, 4), 0.0, fbm(p * 0.8 + 11.0, 4)) - 0.5;
  p += bend * 1.7;
  float n = fbm(p, 4) * 0.8 + ridged(p * 1.7 + 5.0, 2) * 0.2;
  vec3 aside = vec3(sunDir.x, 0.0, sunDir.z) * 0.28;
  float shade = fbm(p + aside, 4) * 0.8 + ridged((p + aside) * 1.7 + 5.0, 2) * 0.2;
  return vec2(smoothstep(from, to, n), clamp(0.5 + (n - shade) * 3.2, 0.0, 1.0));
}

/** Mountains and towers beyond the end of the map */
float skyline(vec3 d, float n, float seed, float high) {
  vec3 q = normalize(vec3(d.x, 0.0, d.z));
  return (pow(fbm(q * n + seed, 4), 1.6) * 1.5 + ridged(q * n * 2.4 + seed, 2) * 0.25) * high;
}

void main() {
  vec3 d = normalize(vDir);
  float up = max(d.y, 0.0);
  float toSun = max(dot(d, sunDir), 0.0);
  float side = dot(normalize(d.xz + 1e-5), normalize(sunDir.xz)) * 0.5 + 0.5;
  vec3 low = mix(haze, horizon, side * side);
  vec3 c = mix(low, zenith, pow(smoothstep(0.0, 0.72, up), 0.6));
  float open = smoothstep(0.08, 0.5, d.y);
  vec3 empty = c;

  // A river of far stars from one side to the other
  vec3 pole = normalize(vec3(-0.5, 0.35, 0.78));
  float river = exp(-pow(dot(d, pole) * 3.4, 2.0));
  float dust = fbm(d * 5.0 + 20.0, 4);
  c += vec3(0.11, 0.115, 0.085) * river * smoothstep(0.3, 0.75, dust) * open * 0.6;
  float thick = 0.6 + river * 1.6;
  c += (stars(d, 170.0, 0.014 * thick, 0.26) * 0.2 + stars(d, 110.0, 0.004, 0.19) * 0.55) * (0.25 + open) * smoothstep(0.02, 0.22, d.y);

  // Glowing gas: a warped cloud, bright threads in it, and dark dust before it
  vec3 heart = normalize(vec3(-0.02, 0.44, -0.9));
  float near = smoothstep(0.42, 0.96, dot(d, heart) + (fbm(d * 3.0 + 7.0, 4) - 0.5) * 0.5);
  vec3 w = d * 2.7 + vec3(fbm(d * 3.1, 5), fbm(d * 3.1 + 9.0, 5), fbm(d * 3.1 + 18.0, 5)) * 1.5;
  float body = smoothstep(0.38, 0.75, fbm(w, 4));
  float threads = pow(ridged(w * 1.6 + 2.0, 3), 1.6);
  float veil = smoothstep(0.46, 0.68, fbm(w * 1.4 + 31.0, 4));
  vec3 gas = nebula * body * 1.1 + mix(nebula * 2.0, vec3(1.0, 0.5, 0.16), threads) * threads * body * 2.2 + vec3(1.0, 0.72, 0.36) * pow(threads * body, 3.0) * 1.8;
  gas *= 1.0 - veil * 0.75;
  c = c * (1.0 - near * veil * 0.3 * open) + gas * near * open * 0.27;
  // A cold one on the other side
  float cold = smoothstep(0.5, 0.95, dot(d, normalize(vec3(0.5, 0.5, 0.7))) + (dust - 0.5) * 0.5);
  c += vec3(0.018, 0.034, 0.024) * cold * (body * 0.7 + threads * 1.2) * open;

  // Two streams of broken rock on their way around the planet
  vec3 axis = normalize(vec3(0.62, -0.28, 0.42));
  vec3 bu = normalize(cross(axis, vec3(0.0, 1.0, 0.0)));
  vec3 bv = cross(axis, bu);
  float along = atan(dot(d, bv), dot(d, bu));
  for (int k = 0; k < 2; k++) {
    float lane = dot(d, axis) - (k == 0 ? 0.03 : 0.12);
    float wide = k == 0 ? 0.03 : 0.018;
    float dense = exp(-lane * lane / (wide * wide)) * smoothstep(0.25, 0.7, fbm(vec3(along * 5.0, lane * 30.0, float(k) * 7.0), 5));
    c += vec3(0.17, 0.145, 0.08) * dense * open * 0.7;
    for (int s = 0; s < 2; s++) {
      float n = s == 0 ? 130.0 : 62.0;
      vec3 q = vec3(along * n, lane * n * 1.25, float(k * 3 + s) + 0.5), i = floor(q);
      vec3 at = hash3(i) * 0.5 + 0.25;
      vec2 o = (q - i - at).xy;
      float size = 0.1 + 0.26 * hash(i + 5.0);
      float a = atan(o.y, o.x);
      float r = length(o) / (size * (0.75 + 0.35 * noise(vec3(a * 1.6, i.xy))));
      float on = step(1.0 - dense * (s == 1 ? 0.16 : 0.4), hash(i + 21.0)) * smoothstep(1.2, 0.5, r);
      c = mix(c, vec3(0.62, 0.53, 0.3) * (0.18 + 0.95 * smoothstep(-0.8, 0.9, dot(o / size, vec2(-0.5, 0.75)))) * (0.4 + hash(i + 9.0) * 0.7), on * open);
    }
  }

  c = sphere(c, empty, d, planetDir, planetSize, planetDay, normalize(vec3(0.8, -0.5, 0.1)), cities);
  c = sphere(c, empty, d, normalize(vec3(-0.52, 0.5, 0.5)), 0.05, planetDay * vec3(1.0, 0.78, 0.6), normalize(vec3(-0.7, 0.1, 0.45)), 0.0);

  // High thin streaks, then torn banks with bright edges; they lie thickest above the horizon.
  if (d.y > 0.004) {
    vec2 thin = layer(d, 0.34, 0.9, 0.5, 0.8);
    c = mix(c, cloudColor * (0.9 + thin.y * 0.8), thin.x * 0.3 * smoothstep(0.02, 0.25, d.y) * (1.0 - smoothstep(0.35, 0.9, d.y) * 0.6));
    vec2 bank = layer(d, 0.13, 0.42, 0.44, 0.66);
    float lies = bank.x * smoothstep(0.004, 0.09, d.y) * (1.0 - smoothstep(0.16, 0.62, d.y));
    vec3 lit = mix(cloudColor * 0.42, mix(low, sunColor * 0.75, 0.28 + 0.5 * pow(toSun, 3.0)), pow(bank.y, 1.7) * 0.85);
    c = mix(c, lit, lies * 0.86);
  }

  // Far land, each chain paler than the one before it
  vec3 air = mix(low * 1.02, sunColor, pow(toSun, 9.0) * 0.12);
  float far = skyline(d, 3.1, 5.0, 0.085);
  vec3 q = normalize(vec3(d.x, 0.0, d.z));
  // A few towers stand there, thin as needles.
  float a = atan(q.x, q.z) * 26.0, id = floor(a);
  float own = hash(vec3(id, 4.0, 1.0));
  float tower = step(0.9, own) * (0.03 + 0.045 * hash(vec3(id, 9.0, 1.0)));
  float half_ = abs(fract(a) - 0.5);
  float body2 = step(half_, 0.06 + 0.05 * step(tower * 0.8, d.y) * step(d.y, tower * 0.88)) * step(d.y, far * 0.6 + tower);
  c = mix(c, air * 0.8, max(smoothstep(far + 0.002, far - 0.002, d.y), body2) * 0.85);
  c += vec3(1.0, 0.16, 0.06) * step(0.9, own) * exp(-pow(half_ / 0.06, 2.0) - pow((d.y - far * 0.6 - tower) / 0.003, 2.0)) * 1.2;
  float close = skyline(d, 4.7, 23.0, 0.055);
  c = mix(c, air * 0.62, smoothstep(close + 0.002, close - 0.002, d.y) * 0.9);

  c += sunColor * (pow(toSun, 7.0) * 0.14 + pow(toSun, 60.0) * 0.22);
  // Roots keep the steps between dark tones small, and a little noise hides those that are left.
  gl_FragColor = vec4(sqrt(clamp(c / ${RANGE.toFixed(1)}, 0.0, 1.0)) + (hash(floor(vDir * 9000.0)) - 0.5) / 255.0, 1.0);
}`;

/** Few enough pixels that the sky stays as soft as in old games */
const SIDE = 512;

export class Space {
  private readonly target = new WebGLCubeRenderTarget(SIDE, { minFilter: LinearFilter, magFilter: LinearFilter, generateMipmaps: false, depthBuffer: false });
  private readonly material: ShaderMaterial;
  private stale = true;

  constructor(look: BiomeLook) {
    const s = look.space!;
    const u = (v: unknown) => ({ value: v });
    const c = (v: number) => u(new Color(v));
    this.material = new ShaderMaterial({
      vertexShader: VERTEX, fragmentShader: FRAGMENT, side: BackSide, depthTest: false, depthWrite: false, toneMapped: false,
      uniforms: {
        zenith: c(look.zenith), horizon: c(look.horizon), haze: c(look.haze), sunColor: c(look.sun), cloudColor: c(look.cloudColor), sunDir: u(look.sunDir.clone().normalize()),
        planetDir: u(new Vector3().copy(s.planet).normalize()), planetSize: u(s.size), planetDay: c(s.day), nebula: c(s.nebula), cities: u(1),
      },
    });
  }

  get texture(): CubeTexture {
    return this.target.texture;
  }

  /** Share of the cities on the planet that still have light */
  set cities(share: number) {
    if (this.material.uniforms.cities!.value === share) return;
    this.material.uniforms.cities!.value = share;
    this.stale = true;
  }

  /** Paint it, if something has changed since the last time. */
  paint(renderer: WebGLRenderer): void {
    if (!this.stale) return;
    this.stale = false;
    const scene = new Scene();
    const ball = new Mesh(new SphereGeometry(10, 32, 16), this.material);
    scene.add(ball);
    new CubeCamera(0.1, 100, this.target).update(renderer, scene);
    ball.geometry.dispose();
  }

  dispose(): void {
    this.target.dispose();
    this.material.dispose();
  }
}
