import {
  BufferAttribute, DoubleSide, ACESFilmicToneMapping, AdditiveBlending, Color, CylinderGeometry, DirectionalLight, Fog, Group, HalfFloatType, HemisphereLight, Mesh, MeshBasicMaterial, MeshStandardMaterial, PCFShadowMap, PlaneGeometry, PMREMGenerator, PerspectiveCamera, Scene,
  ShaderChunk, Vector2, Vector3, WebGLRenderer, type BufferGeometry, type Material, type Object3D, type Texture, WebGLRenderTarget,
} from 'three';
import { SUPPORT } from '../sim/abilities';
import type { Arena } from '../sim/arena';
import type { Battle, BattleEvent, Projectile } from '../sim/battle';
import { CHASE, cameraPose, type CameraMode } from '../sim/camera';
import { CHASSIS, CHASSIS_IDS, VEHICLES } from '../sim/chassis';
import { defaultLoadout, type Loadout } from '../sim/loadout';
import { Headlight } from './Headlight';
import type { MechState } from '../sim/mech';
import type { MissionDef } from '../sim/missions';
import { smoothstep } from '../sim/terrain';
import { alive, type Unit } from '../sim/unit';
import { clamp, distance2d, towards, wrapAngle, type Vec2, type Vec3 } from '../sim/vec';
import { BIOMES, type BiomeLook } from './biomes';
import { Buildings } from './Buildings';
import { Machines } from './Machines';
import { Rigs } from './Rigs';
import type { Filter, Vision } from './Filter';
import { Cockpit } from './Cockpit';
import { MONITORS, type MonitorId } from './layouts';
import type { Shape } from './silhouette';
import { limp, type Craft, type Shot } from './cinema';
import { Dropship } from './Dropship';
import { Effects } from './Effects';
import { Extras } from './Extras';
import { buildGround, scorch } from './Ground';
import { BOSS_PAINT, ENEMY_PAINT, PAINTS, STEAM_PAINT } from './mechShapes';
import { Mills } from './Mills';
import { Interior } from './Interior';
import { Scenery } from './Scenery';
import { ShapeBuilder } from './shapes';
import { Sky } from './Sky';
import { armorSurface, cloudTexture, groundSurfaces, spriteTexture } from './textures';
import { WATER } from '../sim/streets';
import { Troops } from './Troops';
import { Marks } from './Marks';
import { FIELD } from '../sim/minefield';
import { Spring, UnitModel, dip, glowWarm, setAir } from './UnitModel';

/** What the pilot's place shows besides the world. */
export interface CockpitState {
  throttle: number;
  turn: number;
  pitch: number;
  hot: boolean;
  /** Missiles are on their way to the player. */
  missiles: boolean;
  /** Instruments fade in from 0 to 1. */
  power: number;
  /** Seconds since the power came on after the drop, negative before that; null once the mech is awake. */
  waking: number | null;
}

export interface UnitView {
  unit: Unit;
  /** State interpolated between two simulation steps. */
  mech: MechState;
}

/** Vertical field of view in degrees. */
const FOV = 54;
/** Magnification of the window in the middle of the screen, and its place as fractions of the screen. */
/** Magnifications of the sniper mode; the first step is off. */
export const ZOOMS = [0, 4, 8] as const;
const lensFov = (zoom: number) => (360 / Math.PI) * Math.atan((Math.tan((FOV * Math.PI) / 360) * LENS.h) / zoom);
/** How much farther night vision and the thermal view see through the haze. */
const VISION_RANGE = 2.2;
export const LENS = { x: 0.31, y: 0.31, w: 0.38, h: 0.38 } as const;
const size = new Vector2();
/** Where the light comes from under the ground */
const OVERHEAD = new Vector3(0.22, 1, 0.16).normalize();
const towardsValue = (v: number, goal: number, step: number) => (v < goal ? Math.min(goal, v + step) : Math.max(goal, v - step));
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

// Lights of explosions and the headlight cost nothing where they do not shine.
for (const info of ['getPointLightInfo', 'getSpotLightInfo']) {
  ShaderChunk.lights_fragment_begin = ShaderChunk.lights_fragment_begin.replace(
    new RegExp(`(${info}\\([^;]*;[\\s\\S]*?)(RE_Direct\\([^;]*;)`), '$1if ( directLight.visible ) { $2 }');
}

/** An attack aircraft; its shape is shared by all of them. */
let planeShape: BufferGeometry | null = null;
function plane(): Group {
  planeShape ??= new ShapeBuilder(0.8)
    .box(1.9, 1.7, 13, [0, 0, 0], { color: 0x5a625c, front: [0.35, 0.4] }).box(15, 0.3, 4, [0, 0.1, 1.2], { color: 0x4a524c, front: [0.55, 1] }).box(6, 0.25, 2.2, [0, 0.4, 6], { color: 0x4a524c, front: [0.6, 1] })
    .box(0.25, 3, 2.6, [-1.5, 1.7, 5.6], { color: 0x5a625c, top: [1, 0.5] }).box(0.25, 3, 2.6, [1.5, 1.7, 5.6], { color: 0x5a625c, top: [1, 0.5] }).box(1.1, 0.8, 3, [0, 1.05, -2.6], { color: 0x182028, top: [0.6, 0.6] })
    .axle(0.4, 2.6, [-3.6, -0.5, 0.6], { color: 0x8a5a30 }).axle(0.4, 2.6, [3.6, -0.5, 0.6], { color: 0x8a5a30 }).build();
  const g = new Group();
  const mesh = new Mesh(planeShape, new MeshStandardMaterial({ vertexColors: true, roughness: 0.7, metalness: 0.3 }));
  mesh.castShadow = true;
  mesh.userData.shared = true;
  g.add(mesh);
  return g;
}

