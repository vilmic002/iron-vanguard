import {
  ACESFilmicToneMapping, Color, DirectionalLight, Fog, HemisphereLight, Mesh, PCFShadowMap, PMREMGenerator, PerspectiveCamera, Scene,
  Vector3, WebGLRenderer, type Material, type Object3D, type Texture, WebGLRenderTarget,
} from 'three';
import type { Arena } from '../sim/arena';
import type { Battle, BattleEvent, Projectile } from '../sim/battle';
import { cameraPose, type CameraMode } from '../sim/camera';
import type { ChassisId } from '../sim/chassis';
import type { MechState } from '../sim/mech';
import type { MissionDef } from '../sim/missions';
import type { Unit } from '../sim/unit';
import { clamp, distance2d, towards, wrapAngle, type Vec3 } from '../sim/vec';
import { BIOMES, type BiomeLook } from './biomes';
import { Buildings } from './Buildings';
import type { Filter, Vision } from './Filter';
import { Cockpit } from './Cockpit';
import type { Shot } from './cinema';
import { Dropship } from './Dropship';
import { Effects } from './Effects';
import { buildGround } from './Ground';
import { BOSS_PAINT, ENEMY_PAINT, PAINTS } from './mechShapes';
import { Scenery } from './Scenery';
import { Sky } from './Sky';
import { cloudTexture, groundSurfaces, spriteTexture } from './textures';
import { Spring, UnitModel, dip, glowWarm } from './UnitModel';

