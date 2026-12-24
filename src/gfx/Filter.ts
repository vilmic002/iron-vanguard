import { HalfFloatType, LinearFilter, Mesh, OrthographicCamera, PlaneGeometry, Scene, ShaderMaterial, Vector2, WebGLRenderTarget, type WebGLRenderer } from 'three';

/** Picture height of the emulated monitor; the lower resolution also saves work. */
const LINES = 600;
/** Picture height of a painting. The brush is measured in its pixels, so fewer lines mean a broader brush and less work. */
const CANVAS = 540;

/** 0 normal, 1 night vision, 2 thermal */
export type Vision = 0 | 1 | 2;

/**
 * Turns the picture into patches of paint: around each point four overlapping squares are compared, and the calmest of them
 * gives the colour. Edges stay, everything small melts into its surroundings.
 */
const BRUSH = /* glsl */ `
uniform sampler2D picture; uniform vec2 pixel; varying vec2 vUv;
void main() {
  // The brush is held at another angle in every part of the picture.
  float a = sin(vUv.x * 9.0 + 1.3 * sin(vUv.y * 7.0)) * 0.6 + 0.5;
  mat2 turn = mat2(cos(a), sin(a), -sin(a), cos(a));
  vec3 best = vec3(0.0);
  float calm = 1e9;
  for (int q = 0; q < 4; q++) {
    vec2 way = vec2(q == 0 || q == 3 ? 1.0 : -1.0, q < 2 ? 1.0 : -1.0);
    vec3 sum = vec3(0.0), squares = vec3(0.0);
    for (int j = 0; j < 4; j++) for (int i = 0; i < 4; i++) {
      // Longer than it is wide
      vec3 c = texture2D(picture, vUv + turn * (vec2(float(i) * 1.45, float(j) * 0.95) * way) * pixel).rgb;
      // Bright light would drown every other difference.
      c = c / (1.0 + c);
      sum += c;
      squares += c * c;
    }
    sum /= 16.0;
    vec3 spread = abs(squares / 16.0 - sum * sum);
    float restless = spread.r + spread.g + spread.b;
    if (restless < calm) { calm = restless; best = sum; }
  }
  gl_FragColor = vec4(best / max(vec3(0.02), 1.0 - best), 1.0);
}`;

/** What happens to the finished picture: old monitor, night vision, thermal view or a painting. */
export class Filter {
  /** Old monitor: fewer lines, scanlines, a phosphor mask and colour fringes */
  crt = false;
  vision: Vision = 0;
  /** Laid on with a brush, as long as neither the old monitor nor another kind of view is on */
  painted = false;
  private brush: { target: WebGLRenderTarget; material: ShaderMaterial; scene: Scene } | null = null;
  private readonly target = new WebGLRenderTarget(16, 16, { samples: 4, type: HalfFloatType, minFilter: LinearFilter, magFilter: LinearFilter });
  private readonly scene = new Scene();
  private readonly camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly material = new ShaderMaterial({
    depthTest: false, depthWrite: false,
    uniforms: { picture: { value: this.target.texture }, lines: { value: LINES }, time: { value: 0 }, dots: { value: 1 }, crt: { value: 0 }, vision: { value: 0 }, painted: { value: 0 }, pixel: { value: new Vector2() } },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: /* glsl */ `
      uniform sampler2D picture; uniform float lines, time, dots, crt, vision, painted; uniform vec2 pixel; varying vec2 vUv;
      void main() {
        vec2 d = vUv - 0.5;
        vec2 shift = d * 0.0012 * crt;
        vec3 c = vec3(texture2D(picture, vUv + shift).r, texture2D(picture, vUv).g, texture2D(picture, vUv - shift).b);
        // Bright areas bleed sideways like phosphor.
        vec3 glow = (texture2D(picture, vUv + vec2(0.0035, 0.0)).rgb + texture2D(picture, vUv - vec2(0.0035, 0.0)).rgb) * 0.5;
        c = mix(c, max(c, glow), 0.22 * crt);
        gl_FragColor = vec4(c * (1.0 + 0.05 * crt), 1.0);
        #include <tonemapping_fragment>
        if (painted > 0.5) {
          vec3 k = vec3(0.3, 0.55, 0.15);
          float l = dot(gl_FragColor.rgb, k);
          // Umber in the shadows, no pure black and no pure white, as if everything had been mixed on one palette
          gl_FragColor.rgb = mix(vec3(l), gl_FragColor.rgb, 1.04) * vec3(1.0, 0.985, 0.955);
          gl_FragColor.rgb = mix(vec3(0.05, 0.04, 0.032), vec3(0.93, 0.9, 0.83), gl_FragColor.rgb);
          // Thick paint catches the light at the edge of each stroke, and thin paint shows the weave of the canvas.
          float ridge = dot(texture2D(picture, vUv + pixel).rgb - texture2D(picture, vUv - pixel).rgb, k) / (0.25 + dot(c, k));
          vec2 thread = gl_FragCoord.xy / dots;
          float weave = sin(thread.x * 2.1) * sin(thread.y * 2.1);
          gl_FragColor.rgb *= 1.0 + clamp(ridge, -1.0, 1.0) * 0.1 + weave * 0.018;
          gl_FragColor.rgb *= 1.0 - dot(d, d) * 0.3;
        }
        if (vision > 0.5) {
          float l = dot(gl_FragColor.rgb, vec3(0.3, 0.55, 0.15));
          float grain = fract(sin(dot(gl_FragCoord.xy + fract(time) * 91.0, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
          if (vision < 1.5) {
            // Dark places stay dark, and what is brightest burns out to nearly white.
            float g = mix(l, smoothstep(0.0, 0.85, l), 0.65);
            gl_FragColor.rgb = mix(vec3(0.1, 0.92, 0.26) * g, vec3(0.75, 1.0, 0.8), smoothstep(0.72, 1.0, l) * 0.8) + 0.01 + grain * (0.012 + g * 0.05);
          }
          else {
            // Cold is dark blue, warm goes through purple and orange to white.
            float h = clamp(l + grain * 0.02, 0.0, 1.0);
            vec3 heat = mix(vec3(0.004, 0.006, 0.03), vec3(0.06, 0.03, 0.2), smoothstep(0.0, 0.22, h));
            heat = mix(heat, vec3(0.75, 0.09, 0.08), smoothstep(0.2, 0.45, h));
            heat = mix(heat, vec3(1.0, 0.55, 0.05), smoothstep(0.42, 0.7, h));
            gl_FragColor.rgb = mix(heat, vec3(1.0, 0.97, 0.8), smoothstep(0.68, 0.95, h));
          }
          gl_FragColor.rgb *= 1.0 - dot(d, d) * 0.7;
        }
        if (crt > 0.5) {
        float row = 0.5 + 0.5 * cos(vUv.y * lines * 3.14159265);
        gl_FragColor.rgb *= mix(0.89, 1.05, row);
        float column = mod(floor(gl_FragCoord.x / dots), 3.0);
        gl_FragColor.rgb *= 0.965 + 0.07 * vec3(step(column, 0.5), step(abs(column - 1.0), 0.5), step(1.5, column));
        gl_FragColor.rgb *= 1.0 - dot(d, d) * 0.35;
        gl_FragColor.rgb *= 0.996 + 0.004 * sin(time * 55.0);
        }
        #include <colorspace_fragment>
      }`,
  });

