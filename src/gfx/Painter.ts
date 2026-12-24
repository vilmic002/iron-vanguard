import {
  DataTexture, HalfFloatType, InstancedBufferAttribute, InstancedBufferGeometry, LinearFilter, LinearMipmapLinearFilter, Mesh, OrthographicCamera, PlaneGeometry, RepeatWrapping,
  Scene, ShaderChunk, ShaderMaterial, Vector2, Vector3, Vector4, WebGLRenderTarget, type PerspectiveCamera, type Texture, type WebGLRenderer,
} from 'three';
import { createRandom } from '../sim/vec';

/**
 * Paints the finished picture anew with separate strokes of a brush. Every stroke is a small sheet that looks up its colour
 * in the picture, lies along the edges it finds there and ends where the colour changes. Broad strokes go first and fine ones
 * only to places where the broad ones have lost something, as a painter would work.
 *
 * Strokes over the world are fixed to directions in the world and not to the screen. So they stay where they are when
 * the pilot turns, and do not cling to the glass. Those of the cabin are fixed to the screen, like the cabin itself.
 */

/** Lines of the canvas at full resolution. The picture under it may be coarser, the strokes may not. */
const CANVAS = 900;
/** The view for which the strokes are measured, as half of its height at one metre */
const VIEW = Math.tan((54 * Math.PI) / 360);

interface Layer {
  /** Length, width and distance of the strokes in heights of the picture */
  size: readonly [number, number];
  gap: number;
  /** Paint only what differs from the picture as seen by a brush so much broader; 0 paints everything */
  finer: number;
  opacity: number;
  cabin?: boolean;
  /** Only so far around the middle of the view, in heights of the picture: where the eye rests, a painter works in detail */
  focus?: number;
}
const LAYERS: readonly Layer[] = [
  { size: [0.2, 0.05], gap: 0.04, finer: 0, opacity: 0.96 },
  { size: [0.1, 0.024], gap: 0.022, finer: 0, opacity: 0.94 },
  { size: [0.042, 0.0105], gap: 0.0115, finer: 3, opacity: 0.95 },
  { size: [0.02, 0.0052], gap: 0.0062, finer: 3, opacity: 0.95, focus: 0.36 },
  { size: [0.11, 0.026], gap: 0.024, finer: 0, opacity: 0.96, cabin: true },
  { size: [0.05, 0.011], gap: 0.0125, finer: 3, opacity: 0.95, cabin: true },
];

const QUAD = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

/** The picture as seen by the painter: light and colour as on the screen, mixed on one palette. Alpha marks the cabin. */
const SKETCH = /* glsl */ `
uniform sampler2D picture; varying vec2 vUv;
${ShaderChunk.tonemapping_pars_fragment}
void main() {
  vec4 p = texture2D(picture, vUv);
  vec3 c = pow(ACESFilmicToneMapping(p.rgb), vec3(1.0 / 2.2));
  float l = dot(c, vec3(0.3, 0.55, 0.15));
  // Warm light, cool shade, and colours a little stronger than in the air
  c = mix(vec3(l), c, 1.3);
  c += mix(vec3(-0.016, -0.002, 0.024), vec3(0.03, 0.012, -0.03), smoothstep(0.2, 0.75, l));
  c = mix(vec3(0.09, 0.075, 0.085), vec3(0.97, 0.94, 0.87), clamp(c, 0.0, 1.0));
  gl_FragColor = vec4(c, clamp(p.a, 0.0, 1.0));
}`;

/** Which way the edges run: products of the slopes, which may be averaged, unlike angles */
const EDGES = /* glsl */ `
uniform sampler2D sketch; uniform vec2 pixel; varying vec2 vUv;
float tone(float x, float y) { return dot(textureLod(sketch, vUv + vec2(x, y) * pixel, 1.0).rgb, vec3(0.35, 0.45, 0.2)); }
void main() {
  float a = tone(-1.0, -1.0), b = tone(1.0, -1.0), c = tone(-1.0, 1.0), d = tone(1.0, 1.0);
  float x = b + d - a - c + 2.0 * (tone(1.0, 0.0) - tone(-1.0, 0.0));
  float y = c + d - a - b + 2.0 * (tone(0.0, 1.0) - tone(0.0, -1.0));
  gl_FragColor = vec4(x * x, y * y, x * y, 1.0);
}`;

