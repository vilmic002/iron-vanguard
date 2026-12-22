import {
  AdditiveBlending, BoxGeometry, Color, DynamicDrawUsage, IcosahedronGeometry, InstancedMesh, Mesh,
  MeshBasicMaterial, Object3D, Vector3, type Scene,
} from 'three';
import type { BattleEvent, Projectile } from '../sim/battle';
import { along, type Vec3 } from '../sim/geometry';

const MAX_PARTICLES = 500;
const MAX_PROJECTILES = 80;
const BEAM_LIFE = 0.22;

interface Particle {
  position: Vector3;
  velocity: Vector3;
  color: Color;
  size: number;
  /** Size change per second. */
  growth: number;
  gravity: number;
  age: number;
  life: number;
}

const FIRE = [0xfff0b0, 0xffb347, 0xff7a2a, 0xd9481c];
const SMOKE = [0x4a4038, 0x5c5046, 0x38302b];
const DUST = [0xc99a68, 0xb5834f, 0xd9ae7c];

const pick = (colors: readonly number[]) => new Color(colors[Math.floor(Math.random() * colors.length)]!);
const spread = (v: number) => (Math.random() * 2 - 1) * v;

/** Weapon beams, projectiles, explosions and dust. Everything is pooled into a few draw calls. */
export class Effects {
  private particles: Particle[] = [];
  private readonly particleMesh: InstancedMesh;
  private readonly projectileMesh: InstancedMesh;
  private readonly beams: { mesh: Mesh<BoxGeometry, MeshBasicMaterial>; age: number }[] = [];
  private readonly o = new Object3D();
  private readonly shell = new Color(0xffe08a);
  private readonly rocket = new Color(0xffc9a0);
  private smokeTimer = 0;

  constructor(scene: Scene) {
    const pool = (geometry: BoxGeometry | IcosahedronGeometry, count: number) => {
      const mesh = new InstancedMesh(geometry, new MeshBasicMaterial({ toneMapped: false }), count);
      mesh.instanceMatrix.setUsage(DynamicDrawUsage);
      mesh.setColorAt(0, this.shell);
      mesh.count = 0;
      mesh.frustumCulled = false;
      scene.add(mesh);
      return mesh;
    };
    this.particleMesh = pool(new IcosahedronGeometry(1, 0), MAX_PARTICLES);
    this.projectileMesh = pool(new BoxGeometry(1, 1, 1), MAX_PROJECTILES);
    for (let i = 0; i < 6; i++) {
      const mesh = new Mesh(
        new BoxGeometry(1, 1, 1),
        new MeshBasicMaterial({ transparent: true, blending: AdditiveBlending, depthWrite: false, fog: false, toneMapped: false }),
      );
      mesh.visible = false;
      scene.add(mesh);
      this.beams.push({ mesh, age: BEAM_LIFE });
    }
  }

  handle(events: readonly BattleEvent[]): void {
    for (const e of events) {
      switch (e.type) {
        case 'fire':
          if (e.weapon === 'laser') this.beam(e.from, e.to, e.unit.player ? 0x5dff8a : 0xff4b3a);
          else this.burst(e.from, 5, FIRE, { size: 0.45, speed: 4, life: 0.14 });
          if (e.weapon === 'missiles') this.burst(e.from, 3, SMOKE, { size: 0.5, speed: 2, life: 0.8, growth: 0.8 });
          break;
        case 'impact': {
          const big = e.weapon === 'cannon';
          this.burst(e.at, big ? 14 : 7, FIRE, { size: big ? 0.7 : 0.45, speed: big ? 12 : 8, life: 0.35 });
          this.burst(e.at, big ? 8 : 3, e.target ? SMOKE : DUST, { size: 0.6, speed: 4, life: 1, growth: 0.7, lift: 2 });
          break;
        }
        case 'destroyed': {
          const at = { x: e.unit.mech.x, y: e.unit.mech.y + 6, z: e.unit.mech.z };
          this.burst(at, 70, FIRE, { size: 1.7, speed: 22, life: 1 });
          this.burst(at, 30, SMOKE, { size: 1.6, speed: 9, life: 2.6, growth: 1.2, lift: 4 });
          break;
        }
        case 'step': {
          const { x, y, z } = e.unit.mech;
          this.burst({ x, y: y + 0.3, z }, 4, DUST, { size: 0.35, speed: 4, life: 0.7, growth: 0.5 });
          break;
        }
      }
    }
  }

