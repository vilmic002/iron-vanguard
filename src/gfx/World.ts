import {
  ACESFilmicToneMapping, Color, DirectionalLight, Fog, HemisphereLight, Mesh, PCFShadowMap, PMREMGenerator, PerspectiveCamera, Scene,
  WebGLRenderer, type Material, type Object3D, type Texture,
} from 'three';
import type { Arena } from '../sim/arena';
import type { Battle, BattleEvent, Projectile } from '../sim/battle';
import { cameraPose, type CameraMode } from '../sim/camera';
import type { ChassisId } from '../sim/chassis';
import type { MechState } from '../sim/mech';
import type { MissionDef } from '../sim/missions';
import type { Unit } from '../sim/unit';
import { distance2d } from '../sim/vec';
import { BIOMES, type BiomeLook } from './biomes';
import { Buildings } from './Buildings';
import { Cockpit } from './Cockpit';
import { Effects } from './Effects';
import { buildGround } from './Ground';
import { BOSS_PAINT, ENEMY_PAINT, PAINTS } from './mechShapes';
import { Scenery } from './Scenery';
import { Sky } from './Sky';
import { cloudTexture, groundSurfaces, spriteTexture } from './textures';
import { UnitModel } from './UnitModel';

export interface UnitView {
  unit: Unit;
  /** State interpolated between two simulation steps. */
  mech: MechState;
}

/** Vertical field of view in degrees. */
const FOV = 54;
const ZOOM = 3;
let clouds: Texture | null = null;
let sprites: Texture | null = null;

/** Free the graphics memory of everything below an object, except textures shared between maps. */
export function dispose(root: Object3D): void {
  const materials = new Set<Material>();
  root.traverse((o) => {
    if (!(o instanceof Mesh) || o.userData.shared) return;
    o.geometry.dispose();
    for (const m of [o.material].flat() as Material[]) materials.add(m);
  });
  materials.forEach((m) => m.dispose());
}

/** The battlefield as the player sees it. One instance per battle. */
export class World {
  readonly scene = new Scene();
  readonly camera = new PerspectiveCamera(FOV, 2, 0.4, 1700);
  zoom = false;
  private zoomed = 1;
  private readonly look: BiomeLook;
  private readonly sky: Sky;
  private readonly sun: DirectionalLight;
  private readonly buildings: Buildings;
  private readonly effects: Effects;
  private readonly scenery: Scenery;
  private readonly cockpit: Cockpit;
  private readonly models = new Map<number, UnitModel>();
  private readonly environment: Texture;
  private shake = 0;
  private time = 0;

  constructor(private readonly renderer: WebGLRenderer, private readonly arena: Arena, mission: MissionDef, chassis: ChassisId) {
    const look = (this.look = BIOMES[arena.terrain.biome]);
    clouds ??= cloudTexture();
    sprites ??= spriteTexture();
    this.sky = new Sky(look, clouds);
    const generator = new PMREMGenerator(renderer);
    this.environment = this.sky.environment(generator);
    generator.dispose();
    this.scene.environment = this.environment;
    this.scene.environmentIntensity = look.environment;
    this.scene.fog = new Fog(new Color(look.horizon).lerp(new Color(look.haze), 0.5), look.fogNear, look.fogFar);
    this.scene.add(new HemisphereLight(look.skyLight, look.groundLight, look.ambient));

    this.sun = new DirectionalLight(look.sun, look.sunPower);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.normalBias = 0.18;
    this.sun.shadow.bias = -0.0003;
    Object.assign(this.sun.shadow.camera, { left: -95, right: 95, top: 95, bottom: -95, near: 1, far: 420 });
    this.scene.add(this.sun, this.sun.target);

    const surfaces = groundSurfaces(arena.terrain.biome);
    this.buildings = new Buildings(arena, look.night);
    this.effects = new Effects(sprites, { near: look.fogNear, far: look.fogFar }, look.dust);
    this.scenery = new Scenery(arena, look, surfaces.rock, [mission.start, ...mission.flats]);
    this.cockpit = new Cockpit(chassis);
    this.camera.add(this.cockpit.group);
    this.scene.add(this.sky.mesh, buildGround(arena.terrain, surfaces), this.buildings.group, this.scenery.group, this.effects.group, this.camera);
  }

  resize(aspect: number): void {
    this.camera.aspect = aspect;
    this.fit();
  }

  private fit(): void {
    this.camera.fov = FOV / this.zoomed;
    this.camera.updateProjectionMatrix();
    this.cockpit.fit(this.camera.aspect, (this.camera.fov * Math.PI) / 180);
  }