const STROKE = /* glsl */ `
uniform sampler2D sketch, edges;
uniform vec3 right, up, back;
/** Half of the view at one metre; lines of the sketch; yaw and pitch of the view */
uniform vec2 view, look; uniform float lines;
/** Length, width, gap, and how much broader the brush was that came before */
uniform vec4 brush;
attribute vec2 cell;
varying vec2 vUv; varying vec3 vColor; varying vec3 vStroke; varying vec2 vLight;

vec4 hash(vec2 p) {
  vec4 q = fract(vec4(p.xyxy) * vec4(0.1031, 0.1030, 0.0973, 0.1099));
  q += dot(q, q.wzxy + 33.33);
  return fract((q.xxyz + q.yzzw) * q.zywx);
}
vec3 paint(vec2 at, float lod) { return textureLod(sketch, at, lod).rgb; }

void main() {
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  float aspect = view.x / view.y;
  vec2 at; vec4 r; vec3 dir = vec3(0.0); float wide = 1.0;
  #ifdef CABIN
    r = hash(cell + 57.0);
    at = (cell + r.xy) * brush.z / vec2(aspect, 1.0) + 0.5;
  #else
    // Rows of equal height around the sky, each with a whole number of places. Three by three they belong to one turn of painting.
    float gap = brush.z * 2.0 * ${VIEW.toFixed(5)} * exp2(floor(log2(view.y / ${VIEW.toFixed(5)}) + 0.5));
    float row = floor(look.y / gap / 3.0) * 3.0 + cell.y;
    float pitch = (row + 0.5) * gap;
    if (abs(pitch) > 1.5) return;
    float places = max(3.0, floor(6.2831853 * cos(pitch) / gap / 3.0) * 3.0);
    float place = floor(look.x / 6.2831853 * places / 3.0) * 3.0 + cell.x;
    r = hash(vec2(mod(place, places), row + 700.0));
    pitch += (r.y - 0.5) * gap;
    float yaw = (place + r.x) / places * 6.2831853;
    dir = vec3(-sin(yaw) * cos(pitch), sin(pitch), -cos(yaw) * cos(pitch));
    float ahead = -dot(dir, back);
    if (ahead < 0.2) return;
    at = vec2(dot(dir, right), dot(dir, up)) / ahead / view * 0.5 + 0.5;
    // Towards the edges of the view the same angle covers more of the screen.
    wide = pow(ahead, -1.4);
  #endif
  if (any(greaterThan(abs(at - 0.5), vec2(0.5) + brush.x * 0.5))) return;
  vec2 seen = clamp(at, 0.002, 0.998);
  float cabin = textureLod(sketch, seen, 0.0).a;
  #ifdef CABIN
    if (cabin < 0.5) return;
  #else
    if (cabin > 0.6) return;
  #endif
  vec4 s = hash(r.zw * 917.0 + r.xy * 311.0);

  float lod = max(0.0, log2(brush.y * lines * (brush.w > 0.0 ? 0.32 : 0.55)));
  vec3 color = paint(seen, lod);
  float size = 1.0;
  if (brush.w > 0.0) {
    // Fine brushes also follow what is only just visible in the haze.
    float faint = brush.y < 0.006 ? 0.4 : 1.0;
    size = smoothstep(0.012 * faint, 0.045 * faint, distance(paint(seen, max(0.0, lod - 0.6)), paint(seen, lod + 0.6 + log2(brush.w))));
    if (size < 0.05) return;
    size = 0.55 + 0.45 * size;
  }

  // Along the edge if there is one, otherwise the way the hand happens to go
  vec3 j = textureLod(edges, seen, max(0.0, lod - 0.4)).rgb;
  vec2 along = -vec2(j.x - j.y, 2.0 * j.z);
  float force = length(along);
  float sure = force / (j.x + j.y + 1e-5) * smoothstep(0.0004, 0.006, force);
  #ifdef CABIN
    float hand = 0.5 + 0.5 * sin(at.x * 5.0 + at.y * 3.0);
  #else
    // Sweeping arcs over the sky, flat strokes on the ground
    float sky = smoothstep(-0.01, 0.05, dir.y);
    float wave = sin(dir.x * 3.1 + dir.y * 5.0) + sin(dir.z * 4.3 - dir.y * 3.0 + 1.7);
    float hand = mix(0.10 * wave, 0.32 + 0.42 * wave, sky);
  #endif
  vec2 way = mix(vec2(cos(2.0 * hand), sin(2.0 * hand)), along / max(force, 1e-6), clamp(sure * 1.3, 0.0, 1.0));
  float angle = 0.5 * atan(way.y, way.x + 1e-6) + (s.x - 0.5) * mix(0.75, 0.16, clamp(sure * 1.3, 0.0, 1.0));
  vec2 d = vec2(cos(angle), sin(angle));
  if (s.y < 0.5) d = -d;

  vec2 reach = brush.xy * size * wide * (0.72 + 0.56 * s.z);
  #ifndef CABIN
    // Broad and calm over the open sky
    float open = sky * (1.0 - clamp(sure * 1.3, 0.0, 1.0));
    if (brush.w == 0.0) reach *= 1.0 + vec2(0.35, 0.9) * open;
  #endif
  // The brush is lifted where the colour changes.
  vec2 turned = d / vec2(aspect, 1.0) * reach.x;
  #define LIFT(k) smoothstep(0.05, 0.15, distance(paint(clamp(at + turned * k, 0.0, 1.0), max(0.0, lod - 0.5)), color))
  vec2 far = 1.0 - vec2(LIFT(-0.5), LIFT(0.5)) * 0.45;
  far -= vec2(LIFT(-0.25), LIFT(0.25)) * 0.35;
  float end = position.x < 0.0 ? -far.x : far.y;
  vec2 p = d * end * 0.5 * reach.x + vec2(-d.y, d.x) * position.y * reach.y;
  vec2 to = at + p / vec2(aspect, 1.0);
  gl_Position = vec4(to * 2.0 - 1.0, 0.0, 1.0);

  // No two loads of the brush have the same colour.
  color *= 1.0 + (s.w - 0.5) * 0.13;
  color += vec3(1.0, 0.1, -1.0) * (r.z - 0.5) * 0.05;
  #ifndef CABIN
    // Clouds that only the painter has seen: cool and warm patches in the bright air
    float bright = smoothstep(0.4, 0.62, dot(color, vec3(0.33))) * sky;
    float patchy = sin(dir.x * 5.0 + 2.0 * sin(dir.y * 9.0 + dir.z * 2.0)) * sin(dir.z * 4.0 + dir.y * 13.0 + 1.0);
    color += bright * (patchy * vec3(0.075, 0.05, 0.0) + (r.w - 0.5) * vec3(0.05, 0.045, 0.07));
  #endif
  vColor = color;
  vUv = vec2(0.5 + end * 0.5, position.y + 0.5);
  // Which of the four strokes, how far it bends, and how thick the paint is
  vStroke = vec3(floor(r.w * 4.0), (s.z - 0.5) * 0.55 * (1.0 - sure), 0.7 + 0.6 * s.x);
  #ifndef CABIN
    vStroke.z *= 1.0 - 0.62 * open;
  #endif
  // Light from above on the left, as the stroke sees it
  vec2 lamp = normalize(vec2(-0.6, 0.8));
  vLight = vec2(dot(lamp, d), dot(lamp, vec2(-d.y, d.x)));
}`;