  smoulder(at: Vec3, dt: number): void {
    this.smokeTimer += dt;
    if (this.smokeTimer < 0.12) return;
    this.smokeTimer = 0;
    this.burst({ x: at.x, y: at.y + 2, z: at.z }, 1, SMOKE, { size: 0.8, speed: 1, life: 2.5, growth: 0.7, lift: 4 });
  }

  update(projectiles: readonly Projectile[], dt: number): void {
    const { o } = this;
    const count = Math.min(projectiles.length, MAX_PROJECTILES);
    for (let i = 0; i < count; i++) {
      const p = projectiles[i]!;
      const cannon = p.weapon === 'cannon';
      o.position.set(p.position.x, p.position.y, p.position.z);
      const ahead = along(p.position, p.dir, 1);
      o.lookAt(ahead.x, ahead.y, ahead.z);
      o.scale.set(cannon ? 0.35 : 0.25, cannon ? 0.35 : 0.25, cannon ? 5 : 1.1);
      o.updateMatrix();
      this.projectileMesh.setMatrixAt(i, o.matrix);
      this.projectileMesh.setColorAt(i, cannon ? this.shell : this.rocket);
      if (!cannon && Math.random() < dt * 28) {
        this.burst(p.position, 1, SMOKE, { size: 0.3, speed: 0.5, life: 0.7, growth: 0.5 });
      }
    }
    this.commit(this.projectileMesh, count);

    this.particles = this.particles.filter((p) => (p.age += dt) < p.life);
    this.particles.forEach((p, i) => {
      p.velocity.multiplyScalar(Math.exp(-2.2 * dt));
      p.velocity.y -= p.gravity * dt;
      p.position.addScaledVector(p.velocity, dt);
      const fade = 1 - (p.age / p.life) ** 2;
      o.position.copy(p.position);
      o.rotation.set(i, p.age * 2 + i, 0);
      o.scale.setScalar(Math.max(0.001, (p.size + p.growth * p.age) * fade));
      o.updateMatrix();
      this.particleMesh.setMatrixAt(i, o.matrix);
      this.particleMesh.setColorAt(i, p.color);
    });
    this.commit(this.particleMesh, this.particles.length);

    for (const b of this.beams) {
      b.age += dt;
      b.mesh.visible = b.age < BEAM_LIFE;
      b.mesh.material.opacity = 1 - b.age / BEAM_LIFE;
    }
  }

  private commit(mesh: InstancedMesh, count: number): void {
    mesh.count = count;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }

  private beam(from: Vec3, to: Vec3, color: number): void {
    const b = this.beams.reduce((oldest, x) => (x.age > oldest.age ? x : oldest));
    b.age = 0;
    b.mesh.material.color.set(color);
    const length = Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z);
    b.mesh.position.set((from.x + to.x) / 2, (from.y + to.y) / 2, (from.z + to.z) / 2);
    b.mesh.lookAt(to.x, to.y, to.z);
    b.mesh.scale.set(0.32, 0.32, length);
  }

  private burst(
    at: Vec3, count: number, colors: readonly number[],
    { size, speed, life, growth = 0, lift = 0 }: {
      size: number; speed: number; life: number; growth?: number; lift?: number;
    },
  ): void {
    for (let i = 0; i < count && this.particles.length < MAX_PARTICLES; i++) {
      this.particles.push({
        position: new Vector3(at.x + spread(size), at.y + spread(size), at.z + spread(size)),
        velocity: new Vector3(spread(speed), spread(speed) * 0.7 + speed * 0.3 + lift, spread(speed)),
        color: pick(colors),
        size: size * (0.5 + Math.random()),
        growth,
        gravity: growth > 0 ? -1 : 9,
        age: 0,
        life: life * (0.6 + Math.random() * 0.6),
      });
    }
  }
}