  constructor() {
    const quad = new Mesh(new PlaneGeometry(2, 2), this.material);
    quad.frustumCulled = false;
    this.scene.add(quad);
  }

  /** Run `draw` so that its picture ends up on the screen. `inside` is the cockpit, which only the old monitor covers. */
  through(renderer: WebGLRenderer, draw: () => void, inside?: () => void): void {
    const painted = this.painted && !this.crt && this.vision === 0;
    if (!this.crt && this.vision === 0 && !painted) {
      draw();
      inside?.();
      return;
    }
    const { width, height } = renderer.domElement;
    const lines = this.crt ? LINES : painted ? CANVAS : height;
    const w = Math.round((lines * width) / Math.max(1, height));
    if (this.target.width !== w || this.target.height !== lines) this.target.setSize(w, lines);
    renderer.setRenderTarget(this.target);
    draw();
    if (this.crt) inside?.();
    if (painted) this.lay(renderer, w, lines);
    renderer.setRenderTarget(null);
    this.material.uniforms.picture!.value = painted ? this.brush!.target.texture : this.target.texture;
    this.material.uniforms.painted!.value = painted ? 1 : 0;
    this.material.uniforms.pixel!.value.set(1 / w, 1 / lines);
    this.material.uniforms.crt!.value = this.crt ? 1 : 0;
    this.material.uniforms.vision!.value = this.vision;
    this.material.uniforms.time!.value = performance.now() / 1000;
    this.material.uniforms.dots!.value = Math.max(1, Math.round(height / 800));
    renderer.render(this.scene, this.camera);
    if (!this.crt) inside?.();
  }

  /** The strokes are painted at the size of the canvas, not of the screen, which would take several times as long. */
  private lay(renderer: WebGLRenderer, w: number, h: number): void {
    if (!this.brush) {
      const material = new ShaderMaterial({
        depthTest: false, depthWrite: false, toneMapped: false, uniforms: { picture: { value: this.target.texture }, pixel: { value: new Vector2() } },
        vertexShader: this.material.vertexShader, fragmentShader: BRUSH,
      });
      const quad = new Mesh(new PlaneGeometry(2, 2), material);
      quad.frustumCulled = false;
      const scene = new Scene();
      scene.add(quad);
      this.brush = { material, scene, target: new WebGLRenderTarget(w, h, { type: HalfFloatType, minFilter: LinearFilter, magFilter: LinearFilter, depthBuffer: false }) };
    }
    const { target, material, scene } = this.brush;
    if (target.width !== w || target.height !== h) target.setSize(w, h);
    material.uniforms.pixel!.value.set(1 / w, 1 / h);
    renderer.setRenderTarget(target);
    renderer.render(scene, this.camera);
  }
}