const PAINT = /* glsl */ `
uniform sampler2D bristles; uniform float opacity;
varying vec2 vUv; varying vec3 vColor; varying vec3 vStroke; varying vec2 vLight;
vec2 trace(vec2 p) { return texture2D(bristles, vec2(p.x, (clamp(p.y, 0.01, 0.99) + vStroke.x) * 0.25)).rg; }
void main() {
  float u = vUv.x - 0.5;
  vec2 p = vec2(vUv.x, vUv.y + vStroke.y * (u * u - 0.08));
  vec2 t = trace(p);
  float a = smoothstep(0.25, 0.6, t.x) * opacity;
  if (a < 0.02 || p.y < 0.0 || p.y > 1.0) discard;
  vec2 l = vLight * vec2(0.012, 0.05);
  float slope = trace(p - l).y - trace(p + l).y;
  vec3 c = vColor * (1.0 + (t.y - 0.5) * 0.16);
  c += c * slope * 0.55 * vStroke.z;
  gl_FragColor = vec4(c, a);
}`;

/** Thin first paint on a warm ground: what shows between the strokes */
const GROUND = /* glsl */ `
uniform sampler2D sketch; varying vec2 vUv;
void main() { gl_FragColor = vec4(mix(textureLod(sketch, vUv, 3.0).rgb, vec3(0.42, 0.29, 0.19), 0.28), 1.0); }`;