/** What the pilot's place shows besides the world. */
export interface CockpitState {
  throttle: number;
  turn: number;
  pitch: number;
  hot: boolean;
  /** Instruments fade in from 0 to 1. */
  power: number;
}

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
  vision: Vision = 0;
  private zoomed = 1;
  private readonly look: BiomeLook;
  private readonly sky: Sky;
  private readonly sun: DirectionalLight;
  private readonly buildings: Buildings;
  private readonly effects: Effects;
  private readonly scenery: Scenery;
  private readonly cockpit: Cockpit;
  private readonly models = new Map<number, UnitModel>();
  private readonly environment: WebGLRenderTarget;
  private flash = 0;
  /** Jolts of the pilot's head, and the cabin that follows the view with a delay. */
  private readonly jolt = { pitch: new Spring(150, 12), roll: new Spring(130, 11), push: new Spring(120, 13) };
  private readonly lag = { x: new Spring(90, 13), y: new Spring(90, 13) };
  private readonly tilt = new Spring(40, 10);
  private viewed: { yaw: number; pitch: number; speed: number; heading: number } | null = null;
  private dropship: Dropship | null = null;
  private readonly point = new Vector3();
  private shake = 0;
  private time = 0;

  constructor(private readonly renderer: WebGLRenderer, private readonly arena: Arena, mission: MissionDef, chassis: ChassisId, private readonly filter: Filter) {
    const look = (this.look = BIOMES[arena.terrain.biome]);
    clouds ??= cloudTexture();
    sprites ??= spriteTexture();
    this.sky = new Sky(look, clouds);
    const generator = new PMREMGenerator(renderer);
    this.environment = this.sky.environment(generator);
    generator.dispose();
    this.scene.environment = this.environment.texture;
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
    this.cockpit = new Cockpit(chassis, look, this.environment.texture);
    this.scene.add(this.sky.mesh, buildGround(arena.terrain, surfaces), this.buildings.group, this.scenery.group, this.effects.group, this.camera);
  }

  resize(aspect: number): void {
    this.camera.aspect = aspect;
    this.fit();
  }

  private fit(): void {
    this.camera.fov = FOV / this.zoomed;
    this.camera.updateProjectionMatrix();
    this.cockpit.aspect = this.camera.aspect;
  }

  handle(events: readonly BattleEvent[], player: Unit): void {
    this.effects.handle(events);
    for (const e of events) {
      if (e.type === 'fire') this.models.get(e.unit.id)?.recoil(e.spec, e.from);
      else if (e.type === 'impact' && e.target) this.models.get(e.target.id)?.flinch(e.spec.damage, e.at);
      if (e.type === 'impact' && e.target === player) {
        this.kick(Math.min(0.5, 0.08 + e.spec.damage * 0.015));
        // The hit throws the cabin away from where it came from.
        const yaw = player.mech.heading + player.mech.torsoYaw;
        const { x, z } = towards(e.at, { x: player.mech.x, y: e.at.y, z: player.mech.z }).dir;
        const k = Math.min(1, 0.15 + e.spec.damage * 0.04) * (70 / (player.chassis.tons + 20));
        this.jolt.roll.velocity -= (x * Math.cos(yaw) - z * Math.sin(yaw)) * k * 0.75;
        this.jolt.pitch.velocity += (x * Math.sin(yaw) + z * Math.cos(yaw)) * k * 0.5;
        this.jolt.push.velocity += (x * Math.cos(yaw) - z * Math.sin(yaw)) * k * 2.2;
      }
      else if (e.type === 'fire' && e.unit === player) this.kick(e.spec.shot === 'shell' ? e.spec.size * 0.11 : e.spec.shot === 'slug' ? 0.4 : e.spec.shot === 'plasma' ? 0.25 : e.spec.type === 'missile' ? 0.05 : 0);
      if (e.type === 'fire' && e.unit === player && e.spec.speed > 0) this.jolt.pitch.velocity += (e.spec.shot === 'shell' || e.spec.shot === 'slug' ? e.spec.damage * 0.011 : 0.02) * (70 / (player.chassis.tons + 20));
      if (e.type === 'fire' && e.unit === player) this.flash = Math.max(this.flash, e.spec.type === 'missile' ? 0.3 : e.spec.shot === 'bullet' ? 0.35 : 0.8);
      if (e.type === 'land' && e.unit === player) this.jolt.pitch.velocity -= Math.min(0.9, e.speed * 0.05);
      if (e.type === 'land' && e.unit === player) this.kick(Math.min(0.8, e.speed * 0.035));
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

  render(battle: Battle, views: readonly UnitView[], projectiles: readonly Projectile[], mode: CameraMode, state: CockpitState, shot: Shot | null, dt: number): void {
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
      model.root.visible = !(unit.player && mode === 'cockpit' && !shot);
    }
    this.effects.units(battle.units, dt);
    this.effects.buildings(this.arena.buildings, dt);
    this.effects.update(projectiles, dt);
    this.buildings.update(dt);

    const player = views.find((v) => v.unit.player)!;
    if (shot) this.film(shot);
    else this.placeCamera(player, mode, state, dt);
    this.moveSun(player.mech);
    this.sky.time = this.time;
    this.scenery.update(this.time, this.camera.position, this.renderer.domElement.height * 0.9);
    this.show(!shot && mode === 'cockpit');
  }

  private show(inside: boolean): void {
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = this.look.exposure * [1, this.look.night ? 4 : 0.75, this.look.night ? 0.8 : 0.3][this.vision]!;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;
    this.filter.vision = this.vision;
    glowWarm(this.vision === 2 ? (this.look.night ? 1.6 : 4) : 0);
    this.filter.through(this.renderer, () => this.renderer.render(this.scene, this.camera), inside ? () => {
      this.renderer.toneMappingExposure = this.look.exposure;
      this.cockpit.render(this.renderer);
    } : undefined);
    glowWarm(0);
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

  private placeCamera({ unit, mech }: UnitView, mode: CameraMode, state: CockpitState, dt: number): void {
    const pose = cameraPose(mech, unit.chassis, mode, this.arena);
    const stride = mech.airborne ? 0 : Math.min(1, Math.abs(mech.speed) / 6);
    const weight = (mode === 'cockpit' ? 0.7 : 0.35) * (0.6 + unit.chassis.tons / 120);
    const beat = dip(mech.cycle);
    const sway = Math.sin(mech.cycle * Math.PI * 2) * 0.009 * stride * weight;

    this.shake = Math.max(0, this.shake - dt * 1.9);
    const s = this.shake * this.shake;
    const jitter = () => (dt > 0 ? (Math.random() * 2 - 1) * s : 0);
    const old = this.viewed ?? { yaw: pose.yaw, pitch: pose.pitch, speed: mech.speed, heading: mech.heading };
    const rate = (v: number) => (dt > 0 ? v / dt : 0);
    const turn = rate(wrapAngle(mech.heading - old.heading));
    const lean = this.tilt.step(clamp(turn * mech.speed * 0.0022, -0.05, 0.05), dt);
    const lagX = this.lag.x.step(clamp(rate(wrapAngle(pose.yaw - old.yaw)) * 0.028, -0.05, 0.05), dt);
    const lagY = this.lag.y.step(clamp(rate(pose.pitch - old.pitch) * -0.022 + rate(mech.speed - old.speed) * 0.0012, -0.03, 0.03), dt);
    if (dt > 0) this.viewed = { yaw: pose.yaw, pitch: pose.pitch, speed: mech.speed, heading: mech.heading };
    const joltPitch = this.jolt.pitch.step(0, dt);
    const joltRoll = this.jolt.roll.step(0, dt);
    const push = this.jolt.push.step(0, dt);
    const roll = sway + lean + joltRoll;
    this.camera.position.set(pose.x + jitter() * 0.45, pose.y - beat * 0.32 * stride * weight + jitter() * 0.45, pose.z + jitter() * 0.45);
    this.camera.rotation.set(pose.pitch + joltPitch * 0.35 + jitter() * 0.012, pose.yaw + jitter() * 0.012, roll + jitter() * 0.025, 'YXZ');
    // The cockpit lags behind the view a little, which gives it weight.
    if (mode === 'cockpit') {
      const { head, ct } = unit.sections;
      const left = Math.min((head!.armor + head!.core) / (head!.maxArmor + head!.maxCore), (ct!.armor + ct!.core) / (ct!.maxArmor + ct!.maxCore) + 0.15);
      this.cockpit.update(this.camera, {
        ...state, sway: sway + joltRoll * 0.5, shift: lagX + push * 0.35, bump: beat * 0.014 * stride * weight + lagY - joltPitch * 0.5, jitter: jitter() * 0.025, damage: Math.max(0, 0.8 - left) * 1.1, flash: this.flash,
      }, dt);
    }
    this.flash = Math.max(0, this.flash - dt * 7);

    const goal = this.zoom ? ZOOM : 1;
    if (this.zoomed !== goal) {
      this.zoomed += (goal - this.zoomed) * Math.min(1, dt * 12);
      if (Math.abs(this.zoomed - goal) < 0.01) this.zoomed = goal;
      this.fit();
    }
  }

  private film({ eye, look, fov }: Shot): void {
    this.camera.position.set(eye.x, eye.y, eye.z);
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(look.x, look.y, look.z);
    this.zoomed = FOV / fov;
    this.fit();
  }

  /** Show the dropship at a place, or remove it. */
  setDropship(at: (Vec3 & { tilt: number }) | null, heading = 0, dt = 0): void {
    if (!at) {
      if (this.dropship) this.scene.remove(this.dropship.root);
      return;
    }
    this.dropship ??= new Dropship();
    this.scene.add(this.dropship.root);
    this.dropship.root.position.set(at.x, at.y, at.z);
    this.dropship.root.rotation.set(at.tilt, heading, 0, 'YXZ');
    if (dt <= 0) return;
    for (const n of this.dropship.nozzles()) this.effects.thrust(n, 1.5);
    const ground = this.arena.terrain.height(at.x, at.z);
    if (at.y - ground < 45) this.effects.dustCloud({ x: at.x, y: ground + 0.6, z: at.z }, 2, 3);
  }

  touchdown(at: Vec3): void {
    this.effects.dustCloud(at, 26, 2.6);
    this.kick(0.7);
  }

  /** Position on the screen from 0 to 1, or null behind the camera. */
  project(p: Vec3): { x: number; y: number; distance: number } | null {
    this.point.set(p.x, p.y, p.z);
    const distance = this.point.distanceTo(this.camera.position);
    this.point.applyMatrix4(this.camera.matrixWorldInverse);
    if (this.point.z > -0.5) return null;
    this.point.applyMatrix4(this.camera.projectionMatrix);
    return { x: this.point.x / 2 + 0.5, y: 0.5 - this.point.y / 2, distance };
  }

  /** Compile shaders ahead of the first frame. */
  async prepare(): Promise<void> {
    await this.renderer.compileAsync(this.scene, this.camera);
  }

  dispose(): void {
    this.cockpit.dispose();
    for (const m of this.models.values()) this.scene.remove(m.root);
    dispose(this.scene);
    this.environment.dispose();
    this.sun.shadow.map?.dispose();
  }
}
