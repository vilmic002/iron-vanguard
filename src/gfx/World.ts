import {
  BufferAttribute, BufferGeometry, Color, DirectionalLight, Fog, HemisphereLight, IcosahedronGeometry,
  InstancedMesh, Mesh, MeshStandardMaterial, Object3D, PCFShadowMap, PerspectiveCamera, Scene,
  ACESFilmicToneMapping, Vector3, WebGLRenderer,
} from 'three';
import type { MechState } from '../sim/mech';
import type { Terrain } from '../sim/terrain';
import { EYE_HEIGHT, MechModel } from './MechModel';

const SKY = 0xd9a877;
const SUN = new Vector3(-60, 75, -35);
/** Rendering at the full 3x of an iPhone costs a lot and is barely visible. */
const MAX_PIXEL_RATIO = 2;

export type CameraMode = 'chase' | 'cockpit';

export class World {
  readonly renderer: WebGLRenderer;
  readonly scene = new Scene();
  readonly camera = new PerspectiveCamera(62, 1, 0.3, 700);
  cameraMode: CameraMode = 'chase';
  private readonly sun = new DirectionalLight(0xffe2b8, 3.4);
  private models: MechModel[] = [];

  constructor(canvas: HTMLCanvasElement, private readonly terrain: Terrain) {
    this.renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.scene.background = new Color(SKY);
    this.scene.fog = new Fog(SKY, 120, 520);
    this.scene.add(new HemisphereLight(0xffe6c8, 0x7a4a2c, 1.5));

    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(1024, 1024);
    this.sun.shadow.normalBias = 0.12;
    Object.assign(this.sun.shadow.camera, { left: -70, right: 70, top: 70, bottom: -70, near: 1, far: 260 });
    this.scene.add(this.sun, this.sun.target);

    this.scene.add(this.buildGround(), this.buildRocks());
    this.resize();
  }

  /** Follow the laid-out canvas; window.innerHeight can be stale after a rotation on iOS. */
  resize(): void {
    const { clientWidth: w, clientHeight: h } = this.renderer.domElement;
    if (w === 0 || h === 0) return;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO));
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  render(mechs: readonly MechState[]): void {
    while (this.models.length < mechs.length) {
      const model = this.models.length === 0
        ? new MechModel(0x66754a, 0xc9892b)
        : new MechModel(0x7d3f34, 0x3a3f46);
      this.models.push(model);
      this.scene.add(model.root);
    }
    while (this.models.length > mechs.length) this.scene.remove(this.models.pop()!.root);
    mechs.forEach((m, i) => this.models[i]!.update(m));

    const player = mechs[0]!;
    this.models[0]!.root.visible = this.cameraMode === 'chase';
    this.placeCamera(player);
    this.sun.target.position.set(player.x, player.y, player.z);
    this.sun.position.copy(this.sun.target.position).add(SUN);
    this.renderer.render(this.scene, this.camera);
  }

  private placeCamera(p: MechState): void {
    const yaw = p.heading + p.torsoYaw;
    const eye = p.y + EYE_HEIGHT;
    this.camera.rotation.set(p.torsoPitch, yaw, 0, 'YXZ');
    if (this.cameraMode === 'cockpit') {
      this.camera.position.set(p.x - Math.sin(yaw) * 1.8, eye, p.z - Math.cos(yaw) * 1.8);
      return;
    }
    const back = 17 * Math.cos(p.torsoPitch);
    const x = p.x + Math.sin(yaw) * back + Math.cos(yaw) * 3.5;
    const z = p.z + Math.cos(yaw) * back - Math.sin(yaw) * 3.5;
    const y = eye + 3 - Math.sin(p.torsoPitch) * 17;
    this.camera.position.set(x, Math.max(y, this.terrain.height(x, z) + 1.5), z);
  }

  private buildGround(): Mesh {
    const { cells, heights } = this.terrain;
    const n = cells + 1;
    const positions = new Float32Array(n * n * 3);
    const colors = new Float32Array(n * n * 3);
    const sand = new Color(0xc98e58);
    const rock = new Color(0x8d4a30);
    const color = new Color();
    const cell = this.terrain.size / cells;
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const k = j * n + i;
        const h = heights[k]!;
        positions.set([this.terrain.coord(i), h, this.terrain.coord(j)], k * 3);
        const dx = heights[j * n + Math.min(cells, i + 1)]! - heights[j * n + Math.max(0, i - 1)]!;
        const dz = heights[Math.min(cells, j + 1) * n + i]! - heights[Math.max(0, j - 1) * n + i]!;
        const slope = Math.hypot(dx, dz) / (2 * cell);
        // Horizontal bands suggest layered sandstone on cliffs.
        const band = 0.92 + 0.08 * Math.sin(h * 1.7);
        color.copy(sand).lerp(rock, Math.min(1, slope * 1.1)).multiplyScalar(band);
        colors.set([color.r, color.g, color.b], k * 3);
      }
    }
    const index: number[] = [];
    for (let j = 0; j < cells; j++) {
      for (let i = 0; i < cells; i++) {
        const a = j * n + i;
        index.push(a, a + n, a + 1, a + 1, a + n, a + n + 1);
      }
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(positions, 3));
    geometry.setAttribute('color', new BufferAttribute(colors, 3));
    geometry.setIndex(index);
    geometry.computeVertexNormals();
    const mesh = new Mesh(geometry, new MeshStandardMaterial({ vertexColors: true, roughness: 1, flatShading: true }));
    mesh.receiveShadow = true;
    return mesh;
  }

  private buildRocks(): InstancedMesh {
    const count = 400;
    const rocks = new InstancedMesh(
      new IcosahedronGeometry(1, 0),
      new MeshStandardMaterial({ color: 0x9a5c3c, roughness: 1, flatShading: true }),
      count,
    );
    const o = new Object3D();
    let seed = 12345;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < count; i++) {
      const x = (random() - 0.5) * 700;
      const z = (random() - 0.5) * 700;
      const s = 0.4 + random() ** 3 * 2.6;
      o.position.set(x, this.terrain.height(x, z) + s * 0.15, z);
      o.rotation.set(random() * 6, random() * 6, 0);
      o.scale.set(s, s * 0.7, s);
      o.updateMatrix();
      rocks.setMatrixAt(i, o.matrix);
    }
    rocks.castShadow = true;
    rocks.receiveShadow = true;
    return rocks;
  }
}
