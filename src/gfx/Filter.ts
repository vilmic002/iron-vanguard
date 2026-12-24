import {
  CustomBlending, HalfFloatType, LinearFilter, Mesh, MeshBasicMaterial, OneFactor, OrthographicCamera, PlaneGeometry, Scene, ShaderMaterial, WebGLRenderTarget, ZeroFactor, type PerspectiveCamera, type WebGLRenderer,
} from 'three';
import { Painter } from './Painter';

/** Picture height of the emulated monitor; the lower resolution also saves work. */
const LINES = 600;
/** Picture height under a painting; the strokes have a finer canvas of their own (Painter.ts). */
const SUBJECT = 640;

/** 0 normal, 1 night vision, 2 thermal */
export type Vision = 0 | 1 | 2;

/** What happens to the finished picture: old monitor, night vision, thermal view or a painting. */
export class Filter {
  /** Old monitor: fewer lines, scanlines, a phosphor mask and colour fringes */
  crt = false;
  vision: Vision = 0;
  /** What a painter needs to know. The picture is painted as long as neither the old monitor nor another kind of view is on. */
  painted: { camera: PerspectiveCamera; exposure: number; lens: readonly [number, number, number, number] | null } | null = null;
  /** Share of the full resolution for a painting */
  share = 1;
  private painter: Painter | null = null;
  private readonly target = new WebGLRenderTarget(16, 16, { samples: 4, type: HalfFloatType, minFilter: LinearFilter, magFilter: LinearFilter });
  private readonly scene = new Scene();
  private readonly camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly material = new ShaderMaterial({
    depthTest: false, depthWrite: false,
    uniforms: { picture: { value: this.target.texture }, lines: { value: LINES }, time: { value: 0 }, dots: { value: 1 }, crt: { value: 0 }, vision: { value: 0 } },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: /* glsl */ `
      uniform sampler2D picture; uniform float lines, time, dots, crt, vision; varying vec2 vUv;
      void main() {
        vec2 d = vUv - 0.5;
        vec2 shift = d * 0.0012 * crt;
        vec3 c = vec3(texture2D(picture, vUv + shift).r, texture2D(picture, vUv).g, texture2D(picture, vUv - shift).b);
        // Bright areas bleed sideways like phosphor.
        vec3 glow = (texture2D(picture, vUv + vec2(0.0035, 0.0)).rgb + texture2D(picture, vUv - vec2(0.0035, 0.0)).rgb) * 0.5;
        c = mix(c, max(c, glow), 0.22 * crt);
        gl_FragColor = vec4(c * (1.0 + 0.05 * crt), 1.0);
        #include <tonemapping_fragment>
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

  /** Empties alpha and leaves the colours */
  private readonly eraser = new Scene();

  constructor() {
    const nothing = new Mesh(new PlaneGeometry(2, 2), new MeshBasicMaterial({
      depthTest: false, depthWrite: false, toneMapped: false, transparent: true, blending: CustomBlending, blendSrc: ZeroFactor, blendDst: OneFactor, blendSrcAlpha: ZeroFactor, blendDstAlpha: ZeroFactor,
    }));
    nothing.frustumCulled = false;
    this.eraser.add(nothing);
    const quad = new Mesh(new PlaneGeometry(2, 2), this.material);
    quad.frustumCulled = false;
    this.scene.add(quad);
  }

  /** Whether the next picture will be painted */
  get paints(): boolean {
    return this.painted !== null && !this.crt && this.vision === 0;
  }

  /**
   * Run `draw` so that its picture ends up on the screen. `inside` is the cockpit, which only the old monitor and the painter
   * cover, and `sharp` its instruments, which stay readable on top of a painting.
   */
  through(renderer: WebGLRenderer, draw: () => void, inside?: () => void, sharp?: () => void): void {
    const painted = this.paints ? this.painted : null;
    if (!this.crt && this.vision === 0 && !painted) {
      draw();
      inside?.();
      return;
    }
    const { width, height } = renderer.domElement;
    const lines = this.crt ? LINES : painted ? Math.round(SUBJECT * (0.4 + this.share * 0.6)) : height;
    const w = Math.round((lines * width) / Math.max(1, height));
    if (this.target.width !== w || this.target.height !== lines) this.target.setSize(w, lines);
    renderer.setRenderTarget(this.target);
    draw();
    if (painted) {
      // Alpha is emptied, so that afterwards it shows where the cabin is.
      renderer.autoClear = false;
      renderer.render(this.eraser, this.camera);
      renderer.autoClear = true;
      inside?.();
      this.painter ??= new Painter();
      this.painter.paint(renderer, this.target, painted.camera, painted.exposure, !!inside, painted.lens, this.share);
      sharp?.();
      return;
    }
    if (this.crt) inside?.();
    renderer.setRenderTarget(null);
    this.material.uniforms.crt!.value = this.crt ? 1 : 0;
    this.material.uniforms.vision!.value = this.vision;
    this.material.uniforms.time!.value = performance.now() / 1000;
    this.material.uniforms.dots!.value = Math.max(1, Math.round(height / 800));
    renderer.render(this.scene, this.camera);
    if (!this.crt) inside?.();
  }
}
