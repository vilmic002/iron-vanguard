import {
  BufferAttribute, BufferGeometry, Color, DirectionalLight, Fog, HemisphereLight, IcosahedronGeometry,
  InstancedMesh, Mesh, MeshStandardMaterial, Object3D, PCFShadowMap, PerspectiveCamera, Scene,
  ACESFilmicToneMapping, Vector3, WebGLRenderer,
} from 'three';
import type { BattleEvent, Projectile } from '../sim/battle';
import { cameraPose, distance2d, type CameraMode } from '../sim/geometry';
import { STRIDE, type MechState } from '../sim/mech';
import type { Terrain } from '../sim/terrain';
import { Effects } from './Effects';
import { MechModel } from './MechModel';

const SKY = 0xd9a877;
const SUN = new Vector3(-60, 75, -35);
/** Rendering at the full 3x of an iPhone costs a lot and is barely visible. */
const MAX_PIXEL_RATIO = 2;

export interface UnitView {
  id: number;
  player: boolean;
  mech: MechState;
  deadFor: number | null;
}

export class World {
  readonly renderer: WebGLRenderer;
  readonly scene = new Scene();
  readonly camera = new PerspectiveCamera(62, 1, 0.3, 700);
  private readonly sun = new DirectionalLight(0xffe2b8, 3.4);
  private readonly models = new Map<number, MechModel>();
  private readonly effects = new Effects(this.scene);
  /** Camera shake strength, 0..1. */
  private shake = 0;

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

  handle(events: readonly BattleEvent[], player: MechState): void {
    this.effects.handle(events);
    for (const e of events) {
      if (e.type === 'impact' && e.target?.player) this.kick(e.weapon === 'cannon' ? 0.6 : 0.25);
      else if (e.type === 'fire' && e.unit.player) this.kick(e.weapon === 'cannon' ? 0.4 : e.weapon === 'missiles' ? 0.12 : 0);
      else if (e.type === 'destroyed') this.kick(e.unit.player ? 1 : 25 / (25 + distance2d(e.unit.mech, player)));
    }
  }

  private kick(strength: number): void {
    this.shake = Math.min(1, this.shake + strength);
  }

  render(units: readonly UnitView[], projectiles: readonly Projectile[], mode: CameraMode, dt: number): void {
    const present = new Set(units.map((u) => u.id));
    for (const [id, model] of this.models) {
      if (present.has(id)) continue;
      this.scene.remove(model.root);
      this.models.delete(id);
    }
    for (const u of units) {
      let model = this.models.get(u.id);
      if (!model) {
        model = u.player ? new MechModel(0x66754a, 0xc9892b) : new MechModel(0x7d3f34, 0x3a3f46);
        this.models.set(u.id, model);
        this.scene.add(model.root);
      }
      model.update(u.mech, u.deadFor);
      model.root.visible = !(u.player && mode === 'cockpit');
      if (u.deadFor !== null) this.effects.smoulder(u.mech, dt);
    }
    this.effects.update(projectiles, dt);

    const player = units.find((u) => u.player)!.mech;
    this.placeCamera(player, mode, dt);
    this.sun.target.position.set(player.x, player.y, player.z);
    this.sun.position.copy(this.sun.target.position).add(SUN);
    this.renderer.render(this.scene, this.camera);
  }

  private placeCamera(p: MechState, mode: CameraMode, dt: number): void {
    const pose = cameraPose(p, mode, this.terrain);
    // Every footfall drops the view a little; this is most of what makes the mech feel heavy.
    const phase = (p.walked / STRIDE) * Math.PI * 2;
    const stride = Math.min(1, Math.abs(p.speed) / 6);
    const weight = mode === 'cockpit' ? 1 : 0.55;
    const bob = -(Math.abs(Math.cos(phase)) ** 3) * 0.38 * stride * weight;
    const sway = Math.sin(phase) * 0.012 * stride * weight;

    this.shake = Math.max(0, this.shake - dt * 1.8);
    const s = this.shake * this.shake;
    const jitter = () => (Math.random() * 2 - 1) * s;
    this.camera.position.set(pose.x + jitter() * 0.5, pose.y + bob + jitter() * 0.5, pose.z + jitter() * 0.5);
    this.camera.rotation.set(pose.pitch + jitter() * 0.012, pose.yaw + jitter() * 0.012, sway + jitter() * 0.03, 'YXZ');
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