/** The battlefield as the player sees it. One instance per battle. */
export class World {
  readonly scene = new Scene();
  private frame = 0;
  readonly camera = new PerspectiveCamera(FOV, 2, 0.4, 1700);
  zoom: (typeof ZOOMS)[number] = 0;
  vision: Vision = 0;
  private readonly lens = new PerspectiveCamera(8, 2, 0.4, 1700);
  /** How far the window is open, 0..1 */
  private open = 0;
  /** Live picture of the target on its monitor in the cockpit */
  private readonly screen = new WebGLRenderTarget(288, 224, { samples: 4, type: HalfFloatType });
  private readonly portrait = new PerspectiveCamera(40, 1, 0.5, 80);
  private readonly parts: { mesh: Mesh; v: Vector3; spin: Vector3; age: number; rest: boolean }[] = [];
  private readonly look: BiomeLook;
  private readonly sky: Sky;
  private readonly sun: DirectionalLight;
  private readonly headlight = new Headlight();
  private readonly air: HemisphereLight;
  private readonly interior: Interior | null;
  /** How far the player is from daylight, 0..1, and how much light the lamps down there give */
  private depth = 0;
  private power = 1;
  /** How far the eyes are under water, 0..1 */
  private sunk = 0;
  private readonly extras: Extras;
  private readonly buildings: Buildings;
  private readonly machines: Machines;
  private readonly rigs: Rigs;
  private readonly mills: Mills;
  private readonly effects: Effects;
  private readonly marks: Marks;
  private readonly scenery: Scenery;
  private readonly ground: Group;
  private readonly troops = new Troops();
  /** Column of light above the goal of the moment */
  private readonly beacon = new Group();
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
  /** The ship from which the player's mech hangs */
  private lean: Craft | null = null;
  private readonly point = new Vector3();
  private readonly tone = new Color();
  private shake = 0;
  private time = 0;
  /** Aircraft that bring support: where they pass, and when they are above the place. */
  private readonly planes: { mesh: Group; at: Vec3; yaw: number; time: number }[] = [];