/** The canvas on the easel: weave under the paint, and in the zoom window a clearer look at the subject */
const EASEL = /* glsl */ `
uniform sampler2D canvas, sketch; uniform vec4 lens; uniform vec2 pixel; varying vec2 vUv;
void main() {
  vec3 c = texture2D(canvas, vUv).rgb;
  vec2 in2 = step(lens.xy, vUv) * step(vUv, lens.zw);
  c = mix(c, texture2D(sketch, vUv).rgb, in2.x * in2.y * 0.6);
  // Threads of uneven thickness, crossing: never plain rows, those would look like a monitor
  vec2 thread = vUv / pixel * 0.9;
  thread += 0.8 * sin(thread.yx * 0.071) + 0.5 * sin(thread.yx * 0.23 + 1.0);
  c *= 1.0 + sin(thread.x) * sin(thread.y) * 0.014;
  vec2 d = vUv - 0.5;
  gl_FragColor = vec4(c * (1.0 - dot(d, d) * 0.28), 1.0);
}`;

/** Four strokes one above the other. Red is where paint sticks, green how high it stands. */
function bristles(): DataTexture {
  const [w, h] = [256, 64];
  const random = createRandom(77);
  const data = new Uint8Array(w * h * 4 * 4);
  const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  for (let k = 0; k < 4; k++) {
    // Each hair begins and ends elsewhere, and carries its own amount of paint.
    const line = (step: number) => {
      const v = Array.from({ length: Math.ceil(h / step) + 2 }, () => random());
      return (y: number) => { const [i, f] = [Math.floor(y / step), (y / step) % 1]; return v[i]! + (v[i + 1]! - v[i]!) * f; };
    };
    const [first, last, load, fine, tuft] = [line(5), line(3), line(4), line(1.6), line(11)];
    const [bend, wave] = [random() * 6, random() * 6];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const [u, v] = [x / (w - 1), y / (h - 1)];
      const edge = 0.07 + 0.035 * Math.sin(u * 7 + bend) + 0.02 * Math.sin(u * 17 + wave);
      const side = smooth(edge, edge + 0.07, v) * smooth(edge, edge + 0.07, 1 - v);
      const start = smooth(0.03 + first(y) * 0.07, 0.07 + first(y) * 0.07, u);
      const stop = 1 - smooth(0.93 - (last(y) * 0.6 + tuft(y) * 0.4) * 0.34, 0.98 - (last(y) * 0.6 + tuft(y) * 0.4) * 0.3, u);
      const hair = load(y) * 0.6 + fine(y) * 0.4;
      // Paint is pushed aside to a ridge, piles up at the start, and gives out towards the end.
      const ridge = Math.exp(-(((Math.min(v, 1 - v) - edge - 0.08) / 0.05) ** 2)) * 0.32 + Math.exp(-(((u - 0.1) / 0.05) ** 2)) * 0.25;
      const i = ((k * h + y) * w + x) * 4;
      data[i] = 255 * side * start * stop;
      data[i + 1] = 255 * Math.min(1, side * start * stop * (0.22 + hair * 0.55 * (1 - u * 0.25) + ridge));
      data[i + 3] = 255;
    }
  }
  const t = new DataTexture(data, w, h * 4);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.magFilter = LinearFilter;
  t.minFilter = LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

/** Places of the strokes around the middle of the view. Neighbours are painted in different turns, or they would lie like scales. */
function cells(nx: number, ny: number): InstancedBufferGeometry {
  const list: number[] = [];
  for (const turn of [4, 0, 8, 2, 6, 1, 5, 7, 3]) for (let y = -ny; y < ny; y++) for (let x = -nx; x < nx; x++) {
    if (((x % 3) + 3) % 3 === turn % 3 && ((y % 3) + 3) % 3 === Math.floor(turn / 3)) list.push(x, y);
  }
  const plane = new PlaneGeometry(1, 1);
  const g = new InstancedBufferGeometry();
  g.setIndex(plane.index);
  g.setAttribute('position', plane.getAttribute('position'));
  g.setAttribute('cell', new InstancedBufferAttribute(new Float32Array(list), 2));
  g.instanceCount = list.length / 2;
  return g;
}

export class Painter {
  private readonly sketch = new WebGLRenderTarget(16, 16, { minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter, generateMipmaps: true, depthBuffer: false });
  private readonly edges = new WebGLRenderTarget(16, 16, { type: HalfFloatType, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter, generateMipmaps: true, depthBuffer: false });
  private readonly canvas = new WebGLRenderTarget(16, 16, { minFilter: LinearFilter, magFilter: LinearFilter, depthBuffer: false });
  private readonly flat = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly shared = {
    picture: { value: null as Texture | null }, sketch: { value: this.sketch.texture }, edges: { value: this.edges.texture }, canvas: { value: this.canvas.texture }, bristles: { value: bristles() },
    toneMappingExposure: { value: 1 }, right: { value: new Vector3() }, up: { value: new Vector3() }, back: { value: new Vector3() }, view: { value: new Vector2() }, look: { value: new Vector2() }, lines: { value: 1 }, lens: { value: new Vector4() },
  };
  private readonly half = { value: new Vector2() };
  private readonly dot = { value: new Vector2() };
  private readonly first = this.sheet(SKETCH);
  private readonly second = this.sheet(EDGES, this.half);
  private readonly easel = this.sheet(EASEL, this.dot);
  private readonly work = this.sheet(GROUND);
  private readonly cabin: Mesh[] = [];
  private aspect = 0;

