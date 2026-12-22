import { HalfFloatType, LinearFilter, Mesh, OrthographicCamera, PlaneGeometry, Scene, ShaderMaterial, WebGLRenderTarget, type WebGLRenderer } from 'three';

/** Picture height of the emulated monitor; the lower resolution also saves work. */
const LINES = 480;

/** Optional look of an old monitor: fewer lines, scanlines, a phosphor mask and colour fringes. */
export class Crt {
  on = false;
  private readonly target = new WebGLRenderTarget(16, 16, { samples: 4, type: HalfFloatType, minFilter: LinearFilter, magFilter: LinearFilter });
  private readonly scene = new Scene();
  private readonly camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly material = new ShaderMaterial({
    depthTest: false, depthWrite: false,
    uniforms: { picture: { value: this.target.texture }, lines: { value: LINES }, time: { value: 0 }, dots: { value: 1 } },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: /* glsl */ `
      uniform sampler2D picture; uniform float lines, time, dots; varying vec2 vUv;
      void main() {
        vec2 d = vUv - 0.5;
        vec2 shift = d * 0.0032;
        vec3 c = vec3(texture2D(picture, vUv + shift).r, texture2D(picture, vUv).g, texture2D(picture, vUv - shift).b);
        // Bright areas bleed sideways like phosphor.
        vec3 glow = (texture2D(picture, vUv + vec2(0.0035, 0.0)).rgb + texture2D(picture, vUv - vec2(0.0035, 0.0)).rgb) * 0.5;
        c = mix(c, max(c, glow), 0.45);
        gl_FragColor = vec4(c * 1.12, 1.0);
        #include <tonemapping_fragment>
        float row = 0.5 + 0.5 * cos(vUv.y * lines * 3.14159265);
        gl_FragColor.rgb *= mix(0.72, 1.12, row);
        float column = mod(floor(gl_FragCoord.x / dots), 3.0);
        gl_FragColor.rgb *= 0.9 + 0.2 * vec3(step(column, 0.5), step(abs(column - 1.0), 0.5), step(1.5, column));
        gl_FragColor.rgb *= 1.0 - dot(d, d) * 0.75;
        gl_FragColor.rgb *= 0.988 + 0.012 * sin(time * 55.0);
        #include <colorspace_fragment>
      }`,
  });

  constructor() {
    const quad = new Mesh(new PlaneGeometry(2, 2), this.material);
    quad.frustumCulled = false;
    this.scene.add(quad);
  }

  /** Run `draw` so that its picture ends up on the screen, through the filter if it is on. */
  through(renderer: WebGLRenderer, draw: () => void): void {
    if (!this.on) {
      draw();
      return;
    }
    const { width, height } = renderer.domElement;
    const w = Math.round((LINES * width) / Math.max(1, height));
    if (this.target.width !== w) this.target.setSize(w, LINES);
    renderer.setRenderTarget(this.target);
    draw();
    renderer.setRenderTarget(null);
    this.material.uniforms.time!.value = performance.now() / 1000;
    this.material.uniforms.dots!.value = Math.max(1, Math.round(height / 800));
    renderer.render(this.scene, this.camera);
  }
}