  constructor(private readonly renderer: WebGLRenderer, private readonly arena: Arena, mission: MissionDef, { chassis, paint }: Loadout, private readonly filter: Filter, pictures: Record<MonitorId, HTMLCanvasElement>) {
    const look = (this.look = BIOMES[arena.terrain.biome]);
    clouds ??= cloudTexture();
    sprites ??= spriteTexture();
    this.sky = new Sky(look, clouds, renderer);
    const generator = new PMREMGenerator(renderer);
    this.environment = this.sky.environment(generator);
    generator.dispose();
    this.scene.environment = this.environment.texture;
    this.scene.environmentIntensity = look.environment;
    this.scene.fog = new Fog(new Color(look.horizon).lerp(new Color(look.haze), 0.5), look.fogNear, look.fogFar);
    this.air = new HemisphereLight(look.skyLight, look.groundLight, look.ambient);
    this.scene.add(this.air);

    this.sun = new DirectionalLight(look.sun, look.sunPower);
    this.sun.castShadow = true;
    // Drawn anew for every other picture only, which nobody can see but which halves their cost.
    this.sun.shadow.autoUpdate = false;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.normalBias = 0.18;
    this.sun.shadow.bias = -0.0003;
    Object.assign(this.sun.shadow.camera, { left: -95, right: 95, top: 95, bottom: -95, near: 1, far: 420 });
    this.scene.add(this.sun, this.sun.target);

    const surfaces = groundSurfaces(arena.terrain.biome);
    this.buildings = new Buildings(arena, look.night);
    this.machines = new Machines(arena, look.fogFar);
    this.rigs = new Rigs(arena, this.machines.halo);
    this.mills = new Mills(arena);
    this.effects = new Effects(sprites, { near: look.fogNear, far: look.fogFar }, look.dust, arena.woods !== null);
    this.marks = new Marks(arena);
    this.scene.add(this.marks.group);
    this.ground = buildGround(arena.terrain, surfaces);
    this.interior = arena.terrain.works?.rooms.length ? new Interior(arena, armorSurface('plain'), surfaces.rock) : null;
    if (this.interior) this.scene.add(this.interior.group);
    this.scenery = new Scenery(arena, look, surfaces.rock, [mission.start, ...mission.flats]);
    this.cockpit = new Cockpit(chassis, PAINTS[paint]!, look, this.environment.texture, pictures, this.screen.texture);
    // Open at both ends and fading upwards
    const column = new CylinderGeometry(1.6, 1.6, 90, 20, 1, true).translate(0, 45, 0);
    const fade = (g: BufferGeometry, top: number) => g.setAttribute('color', new BufferAttribute(new Float32Array(Array.from({ length: g.getAttribute('position').count }, (_, i) => (g.getAttribute('position').getY(i) > 1 ? top : 1)).flatMap((v) => [v, v * 0.72, v * 0.25])), 3));
    const light = new MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.5, blending: AdditiveBlending, depthWrite: false, side: DoubleSide, fog: false });
    fade(column, 0);
    const ring = new CylinderGeometry(9, 9, 2.4, 40, 1, true).translate(0, 1.2, 0);
    fade(ring, 0);
    this.beacon.add(new Mesh(column, light), new Mesh(ring, light));
    this.beacon.visible = false;
    if (arena.terrain.biome === 'city') {
      // The sea beyond the quay
      const water = new Mesh(new PlaneGeometry(3000, 2600).rotateX(-Math.PI / 2).translate(400, WATER, 0), new MeshStandardMaterial({ color: 0x0a1c28, roughness: 0.12, metalness: 0.6, normalMap: surfaces.soil.normal, normalScale: new Vector2(0.25, 0.25) }));
      water.receiveShadow = true;
      this.scene.add(water);
    }
    this.extras = new Extras(arena, this.effects, (this.scene.fog as Fog).color, this.look.weather === 'rain');
    this.scene.add(this.extras.group);
    this.scene.add(this.troops.group, this.beacon, this.sky.mesh, this.ground, this.buildings.group, this.machines.group, this.rigs.group, this.mills.group, this.scenery.group, this.effects.group, this.headlight.group, this.camera);
  }

  /** Change what there is to draw, to measure what the device can do. */
  burden(trees: number, shadows: boolean, at: Vec2): void {
    this.scenery.thicken(trees, at);
    this.sun.castShadow = shadows;
  }

  resize(aspect: number): void {
    this.camera.aspect = aspect;
    this.fit(FOV);
    this.lens.aspect = (aspect * LENS.w) / LENS.h;
    this.lens.fov = (360 / Math.PI) * Math.atan((Math.tan((FOV * Math.PI) / 360) * LENS.h) / (this.zoom || 4));
    this.lens.updateProjectionMatrix();
  }

  private fit(fov: number): void {
    this.camera.fov = fov;
    this.camera.updateProjectionMatrix();
    this.cockpit.aspect = this.camera.aspect;
  }

  handle(events: readonly BattleEvent[], player: Unit): void {
    this.effects.handle(events);
    for (const e of events) {
      const saw = e.type === 'fire' && e.spec.shot === 'saw';
      if (e.type === 'swing' || saw) {
        const { mech } = e.unit;
        const yaw = mech.heading + mech.torsoYaw;
        const side = e.type === 'swing' ? e.side : Math.sign((e.from.x - mech.x) * Math.cos(yaw) - (e.from.z - mech.z) * Math.sin(yaw));
        this.models.get(e.unit.id)?.swing(side, e.spec);
        if (e.unit === player) this.cockpit.swing(side, e.spec);
      }
      // Mines are shot over from afar. An aircraft comes only with bombs, so the two cannot be mistaken for each other.
      if (e.type === 'support' && e.kind !== 'mines') {
        const mesh = plane();
        this.scene.add(mesh);
        this.planes.push({ mesh, at: e.at, yaw: e.yaw, time: -SUPPORT[e.kind].delay - 0.4 });
      }
      if (e.type === 'impact' && !e.target && !e.tree) this.marks.add(e.at, e.spec, e.building);
      else if (e.type === 'mine') this.marks.add(e.at, null, null, 3.6);
      if (e.type === 'fire') this.models.get(e.unit.id)?.recoil(e.spec, e.from);
      else if (e.type === 'felled') {
        this.scenery.fell(e.tree);
        const { x, y, z } = e.tree;
        if (distance2d(e.tree, this.camera.position) < 260) this.effects.dustCloud({ x, y: y + 3, z }, 7, 1.6);
      } else if (e.type === 'burnt') this.scenery.char(e.tree);
      // The ground turns black in two steps, both of them below the flames.
      else if (e.type === 'ignited' || e.type === 'ashes') scorch(this.ground, this.arena.terrain, e.plot, 14);
      else if (e.type === 'section') this.tear(e.unit, e.section);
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
      if (e.type === 'fire' && e.unit === player && !e.spec.melee) this.flash = Math.max(this.flash, e.spec.type === 'missile' ? 0.3 : e.spec.shot === 'bullet' ? 0.35 : 0.8);
      if (e.type === 'impact' && e.owner === player && e.spec.melee) this.kick(e.spec.shot === 'saw' ? 0.09 : 0.25 + 0.45 * (e.spec.level ?? 1));
      if (e.type === 'pulse') this.kick(0.6);
      if (e.type === 'land' && e.unit === player) this.jolt.pitch.velocity -= Math.min(0.9, e.speed * 0.05);
      if (e.type === 'hook' && e.what === 'tight') {
        // Torn off the ground, with the shoulder first
        this.kick(0.15 + e.force * 0.3);
        this.jolt.pitch.velocity += 1.1 * e.force;
        this.jolt.roll.velocity += 0.7 * e.force;
        this.jolt.push.velocity += 2.4 * e.force;
      } else if (e.type === 'hook' && e.what === 'slam') {
        this.kick(0.45 + e.force * 0.45);
        this.jolt.pitch.velocity -= 0.8 + e.force * 1.3;
        this.jolt.roll.velocity -= 0.6 + e.force * 0.7;
      }
      if (e.type === 'claw' && e.unit === player) this.jolt.pitch.velocity += e.last ? -0.25 : 0.1 + player.chassis.tons * 0.002;
      if (e.type === 'land' && e.unit === player) this.kick(Math.min(0.8, e.speed * 0.035));
      else if (e.type === 'destroyed') this.kick(e.unit === player ? 1 : 22 / (22 + distance2d(e.unit.mech, player.mech)));
      else if (e.type === 'door') this.buildings.slide(e.building);
      else if (e.type === 'moved') this.buildings.carry(e.building);
      else if (e.type === 'topple') this.buildings.topple(e.building, e.yaw);
      else if (e.type === 'thud') this.kick((e.weight * 26) / (26 + distance2d(e.at, player.mech)));
      else if (e.type === 'beast') this.kick((e.what === 'strike' ? 60 : 24) / (50 + distance2d(e.at, player.mech)));
      else if (e.type === 'collapse') {
        this.buildings.collapse(e.building);
        this.machines.collapse(e.building, this.effects);
        this.rigs.collapse(e.building, this.effects);
        this.kick(40 / (40 + distance2d(e.building, player.mech)));
      }
    }
  }

  /** An arm flies off. */
  private tear(unit: Unit, section: string): void {
    const mesh = this.models.get(unit.id)?.severed(section);
    if (!mesh) return;
    const yaw = unit.mech.heading + unit.mech.torsoYaw;
    const side = (section === 'la' ? -1 : 1) * (6 + Math.random() * 5);
    const random = (v: number) => (Math.random() * 2 - 1) * v;
    this.scene.add(mesh);
    this.parts.push({ mesh, v: new Vector3(Math.cos(yaw) * side + random(2), 8 + Math.random() * 5, -Math.sin(yaw) * side + random(2)), spin: new Vector3(random(5), random(3), random(6)), age: 0, rest: false });
    if (this.parts.length > 8) this.drop(this.parts.shift()!.mesh);
  }

  private drop(mesh: Mesh): void {
    this.scene.remove(mesh);
    mesh.geometry.dispose();
  }

  private moveParts(dt: number): void {
    for (const p of this.parts) {
      p.age += dt;
      if (dt > 0 && p.age < 9 && Math.random() < dt * (p.rest ? 5 : 26)) this.effects.burning(p.mesh.position);
      if (p.rest) continue;
      p.v.y -= this.arena.gravity * dt;
      p.mesh.position.addScaledVector(p.v, dt);
      p.mesh.rotation.x += p.spin.x * dt;
      p.mesh.rotation.y += p.spin.y * dt;
      p.mesh.rotation.z += p.spin.z * dt;
      const floor = this.arena.terrain.height(p.mesh.position.x, p.mesh.position.z) + 0.7;
      if (p.mesh.position.y > floor) continue;
      p.mesh.position.y = floor;
      if (p.v.y < -4) this.effects.dustCloud(p.mesh.position, 4, 1);
      p.v.set(p.v.x * 0.45, -p.v.y * 0.3, p.v.z * 0.45);
      p.spin.multiplyScalar(0.4);
      p.rest = p.v.y < 1;
    }
  }

  /** On the plain the enemy's machines run on coal. */
  private get steamy(): boolean {
    return this.arena.terrain.biome === 'plain';
  }

  /** How fast the cable pulls the mech, 0..1 */
  private rush = 0;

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
        const paint = unit.team === 0 ? PAINTS[unit.loadout?.paint ?? 1]! : this.steamy ? STEAM_PAINT : unit.tag === 'boss' ? BOSS_PAINT : ENEMY_PAINT;
        model = new UnitModel(unit.chassis, unit.loadout, paint);
        this.models.set(unit.id, model);
        this.scene.add(model.root);
      }
      // On roofs the feet stay level.
      const onTerrain = Math.abs(ground(mech.x, mech.z) - mech.y) < 1.5;
      if (unit.player) model.limp = state.waking === null ? 0 : limp(state.waking);
      model.update(mech, unit, onTerrain ? ground : null, dt);
      if (unit.player && this.lean) model.root.rotation.set(this.lean.tilt, this.lean.yaw, this.lean.roll, 'YXZ');
      model.shade(distance2d(mech, this.camera.position) < 55);
      model.root.visible = !(unit.player && mode === 'cockpit' && !shot);
    }
    const rush = battle.hook.rush * (dt > 0 ? 1 : 0);
    if (dt > 0) this.rush = Math.abs(rush - this.rush) < 0.004 ? rush : this.rush + (rush - this.rush) * Math.min(1, dt * (rush > this.rush ? 9 : 5));
    this.effects.inside = mode === 'cockpit' && !shot;
    this.effects.units(battle.units, dt);
    if (this.steamy) this.effects.stacks(battle.units, dt);
    this.effects.buildings(this.arena.buildings, dt);
    this.effects.vents(this.arena.terrain.works?.vents ?? [], this.arena.terrain, this.camera.position, dt);
    if (this.arena.woods) this.effects.wildfire(this.arena.woods, this.camera.position, dt);
    this.moveParts(dt);
    this.effects.mines(battle.mines, battle.decoys, battle.player.mech, this.vision !== 2 ? FIELD.bare : this.zoom || battle.precise ? FIELD.scoped : FIELD.thermal, this.vision === 2 ? 9 : 0);
    this.troops.update(battle.infantry, this.camera.position);
    this.guide(battle, shot !== null);
    for (const p of this.planes) {
      p.time += dt;
      const far = p.time * 175;
      p.mesh.position.set(p.at.x - Math.sin(p.yaw) * far, p.at.y + 58 + Math.max(0, p.time) ** 2 * 26, p.at.z - Math.cos(p.yaw) * far);
      p.mesh.rotation.set(Math.max(0, p.time) * 0.28, p.yaw, 0, 'YXZ');
      if (dt > 0) this.effects.thrust(p.mesh.position, 0.6);
      if (p.time > 4) this.scene.remove(p.mesh);
    }
    while (this.planes[0] && this.planes[0].time > 4) this.planes.shift();
    this.effects.update(projectiles, dt);
    this.marks.update(dt);
    this.buildings.update(dt);
    this.machines.update(battle.time, dt, this.renderer.domElement.height * 0.9, this.effects);
    this.rigs.update(dt, this.effects, this.camera.position);
    this.mills.update(dt);
    this.extras.update(battle, this.camera.position, this.scene.fog as Fog, dt, this.vision);

    const player = views.find((v) => v.unit.player)!;
    if (shot) this.film(shot);
    else this.placeCamera(player, mode, state, dt);
    this.open = shot ? 0 : clamp(this.open + (this.zoom ? dt : -dt) * 9, 0, 1);
    this.illuminate(battle.dark, dt);
    this.veil(battle, dt);
    this.moveSun(player.mech);
    // Light is not heat: the thermal view does not show it.
    const { unit } = player;
    this.headlight.update(cameraPose(player.mech, unit.chassis, 'cockpit', this.arena), unit.lamp && !unit.shutdown && alive(unit) && this.vision !== 2, shot !== null || mode === 'chase');
    this.sky.time = this.time;
    const walkers = views.filter(({ unit }) => alive(unit) && !unit.mech.airborne && unit.chassis.speed > 0).map(({ mech, unit }) => ({ x: mech.x, z: mech.z, radius: unit.chassis.radius }));
    for (const { x, z } of this.scenery.trample(walkers, dt)) this.effects.dustCloud({ x, y: this.arena.terrain.height(x, z) + 3, z }, 7, 1.6);
    const { x, z } = this.camera.position;
    const watcher = { x, z, yaw: this.camera.rotation.y, zoom: this.open > 0.05 ? this.zoom || 4 : 0 };
    this.scenery.update(this.time, this.camera.position, this.renderer.domElement.height * 0.9, watcher);
    this.buildings.look(watcher);
    this.show(!shot && mode === 'cockpit', player, mode);
  }

  /** Stand the column of light where the player has to go. */
  private guide(battle: Battle, film: boolean): void {
    const goal = battle.objectives.find((o) => o.state === 'active' && !o.bonus && o.marker)?.marker;
    this.beacon.visible = !!goal && !film && battle.phase === 'fighting' && this.vision === 0;
    if (!goal) return;
    const far = distance2d(goal, battle.player.mech);
    this.beacon.position.set(goal.x, this.arena.terrain.height(goal.x, goal.z), goal.z);
    const [column, ring] = this.beacon.children as [Mesh<BufferGeometry, MeshBasicMaterial>, Mesh];
    // Wider from afar, so that it stays visible
    column.scale.set(1 + far / 260, 1, 1 + far / 260);
    column.material.opacity = clamp((far - 110) / 120, 0, 1) * 0.3 + 0.05;
    ring.scale.setScalar(1 + 0.08 * Math.sin(this.time * 3));
  }

  get zoomed(): boolean {
    return this.open === 1;
  }

  nextZoom(): void {
    this.zoom = ZOOMS[(ZOOMS.indexOf(this.zoom) + 1) % ZOOMS.length]!;
    if (this.zoom) this.lens.fov = lensFov(this.zoom);
  }

  /** Screens of the cockpit that the HUD has painted anew. */
  refresh(ids: Iterable<MonitorId>): void {
    this.cockpit.refresh(ids);
  }

  /** Draw with another camera into a part of the picture; `r` in fractions of the screen. */
  private inset(camera: PerspectiveCamera, r: { x: number; y: number; w: number; h: number }): void {
    const { renderer } = this;
    const target = renderer.getRenderTarget();
    renderer.shadowMap.autoUpdate = false;
    if (target) {
      const [w, h] = [target.width, target.height];
      const at = [Math.round(r.x * w), Math.round((1 - r.y - r.h) * h), Math.round(r.w * w), Math.round(r.h * h)] as const;
      target.viewport.set(...at);
      target.scissor.set(...at);
      target.scissorTest = true;
      renderer.setRenderTarget(target);
      renderer.render(this.scene, camera);
      target.viewport.set(0, 0, w, h);
      target.scissor.set(0, 0, w, h);
      target.scissorTest = false;
      renderer.setRenderTarget(target);
    } else {
      const { x: w, y: h } = renderer.getSize(size);
      const at = [r.x * w, (1 - r.y - r.h) * h, r.w * w, r.h * h] as const;
      renderer.setViewport(...at);
      renderer.setScissor(...at);
      renderer.setScissorTest(true);
      renderer.render(this.scene, camera);
      renderer.setScissorTest(false);
      renderer.setViewport(0, 0, w, h);
    }
    renderer.shadowMap.autoUpdate = true;
  }

  /** Outline of a unit for the instruments */
  shape(u: Unit): Shape | null {
    return this.models.get(u.id)?.shape() ?? null;
  }

  /** Live picture of the target, seen from the player's side: `r` is its place on the left monitor. */
  picture(unit: Unit | null, player: Unit, r: { x: number; y: number; w: number; h: number } | null, inside: boolean): void {
    const model = unit && this.models.get(unit.id);
    this.cockpit.frame(model && inside ? r : null, this.look.night ? 2.6 : 1.15);
    if (!model || !r) return;
    const m = inside ? this.cockpit.cabin.layout.left : MONITORS.left;
    const { x, y, z } = model.root.position;
    const middle = { x, y: y + unit.chassis.height * 0.5, z };
    const { dir } = towards(middle, { x: player.mech.x, y: middle.y, z: player.mech.z });
    const distance = Math.max(unit.chassis.height, unit.chassis.radius * 2.6) * 1.75;
    const c = this.portrait;
    c.aspect = (r.w * m.w * this.camera.aspect) / (r.h * m.h);
    c.position.set(x + dir.x * distance, middle.y + distance * 0.2, z + dir.z * distance);
    c.lookAt(middle.x, middle.y, middle.z);
    c.near = distance * 0.3;
    c.far = distance * 2.2;
    c.updateProjectionMatrix();
    const mine = this.models.get(player.id);
    const seen = mine?.root.visible ?? false;
    if (mine) mine.root.visible = false;
    this.renderer.toneMappingExposure = this.look.exposure * (this.look.night ? 2.6 : 1.15);
    if (inside) {
      this.renderer.shadowMap.autoUpdate = false;
      this.renderer.setRenderTarget(this.screen);
      this.renderer.render(this.scene, c);
      this.renderer.setRenderTarget(null);
      this.renderer.shadowMap.autoUpdate = true;
    } else this.inset(c, { x: m.x + r.x * m.w, y: m.y + r.y * m.h, w: r.w * m.w, h: r.h * m.h });
    if (mine) mine.root.visible = seen;
  }

  private show(inside: boolean, player: UnitView, mode: CameraMode): void {
    if (this.frame++ % 2 === 0) this.sun.shadow.needsUpdate = true;
    this.renderer.toneMapping = ACESFilmicToneMapping;
    // Night vision follows the light that there really is: a hall without power is darker than any night.
    const blend = (day: number, night: number, buried: number, lamps = day) => {
      const open = this.look.night ? night : day;
      return open + (lamps + (buried - lamps) * (1 - this.power) - open) * this.depth;
    };
    this.renderer.toneMappingExposure = this.look.exposure * [1, blend(0.75, 3.6, 11, 2.2), blend(0.3, 1.5, 0.3)][this.vision]!;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;
    this.filter.vision = this.vision;
    this.filter.painted = this.look.painted ? { camera: this.camera, exposure: this.renderer.toneMappingExposure, lens: this.open > 0.05 ? [LENS.x, 0.5 - (LENS.h * this.open) / 2, LENS.x + LENS.w, 0.5 + (LENS.h * this.open) / 2] : null } : null;
    // Machines and people stand out from the ground, in night vision a little and in the thermal view a lot.
    glowWarm([0, blend(0.25, 0.16, 0.05, 0.12), blend(4, 1.6, 4)][this.vision]!);
    this.troops.warm([0, blend(0.3, 0.2, 0.06, 0.15), blend(3.4, 1.4, 3.4)][this.vision]!);
    const fog = this.scene.fog as Fog;
    const air = { near: fog.near, far: fog.far, color: fog.color.clone() };
    setAir(air.color, performance.now() / 1000 % 1000, this.vision === 2 ? 1 : 0);
    if (this.vision) {
      fog.near *= VISION_RANGE;
      fog.far *= VISION_RANGE;
      // Bright haze would hide what is behind it.
      if (this.vision === 1) fog.color.multiplyScalar(0.6);
    }
    // Light is not heat: in the thermal view windows and lamps stay dark and only machines and fire stand out.
    const lamps = this.vision === 2 ? [...this.buildings.lights, ...this.scenery.lights, ...(this.interior?.lights ?? [])] : [];
    const lit = lamps.map((l) => l.clone());
    for (const l of lamps) l.multiplyScalar(0.03);
    this.filter.through(this.renderer, () => {
      if (inside) {
        this.cockpit.mask(this.renderer);
        this.renderer.autoClear = false;
      }
      this.renderer.render(this.scene, this.camera);
      this.renderer.autoClear = true;
      if (this.open <= 0.05) return;
      this.lens.position.copy(this.camera.position);
      this.lens.quaternion.copy(this.camera.quaternion);
      // The player's own mech is not in the magnified picture.
      this.lens.near = mode === 'chase' ? player.unit.chassis.height * CHASE + 6 : 4;
      this.lens.updateProjectionMatrix();
      this.lens.updateMatrixWorld();
      const h = LENS.h * this.open;
      const { aspect } = this.lens;
      this.lens.setViewOffset(1, 1, 0, (1 - this.open) / 2, 1, this.open);
      this.lens.aspect = aspect;
      this.lens.updateProjectionMatrix();
      this.inset(this.lens, { ...LENS, y: 0.5 - h / 2, h });
      this.lens.clearViewOffset();
    }, inside ? () => {
      this.renderer.toneMappingExposure = this.look.exposure;
      this.cockpit.render(this.renderer);
    } : undefined, inside ? () => this.cockpit.instruments(this.renderer) : undefined);
    glowWarm(0);
    fog.near = air.near;
    fog.far = air.far;
    fog.color.copy(air.color);
    lamps.forEach((l, i) => l.copy(lit[i]!));
  }

  /** Under the ground the sun becomes the light of the lamps, and without power there is hardly any. */
  private illuminate(dark: boolean, dt: number): void {
    const { terrain } = this.arena;
    if (!this.interior || !terrain.works) return;
    const { x, y, z } = this.camera.position;
    const roofed = terrain.indoors(x, z, y);
    const goal = roofed ? smoothstep(0, 1, clamp((terrain.works.mouth + 7 - y) / 24, 0, 1)) : 0;
    // Eyes need a moment, but a cut to another place does not.
    this.depth = Math.abs(goal - this.depth) > 0.6 ? goal : towardsValue(this.depth, goal, dt * 1.4);
    this.power = towardsValue(this.power, dark ? 0 : 1, dt * (dark ? 2.5 : 1));
    const flicker = dark && this.power > 0 && Math.random() < 0.4 ? 0.2 : 1;
    const lit = this.power * flicker;
    const k = this.depth;
    const { look } = this;
    const mix = (a: number, b: number) => a + (b - a) * k;
    this.sun.intensity = mix(look.sunPower, 0.3 + 1.1 * lit);
    this.sun.color.set(look.sun).lerp(this.tone.set(lit > 0.3 ? 0xd8ecff : 0xff5038), k);
    this.air.intensity = mix(look.ambient, 2 - 0.7 * lit);
    this.air.color.set(look.skyLight).lerp(this.tone.set(lit > 0.3 ? 0xb8cfe0 : 0x8a4038), k);
    this.air.groundColor.set(look.groundLight).lerp(this.tone.set(lit > 0.3 ? 0x54606a : 0x401814), k);
    this.scene.environmentIntensity = mix(look.environment, 0.03 + 0.16 * lit);
    const fog = this.scene.fog as Fog;
    fog.color.set(look.horizon).lerp(this.tone.set(look.haze), 0.5).lerp(this.tone.set(lit > 0.3 ? 0x26323a : 0x070505), k);
    fog.near = mix(look.fogNear, 20 + 60 * lit);
    fog.far = mix(look.fogFar, 150 + 400 * lit);
    this.interior.light(lit, this.time);
    this.buildings.dim(mix(1, 0.12 + 0.88 * lit));
    this.interior.shades = k < 0.5;
    this.scenery.sheltered = roofed;
  }

  /** Storms and water shorten the view. */
  private veil(battle: Battle, dt: number): void {
    const fog = this.scene.fog as Fog;
    if (!this.interior) {
      fog.near = this.look.fogNear;
      fog.far = this.look.fogFar;
      fog.color.set(this.look.horizon).lerp(this.tone.set(this.look.haze), 0.5);
    }
    const w = battle.weather;
    const force = (w?.force ?? 0) * (1 - this.depth);
    if (w && force > 0) {
      fog.near += (w.sight * 0.12 - fog.near) * force;
      fog.far += (w.sight * 1.25 - fog.far) * force;
      fog.color.lerp(this.tone.set(this.look.dust), force * 0.75);
    }
    this.sunk = towardsValue(this.sunk, this.extras.submerged, dt * 5);
    if (this.sunk <= 0) return;
    fog.near += (4 - fog.near) * this.sunk;
    fog.far += (165 - fog.far) * this.sunk;
    fog.color.lerp(this.tone.set(0x0b3a4c), this.sunk);
  }

  private moveSun(at: MechState): void {
    // Snap to the shadow map grid, otherwise shadow edges crawl while walking.
    const grid = 190 / 2048 * 8;
    const x = Math.round(at.x / grid) * grid;
    const z = Math.round(at.z / grid) * grid;
    const y = Math.round(at.y / grid) * grid;
    this.sun.target.position.set(x, y, z);
    this.sun.position.copy(this.look.sunDir).normalize().lerp(OVERHEAD, this.depth).normalize().multiplyScalar(210).add(this.sun.target.position);
  }

  private placeCamera({ unit, mech }: UnitView, mode: CameraMode, state: CockpitState, dt: number): void {
    // While the mech raises its head, the camera behind it stays level, so that the movement can be seen.
    const pose = cameraPose(state.waking !== null && mode === 'chase' ? { ...mech, torsoPitch: 0 } : mech, unit.chassis, mode, this.arena);
    const stride = mech.airborne ? 0 : Math.min(1, Math.abs(mech.speed) / 6);
    const weight = (mode === 'cockpit' ? 0.7 : 0.35) * (0.6 + unit.chassis.tons / 120);
    const beat = dip(mech.cycle);
    const sway = Math.sin(mech.cycle * Math.PI * 2) * 0.009 * stride * weight;

    this.shake = Math.max(this.rush * 0.3, this.shake - dt * 1.9);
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
        ...state, hurt: Object.values(unit.sections).some((p) => p.maxArmor > 0 && p.armor <= 0), sway: sway + joltRoll * 0.5, shift: lagX + push * 0.35, bump: beat * 0.014 * stride * weight + lagY - joltPitch * 0.5, jitter: jitter() * 0.025, damage: Math.max(0, 0.8 - left) * 1.1, flash: this.flash,
      }, dt);
    }
    this.flash = Math.max(0, this.flash - dt * 7);
    // The view opens up while the cable carries the mech off.
    const fov = FOV + this.rush * 11;
    if (this.camera.fov !== fov) this.fit(fov);
  }

  private film({ eye, look, fov }: Shot): void {
    this.camera.position.set(eye.x, eye.y, eye.z);
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(look.x, look.y, look.z);
    this.fit(fov);
  }

  /** Whether the dropship is in the picture */
  get flying(): boolean {
    return this.dropship?.root.parent != null;
  }

  /** Show the dropship at a place, or remove it. */
  setDropship(at: Craft | null, dt = 0, held = false): void {
    this.lean = at && held ? at : null;
    if (!at) {
      if (this.dropship) this.scene.remove(this.dropship.root);
      return;
    }
    this.dropship ??= new Dropship();
    this.scene.add(this.dropship.root);
    this.dropship.pose(at);
    if (dt <= 0) return;
    for (const n of this.dropship.nozzles()) this.effects.exhaust(n.at, n.dir, 1.5);
    const ground = this.arena.terrain.height(at.x, at.z);
    const near = 1 - (at.y - ground) / 48;
    if (near <= 0) return;
    // Its engines blow the dust away in a ring.
    this.effects.dustCloud({ x: at.x, y: ground + 0.6, z: at.z }, 2, 3);
    const a = this.time * 7;
    const r = 13 + (this.time * 31) % 16;
    this.effects.dustCloud({ x: at.x + Math.sin(a) * r, y: ground + 0.8, z: at.z + Math.cos(a) * r }, near > 0.35 ? 2 : 1, 2.6);
  }

  /** The reactor starts, or a heavy part locks. */
  shudder(strength: number): void {
    this.kick(strength);
  }

  touchdown(at: Vec3): void {
    this.effects.dustCloud(at, 26, 2.6);
    this.kick(0.7);
  }

  /** Position on the screen from 0 to 1, or null behind the camera. `lens` looks through the zoom window. */
  project(p: Vec3, lens = false): { x: number; y: number; distance: number } | null {
    const camera = lens ? this.lens : this.camera;
    this.point.set(p.x, p.y, p.z);
    const distance = this.point.distanceTo(camera.position);
    this.point.applyMatrix4(camera.matrixWorldInverse);
    if (this.point.z > -0.5) return null;
    this.point.applyMatrix4(camera.projectionMatrix);
    const [x, y] = [this.point.x / 2 + 0.5, 0.5 - this.point.y / 2];
    return lens ? { x: LENS.x + x * LENS.w, y: LENS.y + y * LENS.h, distance } : { x, y, distance };
  }

  /** Compile shaders ahead of the first frame. */
  async prepare(player: UnitView): Promise<void> {
    // Draw every kind of machine once, otherwise the picture stalls when the first of a kind appears in the battle.
    const models = [this.steamy ? STEAM_PAINT : ENEMY_PAINT, PAINTS[1]!].flatMap((paint) => [
      ...CHASSIS_IDS.map((id) => new UnitModel(CHASSIS[id], defaultLoadout(id), paint)), ...Object.values(VEHICLES).map((c) => new UnitModel(c, null, paint)),
    ]);
    for (const { root } of models) {
      root.position.set(player.mech.x, player.mech.y, player.mech.z);
      root.traverse((o) => (o.frustumCulled = false));
      this.scene.add(root);
    }
    await this.renderer.compileAsync(this.scene, this.camera);
    this.moveSun(player.mech);
    this.show(false, player, 'cockpit');
    for (const { root } of models) this.scene.remove(root);
  }

  dispose(): void {
    this.filter.painted = null;
    this.cockpit.dispose();
    for (const p of this.parts) this.drop(p.mesh);
    for (const m of this.models.values()) this.scene.remove(m.root);
    dispose(this.scene);
    this.environment.dispose();
    this.sky.dispose();
    this.screen.dispose();
    this.sun.shadow.map?.dispose();
  }
}