  private sheet(fragmentShader: string, pixel?: { value: Vector2 }): Scene {
    const quad = new Mesh(new PlaneGeometry(2, 2), new ShaderMaterial({ depthTest: false, depthWrite: false, toneMapped: false, uniforms: { ...this.shared, ...(pixel && { pixel }) }, vertexShader: QUAD, fragmentShader }));
    quad.frustumCulled = false;
    const scene = new Scene();
    scene.add(quad);
    return scene;
  }

  /** As many strokes as the shape of the screen needs */
  private lay(aspect: number): void {
    this.aspect = aspect;
    for (const o of [...this.work.children].slice(1) as Mesh<InstancedBufferGeometry, ShaderMaterial>[]) {
      o.geometry.dispose();
      o.material.dispose();
      this.work.remove(o);
    }
    this.cabin.length = 0;
    const [tall, wide] = [Math.atan(VIEW), Math.atan(VIEW * aspect)];
    for (const [i, l] of LAYERS.entries()) {
      const near = Math.ceil((l.focus ?? 0) / l.gap);
      const g = near ? cells(near, near) : l.cabin ? cells(Math.ceil((aspect * 0.5) / l.gap) + 3, Math.ceil(0.5 / l.gap) + 3) : cells(Math.ceil((wide * 1.22) / (l.gap * 2 * VIEW)) + 3, Math.ceil((tall * 1.22) / (l.gap * 2 * VIEW)) + 3);
      const mesh = new Mesh(g, new ShaderMaterial({
        depthTest: false, depthWrite: false, toneMapped: false, transparent: true, vertexShader: STROKE, fragmentShader: PAINT, ...(l.cabin && { defines: { CABIN: '' } }),
        uniforms: { ...this.shared, brush: { value: new Vector4(...l.size, l.gap, l.finer) }, opacity: { value: l.opacity } },
      }));
      mesh.frustumCulled = false;
      mesh.renderOrder = i + 1;
      if (l.cabin) this.cabin.push(mesh);
      this.work.add(mesh);
    }
  }

  /** `cabin`: the picture shows a cabin, marked in its alpha. `lens` is the zoom window as left, bottom, right, top. */
  paint(renderer: WebGLRenderer, picture: WebGLRenderTarget, camera: PerspectiveCamera, exposure: number, cabin: boolean, lens: readonly [number, number, number, number] | null, share: number): void {
    const { width: w, height: h } = picture;
    const { shared } = this;
    const lines = Math.min(CANVAS, Math.round(renderer.domElement.height * (0.5 + share * 0.5)));
    const fit = (t: WebGLRenderTarget, x: number, y: number) => { if (t.width !== x || t.height !== y) t.setSize(x, y); };
    fit(this.sketch, w, h);
    fit(this.edges, w >> 1, h >> 1);
    fit(this.canvas, Math.round((lines * w) / h), lines);
    if (Math.abs(this.aspect - w / h) > 0.01) this.lay(w / h);
    for (const m of this.cabin) m.visible = cabin;
    shared.picture.value = picture.texture;
    shared.toneMappingExposure.value = exposure;
    camera.matrixWorld.extractBasis(shared.right.value, shared.up.value, shared.back.value);
    const { back } = shared;
    shared.look.value.set(Math.atan2(back.value.x, back.value.z), Math.asin(Math.max(-1, Math.min(1, -back.value.y))));
    const tan = Math.tan((camera.fov * Math.PI) / 360);
    shared.view.value.set(tan * camera.aspect, tan);
    shared.lines.value = h;
    shared.lens.value.set(...(lens ?? [2, 2, 2, 2]));
    this.half.value.set(2 / w, 2 / h);
    this.dot.value.set(1 / renderer.domElement.width, 1 / renderer.domElement.height);
    for (const [scene, target] of [[this.first, this.sketch], [this.second, this.edges], [this.work, this.canvas], [this.easel, null]] as const) {
      renderer.setRenderTarget(target);
      renderer.render(scene, this.flat);
    }
  }
}