  handle(events: readonly BattleEvent[], player: Unit): void {
    this.effects.handle(events);
    for (const e of events) {
      if (e.type === 'impact' && e.target === player) this.kick(Math.min(0.6, 0.12 + e.spec.damage * 0.02));
      else if (e.type === 'fire' && e.unit === player) this.kick(e.spec.shot === 'shell' ? e.spec.size * 0.11 : e.spec.shot === 'slug' ? 0.4 : e.spec.shot === 'plasma' ? 0.25 : e.spec.type === 'missile' ? 0.05 : 0);
      else if (e.type === 'land' && e.unit === player) this.kick(Math.min(0.8, e.speed * 0.035));
      else if (e.type === 'destroyed') this.kick(e.unit === player ? 1 : 22 / (22 + distance2d(e.unit.mech, player.mech)));
      else if (e.type === 'collapse') {
        this.buildings.collapse(e.building);
        this.kick(40 / (40 + distance2d(e.building, player.mech)));
      }
    }
  }

  private kick(strength: number): void {
    this.shake = Math.min(1, this.shake + strength);
  }

  render(battle: Battle, views: readonly UnitView[], projectiles: readonly Projectile[], mode: CameraMode, dt: number): void {
    this.time += dt;
    const present = new Set(views.map((v) => v.unit.id));
    for (const [id, model] of this.models) {
      if (present.has(id)) continue;
      this.scene.remove(model.root);
      this.models.delete(id);
    }
    const ground = (x: number, z: number) => this.arena.terrain.height(x, z);
    for (const { unit, mech } of views) {
      let model = this.models.get(unit.id);
      if (!model) {
        const paint = unit.team === 0 ? PAINTS[unit.loadout?.paint ?? 1]! : unit.tag === 'boss' ? BOSS_PAINT : ENEMY_PAINT;
        model = new UnitModel(unit.chassis, unit.loadout, paint);
        this.models.set(unit.id, model);
        this.scene.add(model.root);
      }
      // On roofs the feet stay level.
      const onTerrain = Math.abs(ground(mech.x, mech.z) - mech.y) < 1.5;
      model.update(mech, unit, onTerrain ? ground : null, dt);
      model.root.visible = !(unit.player && mode === 'cockpit');
    }
    this.effects.units(battle.units, dt);
    this.effects.update(projectiles, dt);
    this.buildings.update(dt);

    const player = views.find((v) => v.unit.player)!;
    this.placeCamera(player, mode, dt);
    this.moveSun(player.mech);
    this.sky.time = this.time;
    this.scenery.update(this.time, this.camera.position, this.renderer.domElement.height * 0.9);
    this.show();
  }

  show(): void {
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = this.look.exposure;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;
    this.renderer.render(this.scene, this.camera);
  }

  private moveSun(at: MechState): void {
    // Snap to the shadow map grid, otherwise shadow edges crawl while walking.
    const grid = 190 / 2048 * 8;
    const x = Math.round(at.x / grid) * grid;
    const z = Math.round(at.z / grid) * grid;
    const y = Math.round(at.y / grid) * grid;
    this.sun.target.position.set(x, y, z);
    this.sun.position.copy(this.look.sunDir).normalize().multiplyScalar(210).add(this.sun.target.position);
  }

  private placeCamera({ unit, mech }: UnitView, mode: CameraMode, dt: number): void {
    const pose = cameraPose(mech, unit.chassis, mode, this.arena);
    const cycle = (mech.walked / unit.chassis.stride) * Math.PI * 2;
    const stride = mech.airborne ? 0 : Math.min(1, Math.abs(mech.speed) / 6);
    const weight = (mode === 'cockpit' ? 0.7 : 0.35) * (0.6 + unit.chassis.tons / 120);
    const beat = Math.abs(Math.cos(cycle)) ** 3;
    const sway = Math.sin(cycle) * 0.009 * stride * weight;

    this.shake = Math.max(0, this.shake - dt * 1.9);
    const s = this.shake * this.shake;
    const jitter = () => (dt > 0 ? (Math.random() * 2 - 1) * s : 0);
    this.camera.position.set(pose.x + jitter() * 0.45, pose.y - beat * 0.32 * stride * weight + jitter() * 0.45, pose.z + jitter() * 0.45);
    this.camera.rotation.set(pose.pitch + jitter() * 0.012, pose.yaw + jitter() * 0.012, sway + jitter() * 0.025, 'YXZ');
    this.cockpit.group.visible = mode === 'cockpit';
    // The cockpit lags behind the view a little, which gives it weight.
    this.cockpit.group.position.set(-sway * 1.2 + jitter() * 0.02, beat * 0.012 * stride * weight + jitter() * 0.03, 0);

    const goal = this.zoom ? ZOOM : 1;
    if (this.zoomed !== goal) {
      this.zoomed += (goal - this.zoomed) * Math.min(1, dt * 12);
      if (Math.abs(this.zoomed - goal) < 0.01) this.zoomed = goal;
      this.fit();
    }
  }

  dispose(): void {
    for (const m of this.models.values()) this.scene.remove(m.root);
    dispose(this.scene);
    this.environment.dispose();
    this.sun.shadow.map?.dispose();
  }
}
