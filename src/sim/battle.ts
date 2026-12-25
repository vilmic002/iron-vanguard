import type { Group } from './sets';
import { createAi, velocity } from './ai';
import { Lance } from './lance';
import { useGear } from './squad';
import { lookedAt, standsThere } from './landmark';
import { t } from '../i18n';
import { MAX_SLOPE, covers, type Arena, type Building } from './arena';
import { CHASE, cameraPose, type CameraMode } from './camera';
import { SECTION_NAMES, VEHICLES, type ChassisId, type SectionId, type VehicleId } from './chassis';
import { BARRAGE, BOMBS, BULWARK, DECOY, EMP_RANGE, FLARES, MINES, REPAIR, SMOKE, SPECIALS, SPRINT, SUPPORT, SUPPORT_CHARGES, type SupportId } from './abilities';
import { usualSlots, type Slots } from './tools';
import { Contacts, SCAN } from './contacts';
import { Infantry, standing, type Squad } from './infantry';
import { CLOAK_START, DEVICES, SHIELD, type DeviceId, type Loadout } from './loadout';
import { NO_CONTROLS, jumpOf, stepAircraft, stepMech, turnTorso, type MechControls } from './mech';
import {
  alive, centre, cloakReach, cloaked, createMechUnit, createVehicle, hitSection, mountAlive, muzzle, rayUnit, sectionAlive, solid, working,
  type Mount, type Team, type Unit,
} from './unit';
import { LEVELS, levelFor, type Tactics } from './tactics';
import type { Checkpoint } from './checkpoint';
import { ALERT, startle, sting, witness } from './alert';
import { footfall, loudness, radarContact, signature, stateOf, suspect, type Radar, type WatchState } from './stealth';
import { along, bearing, clamp, createRandom, direction, distance2d, towards, type Random, type Vec2, type Vec3, wrapAngle } from './vec';
import { AMMO, AMMO_IDS, loaded, type AmmoId } from './ammo';
import type { Beast } from './beast';
import { CLIMB, climb, gripOf } from './climb';
import type { Choices } from './choices';
import { Crew, type Site } from './crew';
import { Fauna, type AnimalKind } from './fauna';
import { UNVEIL, dive, shelter, stepFoes } from './foes';
import {
  EMBER, VORTEX, charge, freeze, sendPlatform, stepEmbers, stepFloes, stepPlates, stepPlatforms, stepPools, stepRelays, stepVortices, stepWeather, wading,
  type Ember, type Plate, type Platform, type Relay, type Vortex, type Weather,
} from './hazards';
import { Hook } from './hook';
import type { Entry } from './journal';
import { FIELD, FUEL, Minefields, burst, razes, type Mine } from './minefield';
import type { Pool } from './arena';
import { WOODS, type Tree, type WoodsEvent } from './woods';
import { WEAPONS, WEAPON_IDS, strength, type ShotKind, type WeaponId, type WeaponSpec } from './weapons';

export interface Projectile extends Vec3 {
  id: number;
  spec: WeaponSpec;
  weapon: WeaponId;
  owner: Unit;
  dir: Vec3;
  travelled: number;
  /** Target of a guided missile; without one it flies to the aim point. */
  target: Unit | null;
  aim: Vec3 | null;
  /** Path of a mortar round: where it started, how far and how high it goes. */
  lob: { x: number; z: number; length: number; rise: number; height: number } | null;
}

export type BattleEvent =
  | { type: 'step'; unit: Unit }
  | { type: 'land'; unit: Unit; speed: number }
  | { type: 'fire'; weapon: WeaponId; spec: WeaponSpec; unit: Unit; from: Vec3; to: Vec3 }
  | { type: 'impact'; weapon: WeaponId; spec: WeaponSpec; at: Vec3; owner: Unit; target: Unit | null; building: Building | null; section: SectionId | null; breach: boolean; tree?: Tree | null }
  | { type: 'intercept'; at: Vec3; unit: Unit }
  | { type: 'section'; unit: Unit; section: SectionId }
  | { type: 'shutdown' | 'restart' | 'destroyed' | 'flush'; unit: Unit }
  | { type: 'disabled'; unit: Unit; cause: 'pilot' | 'guns' | 'surrender' }
  | { type: 'toppled'; unit: Unit }
  | { type: 'device' | 'deviceOver'; unit: Unit; device: DeviceId }
  | { type: 'absorbed'; unit: Unit }
  | { type: 'collapse'; building: Building }
  | { type: 'door'; building: Building }
  | { type: 'radio'; text: string; from: 'command' | 'wing' }
  | { type: 'order' }
  | { type: 'denied'; text: string }
  | { type: 'notice'; text: string }
  | { type: 'swing'; unit: Unit; weapon: WeaponId; spec: WeaponSpec; side: number }
  | { type: 'special' | 'specialOver' | 'flares' | 'scan' | 'staggered' | 'hologramOver'; unit: Unit }
  | { type: 'marked'; unit: Unit; on: boolean }
  | { type: 'support'; kind: SupportId; at: Vec3; yaw: number }
  | { type: 'mine' | 'decoy'; at: Vec3 }
  | { type: 'pulse'; at: Vec3; radius: number }
  | { type: 'objective' }
  | { type: 'stage'; step: number; steps: number; text: string; how?: string }
  | { type: 'hint'; text: string }
  | { type: 'rifle'; from: Vec3; to: Vec3 }
  | { type: 'fallen'; at: Vec3; count: number; squad: Squad; wiped: boolean; by: Unit }
  | { type: 'silent' | 'lamp'; on: boolean }
  | { type: 'spotted' | 'alarm' }
  | { type: 'warned'; unit: Unit }
  /** Somebody on foot takes aim with a rocket launcher. */
  | { type: 'aiming'; from: Vec3; to: Vec3; at: Unit; first: boolean }
  | { type: 'hook'; at: Vec3; what: 'fire' | 'hit' | 'back' | 'ice' | 'drag' }
  | { type: 'hook'; at: Vec3; what: 'tight' | 'slam'; force: number }
  | { type: 'claw'; unit: Unit; last: boolean }
  | { type: 'moved'; building: Building }
  | { type: 'topple'; building: Building; yaw: number }
  | { type: 'thud'; at: Vec3; weight: number }
  | { type: 'plate'; building: Building; down: boolean }
  | { type: 'wild'; kind: AnimalKind; at: Vec3 }
  | { type: 'beast'; at: Vec3; what: 'warn' | 'strike'; kind: 'sand' | 'deep' }
  | { type: 'vortex'; at: Vec3 }
  | { type: 'ammo'; name: string }
  | WoodsEvent
  | { type: 'won' | 'lost' };

type Pull = number | boolean;
export interface PlayerInput {
  controls: MechControls;
  /** How deep the triggers of weapon groups 1 to 5 are pulled, 0..1; plain buttons are on or off. */
  fire: readonly Pull[];
  flush: boolean;
}
export const NO_INPUT: PlayerInput = { controls: NO_CONTROLS, fire: [false, false, false, false], flush: false };

export interface Objective {
  id: string;
  text: string;
  state: 'active' | 'done' | 'failed';
  /** Optional objectives only add to the pay. */
  bonus?: boolean;
  marker?: Vec2 | null;
  /** Name that stands above the marker */
  label?: string;
  progress?: string;
  /** The main goal of the moment: which one it is, of how many. */
  step?: number;
  steps?: number;
  /** What to do, in a few words, for the display and the mission log */
  how?: string;
  /** When it began and ended, in seconds of the battle */
  from: number;
  to: number | null;
}

/** What a mission does during a battle. */
export interface MissionScript {
  start(battle: Battle): void;
  update(battle: Battle, dt: number): void;
  /** Go on from a place that was reached in an earlier attempt */
  resume?(battle: Battle, from: Checkpoint): void;
}

/** A control panel: it works while its console stands and the power is on. */
export interface Panel {
  console: Building;
  /** Tag of the doors that it moves; 'service' repairs the mech instead, once */
  door: string;
  /** Seconds the player has stood there; negative until he has gone away again */
  held: number;
  /** The player has been told about it, so the display shows it from anywhere */
  known?: boolean;
}
/** How near one has to stand, and for how long */
export const PANEL = { reach: 13, time: 1.4, repair: 120 } as const;

export interface BattleOptions {
  arena: Arena;
  loadout: Loadout;
  start: Vec2;
  heading: number;
  /** Go on from there instead of the beginning */
  from?: Checkpoint;
  script: MissionScript;
  /** Damage multiplier of enemy weapons. */
  enemyPower: number;
  seed: number;
  /** Aim assist for the player: 0 off, 1 light, 2 strong. */
  assist?: number;
  /** How clever the enemy is; by default as `enemyPower` suggests. */
  tactics?: Tactics;
  /** What was decided in earlier missions of the campaign */
  past?: Choices;
}

const AIM_RANGE = 1450;
/** Tolerance for aiming; shots get slightly more, so whatever the reticle marks is really hit. */
const AIM_PAD = 0.4;
const HIT_PAD = 0.5;
export const LOCK_CONE = 0.2;
const LOCK_TIME = 1.5;
const LOCK_RANGE = 850;
const RESTART = 0.45;
/** Angle around a target in which the aim assist works. */
const ASSIST_CONE = [0, 0.028, 0.06] as const;
/** Time in which the depth of a trigger is measured before a shot of variable strength */
const MEASURE = 0.11;
/** Enemies walk and turn more slowly than the same mech of the player, so that they can be hit by hand. */
const PACE = { mech: 0.62, tank: 0.8, turret: 1, air: 0.68 } as const;
const LUNGE = { time: 0.32, speed: 34, reach: 14 } as const;
/** A target stays in the same order for the button X for this long. */
const CYCLE = 2.5;
/** Seconds after which a fallen pilot gives up: without anybody to shoot at, and without anything to shoot with */
const GIVE_UP = { alone: 20, unarmed: 3 } as const;
/** Abandoned mechs that stay on the map; beyond that the oldest are cleared away. */
const ABANDONED = 6;
/** Heat that weapons bring to the wood where they hit; fires begin at 1. Flames are counted along their whole way. */
const KINDLING: Partial<Record<ShotKind, number>> = { flame: 0.09, plasma: 0.4, arc: 0.4, mortar: 0.35, rocket: 0.1, guided: 0.07, swarm: 0.05, beam: 0.04, laser: 0.12, rotary: 0.03, prism: 0.05 };
const COOLING: Record<string, number> = { desert: 0.85, arctic: 1.3, city: 1, moon: 0.8, mesa: 1, forest: 1.05, highland: 1.1, volcanic: 0.8, abyss: 1.1, verdigris: 1 };

/** What did some damage: a weapon, or help from above */
export type Source = WeaponId | SupportId;
const SOURCES: readonly Source[] = [...WEAPON_IDS, 'strike', 'mines', 'shells'];
export const sourceName = (id: Source): string => (id in SUPPORT ? SUPPORT[id as SupportId].label : WEAPONS[id as WeaponId].name);
/** Whom the sniper mode follows, and the place on it relative to its middle */
interface Held extends Vec3 {
  unit: Unit;
  /** The sight is still on its way there. */
  seeking: boolean;
  /** Seconds it has been out of sight */
  hidden: number;
}
/** Landing on somebody: damage of the shortest fall, damage per metre up to a height, and the tons that double it */
const STOMP = { least: 6, metre: 2.4, highest: 35, tons: 150 } as const;
/** Following in the sniper mode: the angle in which it takes hold of the target by itself, seconds for which it tries, and seconds for which it waits for somebody who is hidden */
const FOLLOW = { cone: 0.105, seek: 1.2, wait: 2 } as const;

export class Battle {
  readonly arena: Arena;
  readonly player: Unit;
  units: Unit[] = [];
  projectiles: Projectile[] = [];
  /** The power is cut: rooms under the ground lie in the dark. */
  dark = false;
  /** Panels that raise and lower doors when the player's mech stands before them */
  panels: Panel[] = [];
  /** The cable of the player's mech */
  readonly hook = new Hook();
  /** People who go with the player, and where they have something to do */
  crew: Crew | null = null;
  /** The machines that take orders from the player */
  readonly lance = new Lance();
  sites: Site[] = [];
  plates: Plate[] = [];
  relays: Relay[] = [];
  platforms: Platform[] = [];
  weather: Weather | null = null;
  readonly fauna: Fauna;
  beast: Beast | null = null;
  /** What the player's cannons, rockets and mortars are loaded with */
  ammo: AmmoId = 'standard';
  floes: { building: Building; left: number; pool: Pool }[] = [];
  vortices: Vortex[] = [];
  embers: Ember[] = [];
  objectives: Objective[] = [];
  phase: 'fighting' | 'won' | 'lost' = 'fighting';
  time = 0;
  cameraMode: CameraMode = 'cockpit';
  /** Unit or building under the reticle and the distance to whatever is there. */
  aimed: Unit | null = null;
  aimedBuilding: Building | null = null;
  /** Somebody of one's own side under the reticle, where no enemy is: a machine, or people on foot */
  aimedFriend: Unit | 'squad' | null = null;
  /** Building that the player has marked, and whether that was the last thing chosen */
  structure: Building | null = null;
  pointed = false;
  aimDistance = 0;
  readonly random: Random;
  readonly record = {
    shots: {} as Partial<Record<Source, number>>, hits: {} as Partial<Record<Source, number>>,
    damage: {} as Partial<Record<Source, number>>,
    shutdowns: 0, kills: 0, infantry: 0, damageTaken: 0, wingmenLost: 0,
    /** What destroyed the player's mech */
    fatal: null as { part: string; by: string; weapon: string } | null,
  };
  /** Unit that the aim assist holds on to. */
  assisted: Unit | null = null;
  /** On the test range the player calls single targets to a fight. */
  sparring = false;
  /** Weapon set in use: 0 for close combat, 1 for long range */
  set = 0;
  /** RB switches the sets; without it Y does, and the training teaches that. */
  bumper = true;
  assist: number;
  /** What the player has put on the two free buttons */
  slots: Slots;
  /** Sniper mode: no aim assist, shots go exactly where the player points. */
  precise = false;
  /** Part of the mech under the reticle in sniper mode. */
  aimedPart: SectionId | null = null;
  /** Towers that look for the player. */
  radars: Radar[] = [];
  /** The enemy has to notice the player first, searches for him, and calls for help after a few seconds of fighting. Other missions are balanced for enemies that simply attack whoever comes near. */
  guarded = false;
  /** On the proving ground the player's mech is damaged, but no part of it is ever lost. */
  safe = false;
  /** Seconds left of the alarm, and how often it has been raised. */
  alarm = 0;
  alarms = 0;
  /** From how far away the alarm calls guards; on very large maps the others stay where they are. */
  alarmReach = Infinity;
  /** How far the radio of a guard who has noticed something reaches; a mission can cut it off */
  wordReach: number = ALERT.reach;
  /** What the player's side knows about the enemy */
  readonly contacts = new Contacts();
  readonly infantry = new Infantry();
  /** Sniper mode: follow the target by itself, and keep aiming at the same place on it. */
  tracking = true;
  /** Unit that the sniper mode follows, and the place on it relative to its middle */
  private held: Held | null = null;
  /** Seconds left in which it looks for the target by itself, and whether it was following a moment ago */
  private seek = 0;
  private following = false;
  private busyArms = 0;
  /** Seconds that a mech which cannot climb has pushed against a wall; above 1 it has been told */
  shoved = 0;
  /** Whether the player's mech takes hold of walls and steep slopes by itself; an automatic pilot would only lose its way up there. */
  climbing = true;
  /** Built-in abilities of the player: flares left, readiness 0..1 of scan and special, seconds the special still works. */
  readonly kit = { flares: FLARES.count as number, flareTimer: 0, flaring: 0, scan: 1, special: 1, working: 0, support: SUPPORT_CHARGES.count as number, supportTimer: 0 };
  /** Mines on the ground; they wait until an enemy comes near. */
  mines: Mine[] = [];
  readonly fields = new Minefields();
  /** Where the mission can go on after a defeat */
  checkpoint: Checkpoint | null = null;
  /** What was decided earlier in the campaign, and what this mission adds to it */
  readonly past: Choices;
  readonly decided: Choices = {};
  /** Everything that was said, for the mission log */
  readonly journal: Entry[] = [];
  /** Boxes that make a noise: where each is, and where it was thrown from and to */
  decoys: { x: number; y: number; z: number; age: number; from: Vec3; to: Vec3 }[] = [];
  /** Bombs and mines on their way: when and where each of them falls */
  private drops: { kind: SupportId; at: Vec2; time: number }[] = [];
  private barrage: { target: Unit | null; at: Vec3; shells: number; timer: number } | null = null;
  /** Order of the targets for the button X */
  private cycle: { list: Unit[]; index: number; until: number } = { list: [], index: 0, until: 0 };
  /** For each weapon group: seconds the trigger has been held, and how deep at most in the beginning */
  private readonly pulls = [0, 1, 2, 3].map(() => ({ time: 0, peak: 0 }));
  private seen = false;
  private events: BattleEvent[] = [];
  private nextId = 1;
  private readonly script: MissionScript;
  readonly enemyPower: number;
  /** How clever the machines of each side are */
  readonly tactics: [own: Tactics, enemy: Tactics];
  private readonly coolingFactor: number;

  constructor(o: BattleOptions) {
    this.arena = o.arena;
    this.script = o.script;
    this.enemyPower = o.enemyPower;
    this.tactics = [LEVELS.normal, o.tactics ?? levelFor(o.enemyPower)];
    this.assist = o.assist ?? 0;
    this.random = createRandom(o.seed);
    this.past = o.past ?? {};
    this.coolingFactor = COOLING[o.arena.terrain.biome]!;
    this.player = createMechUnit(this.nextId++, 0, o.loadout, o.arena, o.start, o.heading, this.coolingFactor);
    this.player.player = true;
    if (this.player.modules.includes('flares')) this.kit.flares = FLARES.pack;
    this.units.push(this.player);
    this.slots = usualSlots(this.player);
    this.fauna = new Fauna(this);
    this.script.start(this);
    if (o.from) this.script.resume?.(this, o.from);
    this.checkpoint = o.from ?? null;
  }

  // ---- Used by missions -------------------------------------------------------------------

  addMech(team: Team, loadout: Loadout, at: Vec2, options: { skill?: number; tag?: string; name?: string; sight?: number } = {}): Unit {
    const p = this.freeSpot(at);
    const heading = Math.atan2(p.x - this.player.mech.x, p.z - this.player.mech.z);
    const u = createMechUnit(this.nextId++, team, loadout, this.arena, p, heading, this.coolingFactor);
    u.ai = createAi(this.random, options.skill, options.sight);
    return this.enlist(u, team, options);
  }

  addVehicle(team: Team, kind: VehicleId, at: Vec2, options: { tag?: string; name?: string; sight?: number } = {}): Unit {
    const p = VEHICLES[kind].kind === 'turret' ? at : this.freeSpot(at);
    const u = createVehicle(this.nextId++, team, kind, this.arena, p, 0);
    u.ai = createAi(this.random, 0.35, options.sight ?? (VEHICLES[kind].kind === 'turret' ? 480 : 400));
    return this.enlist(u, team, options);
  }

  private enlist(u: Unit, team: Team, o: { tag?: string; name?: string }): Unit {
    u.power = team === 1 ? this.enemyPower : 0.75;
    if (u.chassis.id === 'apc') u.cargo = true;
    u.tag = o.tag ?? '';
    if (o.name) u.name = o.name;
    // Enemies return to their place when they lose sight of everyone.
    if (team === 1) {
      u.ai!.post = { x: u.mech.x, z: u.mech.z };
      u.mobility.maxSpeed *= PACE[u.chassis.kind];
    }
    this.units.push(u);
    return u;
  }

  /** Engineers who go with the player. They start on board. */
  addCrew(size = 6): Crew {
    const { mech } = this.player;
    this.crew = new Crew(this.addSquad(0, mech, { tag: 'crew', size }));
    this.crew.squad.aboard = true;
    return this.crew;
  }

  addSite(id: string, name: string, at: Vec2, time: number, open = true): Site {
    const s: Site = { id, name, x: at.x, z: at.z, time, worked: 0, done: false, open };
    this.sites.push(s);
    return s;
  }

  site(id: string): Site {
    return this.sites.find((s) => s.id === id)!;
  }

  /** Next kind of ammunition */
  reload(): void {
    this.ammo = AMMO_IDS[(AMMO_IDS.indexOf(this.ammo) + 1) % AMMO_IDS.length]!;
    this.events.push({ type: 'ammo', name: AMMO[this.ammo].name });
  }

  /** Damage that no weapon mount has done. */
  hurt(u: Unit, section: SectionId, damage: number, by: Unit): void {
    if (this.phase !== 'fighting' || !alive(u)) return;
    const whole = u.sections[section] && sectionAlive(u, section) ? section : 'ct';
    if (u.player) this.record.damageTaken += damage;
    this.damageUnit(u, whole, damage, by);
  }

  /** Damage that goes on all the time, mostly to the legs. */
  scorch(u: Unit, damage: number, section?: SectionId, by: Unit = this.player): void {
    const at = section ?? (u.chassis.kind === 'mech' && sectionAlive(u, 'll') && (this.time % 1 < 0.5 || !sectionAlive(u, 'rl')) ? 'll' : sectionAlive(u, 'rl') ? 'rl' : 'ct');
    this.hurt(u, at, damage, by);
  }

  /** An explosion that comes from nobody's gun. */
  explode(weapon: WeaponId, spec: WeaponSpec, at: Vec3, owner: Unit): void {
    this.impact(weapon, spec, at, owner, null, null);
  }

  addSquad(team: Team, at: Vec2, options: { route?: Vec2[]; tag?: string; size?: number } = {}): Squad {
    return this.infantry.add(this, team, this.freeSpot(at, 4), options);
  }

  newId(): number {
    return this.nextId++;
  }

  report(e: BattleEvent): void {
    this.events.push(e);
  }

  /** A projectile that no weapon mount has fired. */
  launch(spec: WeaponSpec, weapon: WeaponId, owner: Unit, from: Vec3, dir: Vec3): void {
    this.projectiles.push({ ...from, id: this.nextId++, spec, weapon, owner, dir, travelled: 0, target: null, aim: null, lob: null });
  }

  /** Small arms: they do next to nothing to armour. */
  graze(u: Unit, damage: number, by: Unit): void {
    if (u.chassis.kind === 'mech') damage *= 0.25;
    this.damageUnit(u, u.chassis.kind === 'mech' && u.fallen === null ? (this.random() < 0.5 ? 'll' : 'rl') : 'ct', damage * by.power, by);
  }

  /** Nearest place that is not taken by a building, a cliff or another unit. */
  private freeSpot(at: Vec2, room = 6): Vec2 {
    for (let r = 0; r < 90; r += 6) {
      for (let a = 0; a < 6.28; a += r === 0 ? 7 : 0.7) {
        const p = { x: at.x + Math.cos(a) * r, z: at.z + Math.sin(a) * r };
        const y = this.arena.terrain.height(p.x, p.z);
        if (!this.arena.inside(p.x, p.z) || this.arena.obstacle(p.x, p.z, y, room)) continue;
        if (this.units.some((u) => distance2d(u.mech, p) < 11)) continue;
        if ([0, 1.57, 3.14, 4.71].some((h) => !this.arena.walkable(p, h, 8, 2))) continue;
        return p;
      }
    }
    return at;
  }

  radio(text: string, from: 'command' | 'wing' = 'command'): void {
    this.journal.push({ at: this.time, text, from });
    this.events.push({ type: 'radio', text, from });
  }

  objective(id: string): Objective {
    return this.objectives.find((o) => o.id === id)!;
  }

  addObjective(o: Omit<Objective, 'state' | 'from' | 'to'>): void {
    this.objectives.push({ ...o, state: 'active', from: this.time, to: null });
    this.events.push({ type: 'objective' });
    if (o.step && o.steps) this.events.push({ type: 'stage', step: o.step, steps: o.steps, text: o.text, how: o.how });
  }

  settle(id: string, state: 'done' | 'failed'): void {
    const o = this.objective(id);
    if (o.state !== 'active') return;
    o.state = state;
    o.to = this.time;
    this.events.push({ type: 'objective' });
  }

  finish(phase: 'won' | 'lost'): void {
    if (this.phase !== 'fighting') return;
    this.phase = phase;
    this.events.push({ type: phase });
  }

  hostiles(tag?: string): Unit[] {
    return this.units.filter((u) => u.team === 1 && alive(u) && (tag === undefined || u.tag === tag));
  }

  get wingmen(): Unit[] {
    return this.allies.filter((u) => u.chassis.kind === 'mech');
  }

  /** Everybody else on the player's side, ordinary machines included. */
  get allies(): Unit[] {
    return this.units.filter((u) => u.team === 0 && !u.player && u.hologram === null && alive(u));
  }

  // ---- Stealth ----------------------------------------------------------------------------

  /** Run the reactor at low power, or at full power again. */
  toggleSilent(): void {
    const { player } = this;
    if (this.phase !== 'fighting' || player.shutdown || !alive(player)) return;
    player.silent = !player.silent;
    this.events.push({ type: 'silent', on: player.silent });
  }

  /** Headlight on or off. It would give a cloaked mech away, so it ends the cloak. */
  toggleLamp(on = !this.player.lamp): void {
    const { player } = this;
    if (!this.ready() || on === player.lamp) return;
    player.lamp = on;
    if (on && working(player, 'cloak')) this.stopDevice(player, 'cloak');
    this.events.push({ type: 'lamp', on });
  }

  /** Whether there is anybody to hide from. */
  get watched(): boolean {
    return this.guarded && this.units.some((u) => u.team === 1 && alive(u) && u.ai !== null && u.ai.sight > 0 && u.ai.sight < 1500);
  }

  /** What the enemy knows about the player. */
  get watch(): { state: WatchState; notice: number; signature: number } {
    let notice = 0;
    let search = 0;
    let spotted = false;
    for (const u of this.units) {
      if (u.team !== 1 || !alive(u) || !u.ai) continue;
      if (u.target?.player) spotted = true;
      notice = Math.max(notice, u.ai.notice);
      search = Math.max(search, u.ai.search);
    }
    for (const r of this.radars) if (!r.building.dead) notice = Math.max(notice, r.notice);
    for (const s of this.infantry.squads) {
      if (s.team !== 1 || !standing(s)) continue;
      notice = Math.max(notice, s.notice);
      if (s.target?.player) spotted = true;
    }
    return { state: this.alarm > 0 ? 'alarm' : stateOf(notice, spotted, search), notice: spotted ? 1 : notice, signature: signature(this.player) };
  }

  /** A noise or an explosion that guards nearby want to look at. */
  disturb(at: Vec2, radius: number, amount: number, patience = 16): void {
    if (!this.guarded) return;
    this.infantry.hear(at, radius, amount);
    for (const u of this.units) {
      if (u.team !== 1 || !alive(u) || !u.ai || u.target || distance2d(u.mech, at) > radius) continue;
      // The place is only roughly known from far away.
      const blur = distance2d(u.mech, at) * 0.12;
      suspect(u.ai, { x: at.x + (this.random() * 2 - 1) * blur, z: at.z + (this.random() * 2 - 1) * blur }, amount, 0.7);
      if (u.ai.search > 0) u.ai.search = Math.max(u.ai.search, patience);
    }
  }

  private raiseAlarm(): void {
    if (this.alarm <= 0) {
      this.alarms++;
      this.events.push({ type: 'alarm' });
    }
    this.alarm = 35;
    for (const u of this.hostiles()) if (u.ai && !u.target && distance2d(u.mech, this.player.mech) < this.alarmReach) suspect(u.ai, this.player.mech, 0.6, 0.7);
  }

  private stepStealth(dt: number): void {
    for (const u of this.units) u.flare = Math.max(0, u.flare - dt / 3);
    for (const r of this.radars) {
      const contact = alive(this.player) && radarContact(r, this.player, this.arena);
      r.notice = clamp(r.notice + (contact ? dt * 0.2 : -dt * 0.15), 0, 1);
      if (r.notice < 1 || !contact) continue;
      r.notice = 0.6;
      this.raiseAlarm();
    }
    const fighting = this.units.some((u) => u.team === 1 && alive(u) && u.target?.player);
    if (fighting && !this.seen && this.watched) this.events.push({ type: 'spotted' });
    this.seen = fighting;
    if (!this.guarded) return;
    if (this.units.some((u) => u.team === 1 && alive(u) && !u.shutdown && u.target !== null && (u.ai?.contact ?? 0) > 5 && (u.ai?.lost ?? 9) < 1)) this.raiseAlarm();
    else if (!fighting) this.alarm = Math.max(0, this.alarm - dt);
  }

  // ---- Player commands --------------------------------------------------------------------

  /** Whether the button for orders is meant for the engineers: they have work or are on foot, or there is nobody else. */
  get crewFirst(): boolean {
    return !!this.crew?.count && (this.crew.wanted(this) || !this.lance.roster(this).length);
  }

  /** The engineers get their next order at once; everybody else is commanded from above. */
  orderNext(): void {
    if (this.crew?.count && this.phase === 'fighting') this.crew.command(this);
  }

  /** Angle between the middle of the screen and a unit. */
  private offAxis(u: Unit): number {
    const pose = cameraPose(this.player.mech, this.player.chassis, this.cameraMode, this.arena);
    const { dir } = towards(pose, centre(u));
    const look = direction(pose.yaw, pose.pitch);
    return Math.acos(clamp(dir.x * look.x + dir.y * look.y + dir.z * look.z, -1, 1));
  }

  /**
   * The enemy under the reticle, else the one nearest to it. Pressed again within a moment it goes on to the next one
   * in an order that stays the same meanwhile: from the middle of the view outwards, then whoever is behind by distance.
   */
  selectTarget(): void {
    const { player } = this;
    this.pointed = false;
    const going = this.time < this.cycle.until;
    if (!going && this.aimed && this.aimed !== player.target) {
      this.contacts.report(this.aimed, true);
      this.setTarget(this.aimed);
      return;
    }
    if (!going) {
      const list = this.contacts.list.map(({ unit: u }) => ({ u, off: this.offAxis(u), far: distance2d(u.mech, player.mech) }))
        .sort((a, b) => (a.off < 0.6 ? a.off : 1 + a.far) - (b.off < 0.6 ? b.off : 1 + b.far)).map((e) => e.u);
      this.cycle = { list, index: list[0] === player.target ? 0 : -1, until: 0 };
    }
    const { list } = this.cycle;
    for (let i = 0; i < list.length; i++) {
      this.cycle.index = (this.cycle.index + 1) % list.length;
      if (this.contacts.get(list[this.cycle.index]!)) break;
    }
    const next = list[this.cycle.index];
    if (!next) {
      this.setTarget(null);
      this.events.push({ type: 'denied', text: 'No enemy in sight.' });
      return;
    }
    this.cycle.until = this.time + CYCLE;
    this.setTarget(next);
  }

  /** Place of the target in the order of the button X, for the display while it is being used. */
  get cycled(): { index: number; count: number } | null {
    return this.time < this.cycle.until ? { index: this.cycle.index + 1, count: this.cycle.list.length } : null;
  }

  /**
   * The enemy in the middle of the view, or right beside it, whatever the present target or its turn in the order of X.
   * Where the reticle lies on a building and on no enemy, that building is marked.
   */
  selectAimed(): void {
    const pose = cameraPose(this.player.mech, this.player.chassis, this.cameraMode, this.arena);
    const cone = this.precise ? 0.04 : 0.14;
    const found = this.hostiles()
      .map((u) => {
        const far = distance2d(u.mech, pose);
        return { u, far, off: Math.max(0, this.offAxis(u) - Math.atan2(u.chassis.radius, far)), clear: this.arena.clear(pose, centre(u)) };
      })
      .filter(({ u, off, clear }) => off < cone && (clear || this.contacts.get(u) !== null))
      // Whoever can be seen comes before those behind a hill, and the front one before those behind it.
      .sort((p, q) => Number(q.clear) - Number(p.clear) || p.off - q.off || p.far - q.far)[0];
    const place = lookedAt(this.arena, pose, direction(pose.yaw, pose.pitch));
    if (place && (!found || (place.exact && !(found.clear && found.off < 0.04)))) {
      this.point(place.building);
      return;
    }
    if (!found) {
      this.events.push({ type: 'denied', text: 'Nobody in the reticle.' });
      return;
    }
    this.cycle.until = 0;
    this.pointed = false;
    this.contacts.report(found.u, true);
    this.setTarget(found.u);
  }

  /** Mark a building, for oneself and for orders; the same one again takes the mark away. */
  private point(building: Building): void {
    const on = !(this.pointed && this.structure === building);
    this.cycle.until = 0;
    this.structure = on ? building : null;
    this.pointed = on;
    if (on) this.setTarget(null);
    this.events.push({ type: 'notice', text: on ? t('{0} marked', t(building.name)) : 'MARK REMOVED' });
  }

  /** Tag the enemy nearest to the reticle for good, or take the tag away again. */
  mark(): void {
    const pose = cameraPose(this.player.mech, this.player.chassis, this.cameraMode, this.arena);
    const cone = this.precise ? 0.03 : 0.09;
    const found = this.aimed ?? this.hostiles()
      .map((u) => ({ u, off: this.offAxis(u) - Math.atan2(u.chassis.radius, distance2d(u.mech, pose)) }))
      .filter(({ u, off }) => off < cone && (this.contacts.get(u) !== null || this.arena.clear(pose, centre(u))))
      .sort((a, b) => a.off - b.off)[0]?.u;
    if (!found) {
      this.events.push({ type: 'denied', text: 'Nobody there to mark.' });
      return;
    }
    const on = !this.contacts.get(found)?.marked;
    this.contacts.mark(found, on);
    this.events.push({ type: 'marked', unit: found, on });
  }

  /** Looking at somebody through the scope for a moment is enough to tag them. */
  private spot(dt: number): void {
    const { aimed } = this;
    if (!this.precise || !aimed || this.spotted.unit !== aimed) this.spotted = { unit: aimed, time: 0 };
    else if ((this.spotted.time += dt) > 0.7 && !this.contacts.get(aimed)?.marked && this.spotted.time - dt <= 0.7) {
      this.contacts.mark(aimed);
      this.events.push({ type: 'marked', unit: aimed, on: true });
    }
  }
  private spotted: { unit: Unit | null; time: number } = { unit: null, time: 0 };

  /** One pulse that finds every enemy around, but guards nearby notice it. */
  scan(): void {
    if (!this.ready()) return;
    if (this.kit.scan < 1) return this.recharging();
    this.kit.scan = 0;
    this.contacts.scanning = SCAN.time;
    this.disturb(this.player.mech, 420, 0.45);
    this.events.push({ type: 'scan', unit: this.player });
  }

  /** Hot decoys: every missile and every lock on the player is lost. */
  flare(): void {
    const { kit } = this;
    if (!this.ready()) return;
    if (kit.flares === 0) return this.recharging();
    kit.flares--;
    kit.flaring = FLARES.time;
    this.events.push({ type: 'flares', unit: this.player });
  }

  /** The ability that only this type of mech has. */
  special(): void {
    const { player, kit } = this;
    if (!this.ready()) return;
    if (kit.special < 1) return this.recharging();
    const id = player.chassis.id as ChassisId;
    if (id === 'kondor') {
      const t = player.target && this.contacts.get(player.target) ? player.target : null;
      this.shell(t ? { ...t.mech } : { ...player.aim }, t);
      return;
    }
    if (id === 'lelek') this.project();
    kit.special = 0;
    kit.working = SPECIALS[id].time;
    this.events.push({ type: 'special', unit: player });
  }

  /** Artillery on a place, or on a unit while it moves. */
  private shell(at: Vec3, target: Unit | null): boolean {
    const { player, kit } = this;
    if (kit.special < 1) this.recharging();
    else if (this.buried()) return false;
    else if (distance2d(at, player.mech) > BARRAGE.range) this.events.push({ type: 'denied', text: 'Too far for the artillery.' });
    else {
      this.barrage = { target, at, shells: BARRAGE.shells, timer: BARRAGE.delay };
      kit.special = 0;
      kit.working = SPECIALS.kondor.time;
      this.events.push({ type: 'special', unit: player });
      return true;
    }
    return false;
  }

  /** Whether this kind of support can be called right now. */
  supportReady(kind: SupportId): boolean {
    return kind === 'shells' ? this.kit.special === 1 : this.kit.support > 0;
  }

  /** Call help from above to a place; bombs fall along the line in direction `yaw`. */
  callSupport(kind: SupportId, place: Vec2, yaw: number): boolean {
    const { kit, player } = this;
    if (!this.ready() || this.buried()) return false;
    const at = { x: place.x, y: this.arena.ground(place.x, place.z, 999), z: place.z };
    if (kind === 'shells') return this.shell(at, null);
    if (kit.support === 0) {
      this.recharging();
      return false;
    }
    if (distance2d(at, player.mech) > SUPPORT_CHARGES.range + 1) return false;
    kit.support--;
    const { delay } = SUPPORT[kind];
    if (kind === 'strike') {
      for (let i = 0; i < BOMBS.count; i++) {
        const along = (i - (BOMBS.count - 1) / 2) * BOMBS.spacing;
        this.drops.push({ kind, at: { x: at.x - Math.sin(yaw) * along, z: at.z - Math.cos(yaw) * along }, time: delay + i * BOMBS.gap });
      }
    } else {
      for (let i = 0; i < MINES.count; i++) {
        const [a, r] = [i * 2.4, MINES.radius * Math.sqrt((i + 0.4) / MINES.count)];
        this.drops.push({ kind, at: { x: at.x + Math.cos(a) * r, z: at.z + Math.sin(a) * r }, time: delay + i * 0.05 });
      }
    }
    this.events.push({ type: 'support', kind, at, yaw });
    return true;
  }

  /** Buildings that bombs or shells would hit there, whoever they belong to, whether each of them would fall, and which share of its strength it would lose. */
  razed(kind: SupportId, at: Vec2, yaw: number): { building: Building; falls: boolean; loss: number }[] {
    if (kind === 'mines') return [];
    const bombs = kind === 'strike'
      ? Array.from({ length: BOMBS.count }, (_, i) => (i - (BOMBS.count - 1) / 2) * BOMBS.spacing).map((k) => ({ x: at.x - Math.sin(yaw) * k, z: at.z - Math.cos(yaw) * k }))
      : Array.from({ length: BARRAGE.shells }, (_, i) => ({ x: at.x + Math.cos(i * 2.4) * BARRAGE.spread * Math.sqrt((i + 0.4) / BARRAGE.shells), z: at.z + Math.sin(i * 2.4) * BARRAGE.spread * Math.sqrt((i + 0.4) / BARRAGE.shells) }));
    const { damage, blast } = kind === 'strike' ? BOMBS : BARRAGE;
    return this.arena.buildings.filter((b) => !b.dead && b.hp < 9000 && distance2d(b, at) < 130)
      .map((building) => ({ building, harm: bombs.reduce((n, p) => n + razes(building, p, kind, damage, blast), 0) }))
      .filter((e) => e.harm > 0).map(({ building, harm }) => ({ building, falls: harm >= building.hp, loss: Math.min(1, harm / building.maxHp) }));
  }

  /** Known enemies that this kind of support would hit there. */
  inSupport(kind: SupportId, at: Vec2, yaw: number): Unit[] {
    const half = kind === 'strike' ? ((BOMBS.count - 1) / 2) * BOMBS.spacing : 0;
    const reach = kind === 'strike' ? BOMBS.blast * 0.75 : kind === 'mines' ? MINES.radius + 2 : BARRAGE.spread + 6;
    return this.contacts.list.filter((c) => {
      if (kind === 'mines' && c.unit.chassis.kind === 'air') return false;
      const [dx, dz] = [c.x - at.x, c.z - at.z];
      const along = clamp(-dx * Math.sin(yaw) - dz * Math.cos(yaw), -half, half);
      return Math.hypot(dx + Math.sin(yaw) * along, dz + Math.cos(yaw) * along) < reach + c.unit.chassis.radius;
    }).map((c) => c.unit);
  }

  private stepSupport(dt: number): void {
    const { kit } = this;
    if (kit.support < SUPPORT_CHARGES.count && (kit.supportTimer += dt) >= SUPPORT_CHARGES.reload) {
      kit.support++;
      kit.supportTimer = 0;
    }
    for (const d of this.drops) {
      d.time -= dt;
      if (d.time > 0) continue;
      const { x, z } = d.at;
      const y = this.arena.ground(x, z, 999);
      this.count(d.kind);
      if (d.kind === 'mines') this.mines.push({ x, y, z, age: 0, team: 0 });
      else this.fall({ x, y, z }, { ...WEAPONS.mortar, damage: BOMBS.damage, blast: BOMBS.blast, source: 'strike' }, 60);
    }
    this.drops = this.drops.filter((d) => d.time > 0);
    this.fields.step(this, dt);
  }

  /** One more bomb, mine or shell, for the report */
  private count(kind: SupportId): void {
    this.record.shots[kind] = (this.record.shots[kind] ?? 0) + 1;
  }

  /** Enemy artillery: a shell that falls from `height` metres. */
  bombard(at: Vec2, owner: Unit, height: number): void {
    this.fall({ ...at, y: this.arena.ground(at.x, at.z, 999) }, { ...WEAPONS.mortar, damage: 11, blast: 12 }, height, owner);
  }

  /** A bomb or a shell that comes down from the sky. */
  private fall(at: Vec3, spec: WeaponSpec, height: number, owner = this.player): void {
    this.projectiles.push({
      ...at, y: at.y + height, id: this.nextId++, spec: { ...spec, speed: 140, range: 600 }, weapon: 'mortar', owner, dir: { x: 0, y: -1, z: 0 }, travelled: 0, target: null, aim: null, lob: null,
    });
  }

  ready(): boolean {
    return this.phase === 'fighting' && !this.player.shutdown && alive(this.player);
  }

  /** Raise or lower the doors with a tag. Nothing is crushed: a door stays open while somebody stands below it. */
  moveDoors(tag: string, open: boolean): boolean {
    const doors = this.arena.buildings.filter((d) => d.tag === tag && !d.dead && d.open !== open);
    if (!doors.length || (!open && doors.some((d) => this.units.some((u) => solid(u) && covers(d, u.mech.x, u.mech.z, u.chassis.radius + 1))))) return false;
    for (const d of doors) {
      d.open = open;
      this.events.push({ type: 'door', building: d });
    }
    this.arena.invalidatePaths();
    return true;
  }

  /** Repair the player's mech at a panel, a little everywhere, the worst parts first. */
  service(p: Panel): void {
    for (let i = 0; i < PANEL.repair; i += 5) this.repair(this.player, 5);
    this.panels = this.panels.filter((x) => x !== p);
    this.events.push({ type: 'notice', text: 'ARMOR REPAIRED' });
  }

  private stepPanels(dt: number): void {
    const { mech } = this.player;
    for (const p of this.panels) {
      if (p.door === 'service' && p.console.dead) {
        this.panels = this.panels.filter((x) => x !== p);
        this.events.push({ type: 'notice', text: 'REPAIR BAY LOST' });
        continue;
      }
      const near = !p.console.dead && !this.player.shutdown && Math.abs(mech.y - p.console.y) < 5 && distance2d(mech, p.console) < PANEL.reach;
      if (near && p.held === 0 && p.door === 'service') this.events.push({ type: 'notice', text: 'REPAIRING' });
      if (!near) p.held = 0;
      else if (p.held >= 0 && (p.held += dt) >= PANEL.time) {
        p.held = -1;
        if (p.door.startsWith('platform')) {
          const platform = this.platforms.find((x) => x.building.tag === p.door);
          if (platform) sendPlatform(this, platform);
          continue;
        }
        if (p.door === 'service') {
          this.service(p);
          continue;
        }
        const door = this.arena.buildings.find((d) => d.tag === p.door && !d.dead);
        if (!door) this.events.push({ type: 'notice', text: 'NOTHING LEFT TO MOVE' });
        else if (this.dark) this.events.push({ type: 'notice', text: 'NO POWER' });
        else {
          const open = !door.open;
          this.events.push({ type: 'notice', text: !this.moveDoors(p.door, open) ? 'DOOR BLOCKED' : open ? 'DOOR OPENS' : 'DOOR CLOSES' });
        }
      }
    }
  }

  /** Nothing from above reaches the player under the ground. */
  buried(): boolean {
    const { x, y, z } = this.player.mech;
    if (!this.arena.terrain.indoors(x, z, y)) return false;
    this.events.push({ type: 'denied', text: 'No support underground.' });
    return true;
  }

  private recharging(): void {
    this.events.push({ type: 'denied', text: 'Still recharging.' });
  }

  /** Send a picture of the player's mech ahead. */
  private project(): void {
    const { mech, loadout } = this.player;
    const u = createMechUnit(this.nextId++, 0, loadout!, this.arena, mech, mech.heading + mech.torsoYaw, this.coolingFactor);
    u.hologram = SPECIALS.lelek.time;
    u.mounts = [];
    u.devices = {};
    u.name = 'Hologram';
    for (const s of Object.values(u.sections)) Object.assign(s, { armor: 0, core: s.maxCore * 0.8 });
    this.units.push(u);
  }

  private stepKit(dt: number): void {
    const { player, kit } = this;
    kit.scan = Math.min(1, kit.scan + dt / SCAN.reload);
    const most = player.modules.includes('flares') ? FLARES.pack : FLARES.count;
    if (kit.flares < most && (kit.flareTimer += dt) >= (most === FLARES.pack ? FLARES.packReload : FLARES.reload)) {
      kit.flares++;
      kit.flareTimer = 0;
    }
    if (kit.flaring > 0) {
      kit.flaring = Math.max(0, kit.flaring - dt);
      this.deflect(player);
    }
    if (kit.working > 0) {
      kit.working = Math.max(0, kit.working - dt);
      if (kit.working === 0) this.events.push({ type: 'specialOver', unit: player });
    } else kit.special = Math.min(1, kit.special + dt / SPECIALS[player.chassis.id as ChassisId].reload);
    this.stepBarrage(dt);
    this.stepSupport(dt);
    this.stepDecoys(dt);
    for (const c of this.arena.clouds) c.left -= dt;
    this.arena.clouds = this.arena.clouds.filter((c) => c.left > 0);
  }

  private stepBarrage(dt: number): void {
    const { barrage } = this;
    if (!barrage) return;
    if (barrage.target && alive(barrage.target)) {
      const v = velocity(barrage.target);
      const { x, y, z } = barrage.target.mech;
      // Where the target will be when a shell lands
      barrage.at = { x: x + v.x * 1.2, y, z: z + v.z * 1.2 };
    }
    barrage.timer -= dt;
    while (barrage.timer <= 0 && barrage.shells > 0) {
      barrage.timer += BARRAGE.gap;
      barrage.shells--;
      const [a, r] = [this.random() * 6.28, Math.sqrt(this.random()) * BARRAGE.spread];
      this.fall({ x: barrage.at.x + Math.cos(a) * r, y: barrage.at.y, z: barrage.at.z + Math.sin(a) * r }, { ...WEAPONS.mortar, damage: BARRAGE.damage, blast: BARRAGE.blast, source: 'shells' }, BARRAGE.height);
      this.count('shells');
    }
    if (barrage.shells === 0) this.barrage = null;
  }

  /** Missiles on their way to a unit lose it, and nobody keeps a lock on it. */
  private deflect(u: Unit): void {
    for (const p of this.projectiles) {
      if (p.target !== u) continue;
      p.target = null;
      p.aim = { x: u.mech.x + (this.random() - 0.5) * 60, y: u.mech.y + 18 + this.random() * 20, z: u.mech.z + (this.random() - 0.5) * 60 };
    }
    for (const other of this.units) if (other.target === u) other.lock = 0;
  }

  /** Use a piece of equipment: most of it works for a while and recharges, the cloak is switched on and off. */
  activate(id: DeviceId | null = this.quick, u: Unit = this.player): void {
    const d = id && u.devices[id];
    if (!d || u.shutdown || !alive(u) || this.phase !== 'fighting') return;
    if (id === 'cloak' && d.active > 0) return this.stopDevice(u, id);
    // The cloak works from a battery that drains and charges slowly, and can be switched at any time.
    if (d.active > 0 || d.charge < (id === 'cloak' ? CLOAK_START : 1)) {
      if (u.player) this.events.push({ type: 'denied', text: 'Equipment is recharging.' });
      return;
    }
    if (id === 'cloak') {
      d.active = d.charge * DEVICES.cloak.time;
      if (u.player) this.toggleLamp(false);
    } else {
      d.charge = 0;
      d.active = DEVICES[id].time;
    }
    if (id === 'shield') {
      u.shield = SHIELD;
      u.heat = Math.min(u.heatCap * 0.98, u.heat + 8);
    } else if (id === 'smoke') this.arena.clouds.push({ x: u.mech.x, z: u.mech.z, radius: SMOKE.radius, left: SMOKE.time });
    else if (id === 'emp') this.shock(u);
    else if (id === 'decoy') this.lure(u);
    this.events.push({ type: 'device', unit: u, device: id });
  }

  /** The equipment on one of the two free buttons, or else the first one that is carried */
  get quick(): DeviceId | null {
    const list = Object.keys(this.player.devices) as DeviceId[];
    return list.find((d) => d === this.slots.y) ?? list.find((d) => d === this.slots.down) ?? list[0] ?? null;
  }

  /** Throw a decoy to the place that is aimed at, or as far as it flies. */
  private lure(u: Unit): void {
    const from = centre(u);
    const { arena } = this;
    const away = Math.max(1, distance2d(from, u.aim));
    const place = (d: number) => ({ x: from.x + ((u.aim.x - from.x) * d) / away, z: from.z + ((u.aim.z - from.z) * d) / away });
    let far = Math.min(away, DECOY.range);
    // In a room it drops before the wall, not on the mountain above.
    const inside = arena.terrain.indoors(from.x, from.z, from.y);
    const buried = ({ x, z }: Vec2) => !arena.terrain.indoors(x, z, from.y) && arena.terrain.surface(x, z) > Math.max(from.y, u.aim.y) + 3;
    while (inside && far > 3 && buried(place(far))) far -= 3;
    const at = place(far);
    this.decoys.push({ ...from, age: 0, from, to: { ...at, y: arena.ground(at.x, at.z, inside || arena.terrain.indoors(at.x, at.z, u.aim.y) ? Math.min(from.y, u.aim.y + 2) : 999) } });
  }

  private stepDecoys(dt: number): void {
    for (const d of this.decoys) {
      const before = d.age - DECOY.flight;
      d.age += dt;
      const k = Math.min(1, d.age / DECOY.flight);
      const mix = (a: number, b: number) => a + (b - a) * k;
      Object.assign(d, { x: mix(d.from.x, d.to.x), y: mix(d.from.y, d.to.y) + 4 * k * (1 - k) * 14, z: mix(d.from.z, d.to.z) });
      const now = d.age - DECOY.flight;
      if (now < 0 || Math.floor(now / DECOY.gap) === Math.floor(before / DECOY.gap)) continue;
      this.disturb(d, DECOY.reach, DECOY.noise);
      this.events.push({ type: 'decoy', at: { x: d.x, y: d.y, z: d.z } });
    }
    this.decoys = this.decoys.filter((d) => d.age < DEVICES.decoy.time);
  }

  /** Every enemy around shuts down, and missiles fall apart. */
  private shock(u: Unit): void {
    const at = centre(u);
    this.events.push({ type: 'pulse', at, radius: EMP_RANGE });
    u.heat = Math.min(u.heatCap * 0.98, u.heat + 10);
    let hit = 0;
    for (const other of this.units) {
      if (other.team === u.team || !alive(other) || distance2d(other.mech, u.mech) > EMP_RANGE) continue;
      hit++;
      other.shocked = true;
      if (other.ai) other.ai.alerted = true;
      other.heat = other.heatCap;
      this.overheat(other);
    }
    this.projectiles = this.projectiles.filter((p) => p.owner.team === u.team || p.spec.type !== 'missile' || towards(p, at).distance > EMP_RANGE);
    if (u.player) this.events.push({ type: 'notice', text: hit ? t('SHOCK PULSE: {0} SHUT DOWN', hit) : t('SHOCK PULSE: NOBODY WITHIN {0} m', EMP_RANGE) });
  }

  /** Drones weld armor back on, always where it is thinnest. */
  repair(u: Unit, amount: number): boolean {
    const worst = Object.values(u.sections).filter((s) => s.core > 0 && s.armor < s.maxArmor * REPAIR.most).sort((a, b) => a.armor / a.maxArmor - b.armor / b.maxArmor)[0];
    if (worst) worst.armor = Math.min(worst.maxArmor * REPAIR.most, worst.armor + amount);
    return worst !== undefined;
  }

  private stopDevice(u: Unit, id: DeviceId): void {
    u.devices[id]!.active = 0;
    this.events.push({ type: 'deviceOver', unit: u, device: id });
  }

  /** Water, smoke and flames show where somebody cloaked stands. */
  private soak(u: Unit, dt: number): void {
    u.flicker = Math.max(0, u.flicker - dt);
    if (!cloaked(u)) u.vanished = null;
    else if (u.vanished) u.vanished.age += dt;
    else u.vanished = { x: u.mech.x, z: u.mech.z, age: 0 };
    if (!working(u, 'cloak')) return;
    const { x, z } = u.mech;
    if (wading(this, u) || this.arena.woods?.flames(x, z) || this.arena.clouds.some((c) => distance2d(c, u.mech) < c.radius)) u.flicker = Math.max(u.flicker, 0.3);
  }

  private stepDevices(u: Unit, dt: number): void {
    for (const id of Object.keys(u.devices) as DeviceId[]) {
      const d = u.devices[id]!;
      if (d.active <= 0) {
        d.charge = Math.min(1, d.charge + dt / DEVICES[id].reload);
        continue;
      }
      // Standing still, the cloak uses less than half of the energy.
      const drain = id === 'cloak' ? 0.4 + 0.6 * Math.min(1, Math.abs(u.mech.speed) / 22) : 1;
      d.active = u.shutdown ? 0 : Math.max(0, d.active - dt * drain);
      if (id === 'cloak' && !u.shutdown) d.charge = d.active / DEVICES.cloak.time;
      if (d.active === 0) this.stopDevice(u, id);
      else if (id === 'repair') this.repair(u, REPAIR.perSecond * dt);
    }
  }

  /** Distance of the nearest guided missile that is flying at the player, or null. */
  get incoming(): number | null {
    let near = Infinity;
    for (const p of this.projectiles) if (p.target === this.player) near = Math.min(near, towards(p, centre(this.player)).distance);
    return near < Infinity ? near : null;
  }

  /** Whether somebody still knows where the cloaked player stands. */
  get tracked(): boolean {
    const { player } = this;
    return (player.devices.cloak?.active ?? 0) > 0 && (this.units.some((u) => u.team === 1 && alive(u) && u.target === player) || this.infantry.of(1).some((q) => q.target === player));
  }

  setTarget(u: Unit | null): void {
    if (u && u !== this.player.target) this.seek = FOLLOW.seek;
    this.player.target = u;
    this.player.lock = 0;
  }

  get radarRange(): number {
    return this.player.modules.includes('radar') ? 900 : 600;
  }

  takeEvents(): BattleEvent[] {
    const events = this.events;
    this.events = [];
    return events;
  }

  // ---- Simulation -------------------------------------------------------------------------

  step(input: PlayerInput, dt: number): void {
    this.time += dt;
    if (this.phase === 'fighting') this.script.update(this, dt);
    for (const u of this.units) {
      if (u.fallen !== null) u.fallen += dt;
      if (u.deadFor !== null) {
        u.deadFor += dt;
        // Wrecks fall to the ground.
        const ground = this.arena.ground(u.mech.x, u.mech.z, u.mech.y);
        if (u.mech.y > ground) {
          u.mech.vy -= this.arena.gravity * dt;
          u.mech.y = Math.max(ground, u.mech.y + u.mech.vy * dt);
        }
        if (u.crashed === null && u.mech.y <= ground) {
          u.crashed = u.deadFor;
          if (u.chassis.kind === 'air') this.events.push({ type: 'thud', at: { x: u.mech.x, y: ground + 0.5, z: u.mech.z }, weight: 0.45 });
        }
        continue;
      }
      if (u.hologram !== null) {
        u.hologram -= dt;
        this.move(u, { ...NO_CONTROLS, throttle: 0.6 }, dt);
        if (u.hologram <= 0) this.vanish(u);
        continue;
      }
      this.cool(u, dt);
      u.stagger = Math.max(0, u.stagger - dt);
      this.soak(u, dt);
      u.lunge = Math.max(0, u.lunge - dt);
      u.mech.crouch = clamp(u.mech.crouch + (u.silent && !u.mech.airborne ? dt : -dt) * 2.5, 0, 1);
      // An order to attack ends with the target.
      if (u.ai?.order === 'attack' && u.ai.leader && !(u.target && alive(u.target))) u.ai.order = 'follow';
      if (u.player) this.stepPlayer(u, input, dt);
      else this.stepAi(u, dt);
      this.stepDevices(u, dt);
      this.updateLock(u, dt);
      this.stepMounts(u, dt);
      if (u.fallen !== null) this.giveUp(u, dt);
    }
    this.separate();
    this.stepWoods(dt);
    this.unload();
    this.infantry.step(this, dt);
    this.stepProjectiles(dt);
    this.stepStealth(dt);
    this.stepKit(dt);
    this.stepPanels(dt);
    this.hook.step(this, dt);
    this.crew?.step(this, dt);
    stepPlates(this);
    stepRelays(this, dt);
    stepPlatforms(this, dt);
    stepPools(this, dt);
    stepFloes(this, dt);
    stepWeather(this, dt);
    stepVortices(this, dt);
    stepEmbers(this, dt);
    stepFoes(this, dt);
    this.fauna.step(this, dt);
    this.beast?.step(this, dt);
    this.contacts.step(this, dt);
    const newest = this.units.filter((u) => u.disabled && u.chassis.kind === 'mech').sort((a, b) => a.deadFor! - b.deadFor!).slice(0, ABANDONED);
    this.units = this.units.filter((u) => u.player || (u.deadFor ?? 0) < 45 || (u.deadFor! < 900 && u.disabled && (u.chassis.kind === 'turret' || newest.includes(u))));
  }

  /** Whether trees or smoke hide the player from every enemy it knows of, who would see it otherwise */
  covered = false;
  private coverTimer = 0;

  /** Living woods: machines knock trees over, fire spreads and heats whoever stands in it. */
  private stepWoods(dt: number): void {
    const { woods } = this.arena;
    if (!woods) return;
    woods.step(dt);
    for (const u of this.units) {
      const m = u.mech;
      if (!alive(u) || u.hologram !== null || u.chassis.kind === 'air') continue;
      if (!m.airborne && Math.abs(m.speed) > 0.5) {
        const size = woods.trample(u);
        if (size > 0) {
          m.speed *= 1 - Math.min(0.4, (size * WOODS.drag) / u.chassis.tons);
          if (u.team === 0) this.disturb(m, 80, 0.15);
        }
      }
      // Above the flames it is not as hot.
      const hot = woods.hot(m.x, m.z) * (m.y - this.arena.terrain.height(m.x, m.z) > 12 ? 0.4 : 1);
      if (hot <= 0) continue;
      // With the reactor off it heats up less, so that it can start again even in the fire.
      u.heat += hot * WOODS.scorch * (u.shutdown ? 0.3 : 1) * dt;
      this.overheat(u);
      if (u.chassis.kind !== 'mech' && this.phase === 'fighting') this.damageUnit(u, 'ct', hot * WOODS.damage * dt, woods.plotAt(m.x, m.z)?.by ?? u);
    }
    this.events.push(...woods.takeEvents());
    this.coverTimer -= dt;
    if (this.coverTimer > 0) return;
    this.coverTimer = 0.3;
    const { player } = this;
    const near = this.contacts.list.filter((c) => distance2d(c.unit.mech, player.mech) < 600).map((c) => ({ ...centre(c.unit), y: c.unit.mech.y + c.unit.chassis.height * 0.85 }));
    this.covered = near.some((eye) => woods.hides(eye, centre(player))) && !near.some((eye) => this.arena.clear(eye, centre(player)));
  }

  /** Carriers let their squad out when they meet somebody or have arrived. */
  private unload(): void {
    for (const u of this.units) {
      if (!u.cargo || !alive(u) || !u.ai) continue;
      const foe = u.target && u.ai.canSee && distance2d(u.mech, u.target.mech) < 170 ? u.target.mech : null;
      const there = !foe && !u.ai.patrol && u.ai.post !== null && distance2d(u.mech, u.ai.post) < 28;
      if (!foe && !there) continue;
      u.cargo = false;
      const back = { x: u.mech.x + Math.sin(u.mech.heading) * 9, z: u.mech.z + Math.cos(u.mech.heading) * 9 };
      this.addSquad(u.team, back, { tag: u.tag, ...(foe && { route: [{ x: (u.mech.x + foe.x) / 2, z: (u.mech.z + foe.z) / 2 }] }) });
    }
  }

  private stepPlayer(u: Unit, input: PlayerInput, dt: number): void {
    const active = this.phase === 'fighting' && !u.shutdown;
    const controls = active ? this.assistControls(u, input.controls) : NO_CONTROLS;
    if (this.held && this.held.hidden === 0 && active) this.keepAim(u, controls, dt);
    else this.move(u, controls, dt);
    // Whoever has not been noticed for a while cannot stay selected.
    if (u.target && (!alive(u.target) || this.unseen(u.target) || (!u.ai && !this.contacts.get(u.target)))) this.setTarget(null);
    if (this.structure && !standsThere(this.structure)) [this.structure, this.pointed] = [null, false];
    this.aimPlayer(dt);
    this.spot(dt);
    if (!u.target && this.aimed) {
      this.contacts.report(this.aimed, true);
      this.setTarget(this.aimed);
    }
    if (this.phase === 'fighting' && input.flush && u.coolant > 0 && u.heat > 0) {
      u.coolant = Math.max(0, u.coolant - dt * 0.3);
      u.heat = Math.max(0, u.heat - dt * 24);
      this.events.push({ type: 'flush', unit: u });
    }
    if (!active) return;
    for (let i = 0; i < this.pulls.length; i++) {
      const depth = Number(input.fire[i] ?? 0);
      const pull = this.pulls[i]!;
      if (depth > 0) {
        pull.time += dt;
        if (pull.time < MEASURE) pull.peak = Math.max(pull.peak, depth);
        else if (pull.time < MEASURE + dt * 1.5) pull.peak = Math.max(pull.peak, depth);
        else pull.peak = depth;
      }
      // A short tap fires as well, with the strength it had.
      const tapped = depth === 0 && pull.time > 0 && pull.time < MEASURE;
      if (depth === 0) pull.time = 0;
      const measured = tapped || pull.time >= MEASURE;
      const peak = pull.peak;
      if (depth === 0) pull.peak = 0;
      if (depth === 0 && !tapped) continue;
      const m = this.mountOn((i + 1) as Group);
      if (!m) continue;
      if (u.mech.cling && (m.slot.section === 'la' || m.slot.section === 'ra')) {
        // Claws in the wall hold no gun.
        if (this.time > this.busyArms) this.events.push({ type: 'denied', text: 'Both arms hold the wall.' });
        this.busyArms = this.time + 0.6;
        continue;
      }
      const { spec } = m;
      if (spec.variable ? !measured : tapped) continue;
      m.level = spec.variable || spec.flow ? strength(spec.variable ? peak : depth) : 1;
      if (m.cooldown <= 0 && mountAlive(u, m)) this.trigger(u, m);
    }
  }

  /** The player's weapon on a button in one of the sets */
  mountOn(button: Group, set = this.set): Mount | null {
    const slot = this.player.loadout!.sets[set]![button];
    return this.player.mounts.find((m) => m.slot.id === slot) ?? null;
  }

  switchSet(): void {
    this.set = 1 - this.set;
  }

  /** Move while the sight stays on the same place of the target; the stick shifts that place. */
  private keepAim(u: Unit, controls: MechControls, dt: number): void {
    const { unit, x, y, z } = this.held!;
    const m = u.mech;
    const { torsoRate, yawLimit, pitchUp, pitchDown } = u.chassis;
    this.move(u, { ...controls, torsoYaw: 0, torsoPitch: 0, centerTorso: false }, dt);
    const c = centre(unit);
    const pose = cameraPose(m, u.chassis, this.cameraMode, this.arena);
    const { dir } = towards(pose, { x: c.x + x, y: c.y + y, z: c.z + z });
    const most = torsoRate * dt * (this.held!.seeking ? 0.6 : 1);
    const yaw = clamp(wrapAngle(Math.atan2(-dir.x, -dir.z) - pose.yaw), -most, most) - controls.torsoYaw * most;
    const pitch = clamp(Math.asin(dir.y) - pose.pitch, -most, most) + controls.torsoPitch * most * 0.6;
    m.torsoYaw = clamp(m.torsoYaw + yaw, -yawLimit, yawLimit);
    m.torsoPitch = clamp(m.torsoPitch + pitch, -pitchDown, pitchUp);
  }

  /** Take hold of whoever is under the sight, or let go of who is not near it any more. */
  private hold(origin: Vec3, dir: Vec3, dt: number): void {
    const old = this.held;
    this.held = null;
    const on = this.precise && this.tracking && alive(this.player);
    if (on && !this.following) this.seek = FOLLOW.seek;
    this.following = on;
    if (!on) return;
    this.seek = Math.max(0, this.seek - dt);
    const seen = (u: Unit) => alive(u) && !this.unseen(u) && this.arena.clear(origin, centre(u));
    const off = (u: Unit) => {
      const to = towards(origin, centre(u)).dir;
      return Math.acos(clamp(to.x * dir.x + to.y * dir.y + to.z * dir.z, -1, 1));
    };
    if (!this.aimed && old && alive(old.unit) && !seen(old.unit)) {
      // Behind a tree or in smoke for a moment
      if (old.hidden + dt < FOLLOW.wait) this.held = { ...old, hidden: old.hidden + dt };
      return;
    }
    const unit = this.aimed ?? old?.unit;
    if (unit && old?.unit === unit && (old.seeking || old.hidden > 0) && off(unit) < FOLLOW.cone * 1.3) {
      const c = centre(unit);
      const goal = towards(origin, { x: c.x + old.x, y: c.y + old.y, z: c.z + old.z }).dir;
      const there = Math.acos(clamp(goal.x * dir.x + goal.y * dir.y + goal.z * dir.z, -1, 1)) < 0.003;
      this.held = { ...old, hidden: 0, seeking: !there };
      if (!there) return;
    }
    if (unit && seen(unit)) {
      const c = centre(unit);
      const at = along(origin, dir, towards(origin, c).distance);
      const [x, y, z] = [at.x - c.x, at.y - c.y, at.z - c.z];
      if (Math.hypot(x, y, z) <= unit.chassis.height * 0.9 + 1) {
        this.held = { unit, x, y, z, seeking: false, hidden: 0 };
        this.seek = 0;
        return;
      }
    }
    this.held = null;
    // Nobody under the sight: the selected enemy will do, if it is near enough.
    const { target } = this.player;
    if (this.seek > 0 && target && seen(target) && off(target) < FOLLOW.cone) this.held = { unit: target, x: 0, y: 0, z: 0, seeking: true, hidden: 0 };
  }

  /** Whether a cloak hides an enemy from the player. */
  unseen(u: Unit): boolean {
    const d = distance2d(u.mech, this.player.mech);
    return cloaked(u) && d > cloakReach(u) && !(this.contacts.scanning > 0 && d < SCAN.range);
  }

  /** Unit that the sniper mode is following. */
  get followed(): Unit | null {
    return this.held && this.held.hidden === 0 ? this.held.unit : null;
  }

  /** Slows the torso down over a target and pulls it gently along. */
  private assistControls(u: Unit, c: MechControls): MechControls {
    const t = this.assisted;
    if (!t) return c;
    const pose = cameraPose(u.mech, u.chassis, this.cameraMode, this.arena);
    const { dir } = towards(pose, centre(t));
    const yawOff = wrapAngle(Math.atan2(-dir.x, -dir.z) - pose.yaw);
    const pitchOff = Math.asin(dir.y) - pose.pitch;
    const slow = this.assist === 2 ? 0.45 : 0.65;
    const pull = this.assist === 2 ? 5 : 2;
    const limit = this.assist === 2 ? 0.3 : 0.12;
    const add = (v: number, off: number) => clamp(v * slow + clamp(off * pull, -limit, limit), -1, 1);
    return { ...c, torsoYaw: add(c.torsoYaw, -yawOff), torsoPitch: add(c.torsoPitch, pitchOff) };
  }

  /** Where to aim to hit a moving unit with a projectile of this speed. */
  leadPoint(from: Vec3, t: Unit, speed: number): Vec3 {
    const c = centre(t);
    if (speed <= 0) return c;
    const v = velocity(t);
    const time = towards(from, c).distance / speed;
    return { x: c.x + v.x * time, y: c.y + v.y * time, z: c.z + v.z * time };
  }

  private stepAi(u: Unit, dt: number): void {
    if (this.phase === 'fighting' && !u.shutdown && u.stagger <= 0 && dive(this, u, dt)) return;
    if (u.shutdown || u.stagger > 0 || this.phase === 'lost') {
      this.move(u, NO_CONTROLS, dt);
      return;
    }
    if (u.team === 0) useGear(this, u);
    const orders = this.lance.think(u, this, dt);
    if (orders.aim) u.aim = orders.aim;
    this.move(u, orders.controls, dt);
    if (orders.fire.length && u.team === 1 && working(u, 'cloak')) {
      // It shows itself before it shoots.
      this.stopDevice(u, 'cloak');
      u.ai!.hold = Math.max(u.ai!.hold, UNVEIL);
      return;
    }
    for (const m of orders.fire) this.trigger(u, m);
  }

  private move(u: Unit, controls: MechControls, dt: number): void {
    const m = u.mech;
    if (u.fallen !== null) u.lunge = 0;
    u.chill = Math.max(0, u.chill - dt * 0.2);
    if (u.player && this.hook.carry(this, controls, dt)) return turnTorso(m, controls, u.chassis, dt);
    if (climb(this, u, controls, dt)) return;
    const wade = this.arena.pools.length ? wading(this, u) : null;
    m.wet = wade !== null && wade.pool.kind === 'water' && wade.deep > u.chassis.height * 0.6;
    const drag = (wade ? 1 - 0.38 * Math.min(1, wade.deep / 6) : 1) * (1 - 0.75 * u.chill) * (u.player ? this.hook.load(u) : 1);
    const before = Math.floor(m.cycle * 2);
    const limping = u.chassis.kind === 'mech' && (!sectionAlive(u, 'll') || !sectionAlive(u, 'rl'));
    const helped = u.player && this.kit.working > 0 ? (u.chassis.id === 'rys' ? SPRINT : u.chassis.id === 'kolos' ? BULWARK.speed : 1) : 1;
    const factor = (limping || u.silent ? 0.45 : 1) * helped * (u.chassis.kind === 'air' ? 1 - 0.75 * u.chill : drag);
    const grip = u.player && this.climbing ? gripOf(u) : null;
    const mobility = factor === 1 && !u.player ? u.mobility : { ...u.mobility, maxSpeed: u.mobility.maxSpeed * factor, claws: grip ? grip.up * (u.silent ? CLIMB.sneak : 1) : 0, jump: u.player && !limping && u.fallen === null ? jumpOf(u.chassis) : 0 };
    if (u.lunge > 0 && !m.airborne) {
      // Straight at the enemy, and not past it
      const foe = this.inReach(u, 22);
      if (!foe || distance2d(foe.mech, m) - foe.chassis.radius - u.chassis.radius < 3 || u.lunge <= dt * 1.5) {
        u.lunge = 0;
        m.speed = Math.min(m.speed, 4 + Math.max(0, controls.throttle) * mobility.maxSpeed);
      } else {
        // Legs and torso both turn towards it.
        m.heading += clamp(wrapAngle(bearing(m, foe.mech) - m.heading), -dt * 3, dt * 3);
        controls = { ...controls, throttle: 1 };
        m.speed = LUNGE.speed;
      }
    }
    if (u.chassis.kind === 'air') {
      stepAircraft(m, controls, mobility, this.arena, dt);
      return;
    }
    const landing = stepMech(m, controls, mobility, this.arena, dt);
    if (landing > 0) this.events.push({ type: 'land', unit: u, speed: landing });
    if (u.player && landing > 6) {
      this.stomp(u, landing);
      // Nobody lands quietly.
      this.disturb(m, 40 + landing * 6 + u.chassis.tons, 0.3);
    }
    if (u.chassis.kind === 'mech' && Math.floor(m.cycle * 2) !== before) {
      this.events.push({ type: 'step', unit: u });
      if (u.team === 0) this.disturb(m, footfall(u), 0.12);
    }
    if (m.thrusting) u.heat += dt * 1.5;
  }

  /** Whoever stands where the player lands has a bad day, the worse the higher the fall, whether it was a jump or a flight. */
  private stomp(u: Unit, speed: number): void {
    const height = speed ** 2 / (2 * this.arena.gravity);
    const damage = (STOMP.least + STOMP.metre * Math.min(STOMP.highest, height)) * (1 + (u.chassis.tons - 20) / STOMP.tons);
    this.infantry.hit(this, u.mech, { ...WEAPONS.mortar, blast: u.chassis.radius + 1.5 + Math.min(4, height * 0.2) }, u);
    for (const o of this.units) {
      if (o.team === u.team || !alive(o) || o.hologram !== null || distance2d(o.mech, u.mech) > o.chassis.radius + u.chassis.radius + 2.5 || Math.abs(o.mech.y - u.mech.y) > o.chassis.height + 3) continue;
      const unaware = this.guarded && o.target === null;
      this.hurt(o, o.chassis.kind === 'mech' ? (this.random() < 0.5 ? 'lt' : 'rt') : 'ct', damage * (unaware ? 2 : 1), u);
      o.stagger = Math.max(o.stagger, 1.8);
      this.events.push({ type: 'staggered', unit: o }, { type: 'notice', text: unaware ? 'DEATH FROM ABOVE' : 'STOMP' });
    }
  }

  private cool(u: Unit, dt: number): void {
    u.heat = Math.max(0, u.heat - u.cooling * (u.shutdown ? 1.5 : u.silent ? 0.5 : 1) * dt);
    if (u.shutdown && u.heat <= u.heatCap * RESTART) {
      u.shutdown = false;
      u.shocked = false;
      this.events.push({ type: 'restart', unit: u });
    }
  }

  /** Find what the centre of the screen points at, so that every weapon converges there. */
  private aimPlayer(dt: number): void {
    const { mech, chassis } = this.player;
    const pose = cameraPose(mech, chassis, this.cameraMode, this.arena);
    const dir = direction(pose.yaw, pose.pitch);
    // Ignore everything between the chase camera and the front of the mech.
    const skip = this.cameraMode === 'chase' ? chassis.height * CHASE + 5 : 3;
    const origin = along(pose, dir, skip);
    const hit = this.arena.ray(origin, dir, AIM_RANGE);
    let distance = hit?.distance ?? AIM_RANGE;
    this.aimed = null;
    // Dust and deep water hide machines from the sight of the player as they hide him from them.
    const dim = this.arena.haze * 1.15;
    this.aimedBuilding = hit?.building ?? null;
    for (const u of this.units) {
      if (u.team === 0 || !solid(u) || this.unseen(u) || (dim < AIM_RANGE && distance2d(u.mech, mech) > dim && !this.contacts.live(u))) continue;
      const t = rayUnit(origin, dir, distance, u, AIM_PAD);
      if (t !== null) {
        distance = t;
        this.aimed = alive(u) ? u : null;
        this.aimedBuilding = null;
      }
    }
    // A trunk is only aimed at where no enemy stands behind it, so that the sight does not jump while walking through a wood.
    const trunk = this.aimed ? null : this.arena.woods?.trunk(origin, dir, distance);
    if (trunk) {
      distance = trunk.distance;
      this.aimedBuilding = null;
    }
    this.aimedFriend = this.aimed ? null : (this.units.filter((u) => u.team === 0 && !u.player && alive(u) && u.hologram === null)
      .map((u) => ({ u, far: rayUnit(origin, dir, distance, u, AIM_PAD) })).filter((e) => e.far !== null).sort((p, q) => p.far! - q.far!)[0]?.u
      ?? (this.infantry.ray(origin, dir, distance, 1) === null ? null : 'squad'));
    this.aimDistance = distance + (this.cameraMode === 'chase' ? 5 : 3);
    this.player.aim = along(origin, dir, distance);
    this.assisted = null;
    const person = this.infantry.ray(origin, dir, distance, 0);
    if (person !== null) {
      this.player.aim = along(origin, dir, person);
      this.aimed = null;
    }
    this.hold(origin, dir, dt);
    this.aimedPart = this.precise && this.aimed?.sections.head ? hitSection(this.aimed, this.player.aim, this.random, true) : null;
    if (this.precise) return;
    const cone = ASSIST_CONE[this.assist] ?? 0;
    if (cone === 0) return;
    let best = Infinity;
    for (const u of this.units) {
      if (u.team === 0 || !alive(u) || this.unseen(u)) continue;
      const to = towards(origin, centre(u));
      if (to.distance > 750) continue;
      const angle = Math.acos(clamp(to.dir.x * dir.x + to.dir.y * dir.y + to.dir.z * dir.z, -1, 1));
      // Big and near targets may be missed by a wider angle.
      const allowed = cone + Math.atan2(u.chassis.radius, to.distance);
      const score = angle * (u === this.player.target ? 0.5 : 1);
      if (angle > allowed || score > best || !this.arena.clear(origin, centre(u))) continue;
      best = score;
      this.assisted = u;
    }
    // Somebody on foot right beside the reticle
    if (!this.assisted && !this.aimed) this.player.aim = this.infantry.beside(this, origin, dir, cone * 0.8, 320) ?? this.player.aim;
  }

  private updateLock(u: Unit, dt: number): void {
    const t = u.target;
    if (!t || !alive(t) || !u.mounts.some((m) => m.spec.shot === 'guided' && mountAlive(u, m))) {
      u.lock = 0;
      return;
    }
    const m = u.mech;
    const eye = { x: m.x, y: m.y + u.chassis.height * 0.8, z: m.z };
    const { dir, distance } = towards(eye, centre(t));
    const look = direction(m.heading + m.torsoYaw, m.torsoPitch);
    const angle = Math.acos(Math.min(1, dir.x * look.x + dir.y * look.y + dir.z * look.z));
    const hidden = cloaked(t) && distance > cloakReach(t);
    const seen = !hidden && distance < LOCK_RANGE && angle < LOCK_CONE && this.arena.clear(eye, centre(t));
    const time = LOCK_TIME * (u.modules.includes('computer') ? 0.5 : 1) * (t.modules.includes('jammer') ? 1.6 : 1);
    u.lock = Math.max(0, Math.min(1, u.lock + (seen ? dt / time : -dt * 1.2)));
  }

  private trigger(u: Unit, m: Mount): void {
    if (m.cooldown > 0 || m.pending > 0 || u.shutdown || !mountAlive(u, m)) return;
    const { spec } = m;
    // A light blow is over sooner than a heavy one.
    m.cooldown = (spec.cooldown + (spec.salvo - 1) * spec.interval) * (spec.variable ? 0.45 + 0.55 * m.level : spec.spin ? 2.5 - 1.5 * m.warm : 1);
    m.pending = spec.salvo;
    m.warm = Math.min(1, m.warm + (spec.spin ? 0.12 : 0.045));
    // Firing gives a cloaked mech away.
    if (working(u, 'cloak')) this.stopDevice(u, 'cloak');
    if (u.team === 0) {
      u.flare = Math.min(1, u.flare + (m.spec.quiet ? 0.25 : 0.7));
      this.disturb(u.mech, loudness(m.spec), 0.5);
      if (!m.spec.quiet && !m.spec.flow && !m.spec.melee) this.fauna.startle(this, u.mech, u.player);
    }
    m.timer = 0;
    if (spec.melee && !spec.flow) {
      // The arm swings first; whoever is just out of reach is met by a leap.
      m.timer = spec.shot === 'hammer' ? 0.32 : 0.17;
      const foe = this.inReach(u, spec.range + LUNGE.reach);
      if (foe && !this.inReach(u, spec.range - 2) && Math.abs(u.mech.torsoYaw) < 0.8) {
        u.lunge = LUNGE.time;
        m.timer = LUNGE.time + 0.03;
      }
      this.events.push({ type: 'swing', unit: u, weapon: m.id, spec: { ...spec, level: m.level }, side: Math.sign(m.slot.at.x) });
    }
    u.heat += spec.heat * m.level * m.barrels.length;
    // Other teams learn where a shot came from.
    if (u.team === 1 && distance2d(u.mech, this.player.mech) < 1100) this.contacts.report(u, false);
    if (u.player) this.record.shots[m.id] = (this.record.shots[m.id] ?? 0) + m.spec.salvo * m.barrels.length;
    this.overheat(u);
  }

  private overheat(u: Unit): void {
    if (u.heat < u.heatCap || u.shutdown) return;
    u.heat = u.heatCap;
    u.shutdown = true;
    if (u.player) this.record.shutdowns++;
    this.events.push({ type: 'shutdown', unit: u });
  }

  private stepMounts(u: Unit, dt: number): void {
    for (const m of u.mounts) {
      m.cooldown = Math.max(0, m.cooldown - dt * (u.player && u.chassis.id === 'sakal' && this.kit.working > 0 && !m.spec.flow ? 2 : 1) * (1 - 0.7 * u.chill));
      if (m.cooldown === 0) m.warm = Math.max(0, m.warm - dt * 0.8);
      if (m.pending <= 0) continue;
      if (!mountAlive(u, m)) {
        m.pending = 0;
        continue;
      }
      m.timer -= dt;
      while (m.pending > 0 && m.timer <= 0) {
        m.pending--;
        m.timer += m.spec.interval || 1;
        for (const barrel of m.barrels) this.shoot(u, m, barrel);
      }
    }
  }

  /** The nearest enemy in front of the torso whose surface is within reach. */
  private inReach(u: Unit, range: number): Unit | null {
    const gap = (o: Unit) => distance2d(o.mech, u.mech) - o.chassis.radius;
    return this.units.filter((o) => o.team !== u.team && alive(o) && o.hologram === null && Math.abs(o.mech.y - u.mech.y) < 9 && gap(o) < range
      && Math.abs(wrapAngle(bearing(u.mech, o.mech) - u.mech.heading - u.mech.torsoYaw)) < 0.8).sort((a, b) => gap(a) - gap(b))[0] ?? null;
  }

  /** A blow with a blade, a saw or a hammer. */
  private strike(u: Unit, m: Mount): void {
    const { spec, level } = m;
    // A running saw pulls the mech along with a target that backs away.
    if (spec.flow && !this.inReach(u, spec.range - 3) && this.inReach(u, spec.range + 5)) u.lunge = 0.12;
    const from = muzzle(u, m);
    const target = this.inReach(u, spec.range);
    const yaw = u.mech.heading + u.mech.torsoYaw;
    if (!target) {
      // Walls can be cut as well.
      const eye = { x: u.mech.x, y: u.mech.y + u.chassis.hip, z: u.mech.z };
      const wall = this.arena.shot(eye, direction(yaw, 0), spec.range + 3);
      const to = along(eye, direction(yaw, 0), wall?.distance ?? spec.range);
      this.events.push({ type: 'fire', weapon: m.id, spec: { ...spec, level }, unit: u, from, to });
      this.infantry.hit(this, to, spec, u);
      if (wall?.building || wall?.tree) this.impact(m.id, { ...spec, damage: spec.damage * level * 2 }, to, u, null, wall.building, wall.tree);
      return;
    }
    const d = distance2d(u.mech, target.mech);
    const height = clamp(u.mech.y + u.chassis.hip * 1.25 + Math.tan(u.mech.torsoPitch) * d, target.mech.y + 1, target.mech.y + target.chassis.height * 0.95);
    // The blow lands where the torso points, on the side turned to the attacker.
    const face = d - target.chassis.radius;
    const at = { x: u.mech.x - Math.sin(yaw) * face, y: height, z: u.mech.z - Math.cos(yaw) * face };
    const unaware = this.guarded && u.team === 0 && target.target === null && target.chassis.kind !== 'turret';
    this.events.push({ type: 'fire', weapon: m.id, spec: { ...spec, level }, unit: u, from, to: at });
    if (unaware && !spec.flow) this.events.push({ type: 'notice', text: 'SURPRISE BLOW' });
    this.impact(m.id, { ...spec, level, damage: spec.damage * level * (unaware ? 2.5 : 1) }, at, u, target, null);
    if (spec.shot !== 'hammer' || !alive(target) || target.chassis.kind === 'turret') return;
    target.stagger = 2.4 * level;
    this.events.push({ type: 'staggered', unit: target });
    const { dir } = towards({ ...u.mech, y: 0 }, { ...target.mech, y: 0 });
    for (let i = 0; i < 12; i++) this.shift(target, dir.x * 0.6 * level, dir.z * 0.6 * level);
  }

  /** Enemies that a swarm shares out among its missiles: the marked ones in front, else the target. */
  private swarmed(u: Unit, range: number): Unit[] {
    const reach = (t: Unit) => distance2d(t.mech, u.mech) < range && Math.abs(wrapAngle(bearing(u.mech, t.mech) - u.mech.heading - u.mech.torsoYaw)) < 0.9;
    const marked = u.team === 0 ? this.contacts.list.filter((c) => c.marked).map((c) => c.unit).filter(reach) : [];
    return marked.length ? marked : u.target && alive(u.target) && reach(u.target) ? [u.target] : [];
  }

  /** Hits everybody in line until something solid stops it. */
  private pierce(u: Unit, m: Mount, spec: WeaponSpec, from: Vec3, dir: Vec3): void {
    let start = from;
    let left = spec.range;
    const struck: { at: Vec3; unit: Unit }[] = [];
    let end = along(from, dir, left);
    let wall: Building | null = null;
    let stopped = false;
    for (let i = 0; left > 0 && struck.length < 5 && i < 12; i++) {
      const hit = this.trace(start, dir, left, u);
      if (!hit) break;
      const at = along(start, dir, hit.distance);
      if (hit.tree) {
        // Wood does not stop it.
        this.arena.woods!.damage(hit.tree, spec.damage, u.mech, u);
        start = along(start, dir, hit.distance + 1.5);
        left -= hit.distance + 1.5;
        continue;
      }
      if (!hit.unit) {
        end = at;
        wall = hit.building;
        stopped = true;
        break;
      }
      struck.push({ at, unit: hit.unit });
      const past = hit.distance + hit.unit.chassis.radius * 2 + 2;
      start = along(start, dir, past);
      left -= past;
    }
    this.events.push({ type: 'fire', weapon: m.id, spec, unit: u, from, to: end });
    for (const s of struck) this.impact(m.id, spec, s.at, u, s.unit, null);
    if (stopped) this.impact(m.id, spec, end, u, null, wall);
  }

  private shoot(u: Unit, m: Mount, barrel: Vec3): void {
    if (m.spec.melee) return this.strike(u, m);
    let { spec } = m;
    if (spec.variable || spec.flow) spec = { ...spec, level: m.level, damage: spec.damage * m.level * (spec.shot === 'beam' ? 0.6 + 0.9 * m.warm : 1) };
    if (spec.shot === 'beam') spec.ray = m.warm;
    if (spec.spin) spec = { ...spec, ray: m.warm };
    if (spec.shot === 'prism') spec = { ...spec, ray: m.pending };
    const from = muzzle(u, m, barrel);
    if (u.player) spec = loaded(spec, this.ammo);
    // Water stops nearly everything that was not made for it, and torpedoes sink on land.
    const below = this.arena.pools.length > 0 && this.arena.pool(from.x, from.z)?.kind === 'water' && from.y < this.arena.pool(from.x, from.z)!.level;
    if (below && !spec.wet) spec = { ...spec, damage: spec.damage * 0.7, range: spec.range * 0.45, speed: spec.speed * 0.6 };
    else if (!below && spec.shot === 'torpedo') spec = { ...spec, range: 110 };
    if (spec.shot === 'pulsar') return this.resonate(u, m, spec, from, towards(from, u.player && this.assisted ? centre(this.assisted) : u.player ? u.aim : u.aim).dir);
    const lobbed = spec.shot === 'mortar';
    // A mortar round takes the long way, up and down again.
    // It reaches a selected target behind a hill as long as the torso faces it.
    const { target: marked } = u;
    const over = lobbed && marked && alive(marked) && Math.abs(wrapAngle(bearing(u.mech, marked.mech) - u.mech.heading - u.mech.torsoYaw)) < 0.2;
    const goal = over ? this.leadPoint(from, marked, spec.speed * 0.8) : u.player && this.assisted ? this.leadPoint(from, this.assisted, spec.shot === 'guided' || spec.shot === 'swarm' ? 0 : lobbed ? spec.speed * 0.8 : spec.speed) : u.player ? this.ahead(from, spec.speed) : u.aim;
    const aim = towards(from, goal).dir;
    const wobble = () => (this.random() * 2 - 1) * spec.spread;
    const lift = spec.shot === 'guided' ? 0.38 : spec.shot === 'swarm' ? 0.5 : 0;
    let dir = towards({ x: 0, y: 0, z: 0 }, { x: aim.x + wobble(), y: aim.y + wobble() + lift, z: aim.z + wobble() }).dir;
    if (spec.shot === 'prism') {
      // Seven rays side by side
      const turn = (spec.ray! - 3) * 0.021;
      const [s, c] = [Math.sin(turn), Math.cos(turn)];
      dir = { x: dir.x * c + dir.z * s, y: dir.y, z: dir.z * c - dir.x * s };
    }
    if (spec.pierce) return this.pierce(u, m, spec, from, dir);
    if (spec.shot === 'cryo') freeze(this, from, dir, spec.range);

    if (lobbed) {
      const length = clamp(distance2d(from, goal), 30, spec.range);
      const rise = clamp(goal.y - 5 - from.y, -length, length);
      const path = { x: from.x, z: from.z, length, rise, height: Math.max(14, length * 0.32) };
      const flat = Math.hypot(dir.x, dir.z) || 1;
      this.projectiles.push({ ...from, id: this.nextId++, spec, weapon: m.id, owner: u, dir: { x: dir.x / flat, y: 0, z: dir.z / flat }, travelled: 0, target: null, aim: null, lob: path });
      this.lob(this.projectiles.at(-1)!);
      this.events.push({ type: 'fire', weapon: m.id, spec, unit: u, from, to: along(from, this.projectiles.at(-1)!.dir, 10) });
      return;
    }
    if (spec.speed > 0) {
      const locked = (spec.shot === 'guided' && u.lock >= 1) || (spec.shot === 'torpedo' && u.target !== null && alive(u.target));
      const swarm = spec.shot === 'swarm' ? this.swarmed(u, spec.range) : [];
      this.projectiles.push({
        ...from, id: this.nextId++, spec, weapon: m.id, owner: u, dir, travelled: 0,
        target: locked ? u.target : swarm.length ? swarm[m.pending % swarm.length]! : null, aim: spec.shot === 'guided' || spec.shot === 'swarm' || spec.shot === 'torpedo' ? { ...u.aim } : null, lob: null,
      });
      this.events.push({ type: 'fire', weapon: m.id, spec, unit: u, from, to: along(from, dir, 10) });
      return;
    }
    const hit = this.trace(from, dir, spec.range, u);
    const to = along(from, dir, hit?.distance ?? spec.range);
    this.events.push({ type: 'fire', weapon: m.id, spec, unit: u, from, to });
    this.fields.swept(this, from, to, u);
    if (spec.shot === 'flame') {
      this.arena.woods?.lick(from, to, KINDLING.flame! * m.level, u);
      if (this.infantry.scorch(this, from, dir, hit?.distance ?? spec.range, u) && u.player && !hit?.unit) this.record.hits[m.id] = (this.record.hits[m.id] ?? 0) + 1;
    }
    if (hit) this.impact(m.id, spec, to, u, hit.unit, hit.building, hit.tree);
  }

  /** In the sniper mode that follows its target, projectiles are aimed ahead of it. */
  private ahead(from: Vec3, speed: number): Vec3 {
    const { held, player } = this;
    if (!held || speed <= 0 || this.aimed !== held.unit) return player.aim;
    const v = velocity(held.unit);
    const time = towards(from, player.aim).distance / speed;
    return { x: player.aim.x + v.x * time, y: player.aim.y + v.y * time, z: player.aim.z + v.z * time };
  }

  private trace(from: Vec3, dir: Vec3, length: number, owner: Unit): { distance: number; unit: Unit | null; building: Building | null; tree?: Tree | null } | null {
    const hit = this.arena.shot(from, dir, length);
    let distance = hit?.distance ?? null;
    let unit: Unit | null = null;
    for (const u of this.units) {
      if (u.team === owner.team || !solid(u)) continue;
      const t = rayUnit(from, dir, distance ?? length, u, HIT_PAD);
      if (t !== null) {
        distance = t;
        unit = u;
      }
    }
    const person = this.infantry.ray(from, dir, distance ?? length, owner.team);
    if (person !== null) return { distance: person, unit: null, building: null };
    return distance === null ? null : { distance, unit, building: unit ? null : hit!.building, tree: unit ? null : hit!.tree };
  }

  private stepProjectiles(dt: number): void {
    this.projectiles = this.projectiles.filter((p) => {
      if (p.aim) this.guide(p, dt);
      if (p.lob) this.lob(p);
      const length = p.spec.speed * dt;
      const hit = this.trace(p, p.dir, length, p.owner);
      if (hit && p.spec.bounce && !hit.unit && this.bounce(p, hit.distance)) return true;
      if (hit) {
        this.impact(p.weapon, p.spec, along(p, p.dir, hit.distance), p.owner, hit.unit, hit.building, hit.tree);
        return false;
      }
      Object.assign(p, along(p, p.dir, length));
      p.travelled += length;
      if (this.intercepted(p)) return false;
      return p.travelled < p.spec.range * (p.lob ? 2.5 : p.aim ? 1.25 : 1);
    });
    for (const u of this.units) u.intercept = Math.max(0, u.intercept - dt);
  }

  /** A disc flies back from walls and rocks: it takes the first direction in which there is room. */
  private bounce(p: Projectile, distance: number): boolean {
    const at = along(p, p.dir, Math.max(0, distance - 0.6));
    const { x, y, z } = p.dir;
    for (const dir of [{ x: -x, y, z }, { x, y, z: -z }, { x, y: -y, z }, { x: -x, y, z: -z }, { x: -x, y: -y, z: -z }]) {
      if (this.arena.ray(at, dir, 5)) continue;
      Object.assign(p, at, { dir, spec: { ...p.spec, bounce: p.spec.bounce! - 1, damage: p.spec.damage * 0.92 } });
      this.events.push({ type: 'impact', weapon: p.weapon, spec: { ...p.spec, blast: 0 }, at, owner: p.owner, target: null, building: null, section: null, breach: false });
      return true;
    }
    return false;
  }

  /** Sound that shakes whoever stands behind a wall as well: a narrow cone, whatever is in between. */
  private resonate(u: Unit, m: Mount, spec: WeaponSpec, from: Vec3, dir: Vec3): void {
    this.events.push({ type: 'fire', weapon: m.id, spec, unit: u, from, to: along(from, dir, 60) });
    for (const o of this.units) {
      if (o.team === u.team || !alive(o) || o.hologram !== null) continue;
      const to = towards(from, centre(o));
      const off = Math.acos(clamp(to.dir.x * dir.x + to.dir.y * dir.y + to.dir.z * dir.z, -1, 1));
      if (to.distance > spec.range || off > 0.09 + Math.atan2(o.chassis.radius, to.distance)) continue;
      this.impact(m.id, { ...spec, siege: 1 }, along(from, to.dir, to.distance - o.chassis.radius), u, o, null);
      if (o.chassis.kind !== 'turret') o.stagger = Math.max(o.stagger, 0.5);
    }
  }

  /** Turn a mortar round along its parabola. */
  private lob(p: Projectile): void {
    const { x, z, length, rise, height } = p.lob!;
    const done = Math.hypot(p.x - x, p.z - z) / length;
    const flat = Math.hypot(p.dir.x, p.dir.z);
    p.dir = towards({ x: 0, y: 0, z: 0 }, { x: p.dir.x / flat, y: Math.max(-8, (rise + 4 * height * (1 - 2 * done)) / length), z: p.dir.z / flat }).dir;
  }

  private guide(p: Projectile, dt: number): void {
    // Climb for a moment before homing, so that salvos arc over low obstacles.
    if (p.travelled < 18) return;
    const goal = p.target && alive(p.target) ? centre(p.target) : p.aim!;
    if (p.target) {
      const v = velocity(p.target);
      const time = towards(p, goal).distance / p.spec.speed;
      goal.x += v.x * time * 0.7;
      goal.z += v.z * time * 0.7;
      p.aim = goal;
    }
    const { dir, distance } = towards(p, goal);
    if (!p.target && distance < 14) return;
    const cos = Math.min(1, p.dir.x * dir.x + p.dir.y * dir.y + p.dir.z * dir.z);
    const angle = Math.acos(cos);
    if (angle < 1e-3) return;
    const t = Math.min(1, (2.1 * dt) / angle);
    p.dir = towards({ x: 0, y: 0, z: 0 }, {
      x: p.dir.x + (dir.x - p.dir.x) * t, y: p.dir.y + (dir.y - p.dir.y) * t, z: p.dir.z + (dir.z - p.dir.z) * t,
    }).dir;
  }

  private intercepted(p: Projectile): boolean {
    if (p.spec.type !== 'missile') return false;
    for (const u of this.units) {
      if (u.team === p.owner.team || !alive(u) || u.intercept > 0 || !u.modules.includes('interceptor')) continue;
      if (towards(centre(u), p).distance > 70) continue;
      u.intercept = 0.14;
      this.events.push({ type: 'intercept', at: { x: p.x, y: p.y, z: p.z }, unit: u });
      return true;
    }
    return false;
  }

  private impact(weapon: WeaponId, spec: WeaponSpec, at: Vec3, owner: Unit, target: Unit | null, building: Building | null, tree: Tree | null = null): void {
    const damage = spec.damage * owner.power;
    let section = target ? hitSection(target, at, this.random, owner.player && this.precise) : null;
    // A blade goes on into the body where an arm is gone.
    if (section && spec.melee && target!.sections[section]!.core <= 0) section = 'ct';
    const armor = section ? target!.sections[section]!.armor : 0;
    this.events.push({ type: 'impact', weapon, spec, at, owner, target, building, section, breach: armor > 0 && armor <= damage, tree });
    if (this.phase !== 'fighting') return;
    const { woods } = this.arena;
    if (woods) {
      if (tree) woods.damage(tree, damage, owner.mech, owner);
      const radius = spec.blast ?? (spec.type === 'missile' || spec.shot === 'shell' || spec.shot === 'plasma' ? WOODS.splash : 0);
      if (radius > 0) woods.blast(at, radius, damage, owner, tree);
      if (spec.shot !== 'flame') woods.heat(at.x, at.z, KINDLING[spec.shot] ?? 0, owner);
    }
    if (this.mines.length) this.fields.struck(this, at, spec.blast ?? (spec.type === 'missile' || spec.shot === 'shell' || spec.shot === 'plasma' ? 5 : FIELD.struck), owner);
    // Buildings of the enemy and soldiers count as hits, houses in the way do not.
    const hostile = building?.team === 1 && !building.dead;
    const counts = (target !== null && alive(target)) || hostile;
    const by = spec.source ?? weapon;
    if (owner.player && counts) this.record.damage[by] = (this.record.damage[by] ?? 0) + damage;
    const struck = this.infantry.hit(this, at, spec, owner) || counts;
    if (owner.player && struck) this.record.hits[by] = (this.record.hits[by] ?? 0) + 1;
    if (building?.kind === 'relay' && spec.type === 'energy') charge(this, building);
    if (spec.source === 'strike' || spec.source === 'shells') {
      for (const o of this.arena.buildings) this.damageBuilding(o, razes(o, at, spec.source, damage, spec.blast!));
    } else if (building) this.damageBuilding(building, damage * (building.kind === 'door' || building.kind === 'gate' ? Math.min(3, spec.siege ?? 1) : spec.siege ?? 1));
    if (spec.shot === 'vortex') {
      this.vortices.push({ x: at.x, y: at.y + 3, z: at.z, left: VORTEX.time, owner });
      this.events.push({ type: 'vortex', at });
    }
    if (target && spec.shot === 'cryo') target.chill = Math.min(1, target.chill + 0.07 * (30 / Math.max(20, target.chassis.tons)) * (spec.level ?? 1));
    if (target && alive(target) && spec.shot === 'thermite') this.embers.push({ unit: target, section: section!, left: EMBER.time, owner });
    if (spec.blast) this.blast(weapon, spec, spec.blast, at, owner, target, damage, struck);
    if (!target) return;
    if (target.player) this.record.damageTaken += damage;
    if (alive(target)) this.provoke(target, owner, spec);
    if (spec.burn && alive(target) && !working(target, 'shield')) {
      target.heat += spec.burn;
      this.overheat(target);
    }
    this.damageUnit(target, section!, damage * shelter(this, target, owner, spec), owner, weapon, spec.keen);
  }

  /** Something blew up beside it, and it cannot tell who was behind it. */
  startled(u: Unit, at: Vec2): void {
    if (working(u, 'cloak')) u.flicker = Math.max(u.flicker, 2);
    if (!u.ai) return;
    u.ai.alerted = true;
    if (this.guarded) startle(u, at, null);
  }

  /** Whoever is hit looks for the one who fired, as far as it can tell. A hit also shows through a cloak for a moment. */
  private provoke(u: Unit, owner: Unit, spec: WeaponSpec): void {
    if (owner.team === u.team) return;
    if (working(u, 'cloak')) u.flicker = Math.max(u.flicker, 2);
    if (!u.ai) return;
    u.ai.alerted = true;
    if (!this.guarded) return;
    // A bomb does not tell who sent it.
    if (spec.source) startle(u, u.mech, null);
    else sting(this, u, owner, spec);
  }

  /** Damage to enemies near an explosion, less with distance. */
  private blast(weapon: WeaponId, spec: WeaponSpec, radius: number, at: Vec3, owner: Unit, struck: Unit | null, damage: number, counted: boolean): void {
    for (const u of this.units) {
      if (u === struck || u.team === owner.team || !alive(u)) continue;
      const gap = Math.max(0, towards(at, { x: u.mech.x, y: clamp(at.y, u.mech.y, u.mech.y + u.chassis.height), z: u.mech.z }).distance - u.chassis.radius);
      if (gap >= radius) continue;
      const share = damage * (1 - gap / radius);
      if (owner.player) {
        const by = spec.source ?? weapon;
        this.record.damage[by] = (this.record.damage[by] ?? 0) + share;
        if (!counted) this.record.hits[by] = (this.record.hits[by] ?? 0) + 1;
        counted = true;
      }
      if (u.player) this.record.damageTaken += share;
      this.provoke(u, owner, spec.source ? spec : WEAPONS[weapon]);
      this.damageUnit(u, hitSection(u, at, this.random), share * shelter(this, u, owner, null), owner, weapon);
    }
  }

  damageBuilding(b: Building, damage: number): void {
    if (b.dead || damage <= 0) return;
    b.hp -= damage;
    if (b.hp > 0) return;
    b.hp = 0;
    b.dead = true;
    this.arena.invalidatePaths();
    this.events.push({ type: 'collapse', building: b });
    if (b.team !== 0) this.disturb(b, 300, 0.5);
    // Burning fuel hurts whoever stands beside it and sets the wood around it on fire.
    if (b.kind === 'fuel') burst(this, { x: b.x, y: b.y + 1, z: b.z }, FUEL.radius, FUEL.damage, this.player, null);
    if (b.kind === 'fuel') for (const [x, z] of [[0, 0], [16, 0], [-16, 0], [0, 16], [0, -16]] as const) this.arena.woods?.heat(b.x + x, b.z + z, 1.5);
    // A transmitter is nothing without its wheel, and the other way round.
    if (b.kind === 'transmitter' || b.kind === 'wheel') for (const o of this.arena.buildings) if ((o.kind === 'wheel' || o.kind === 'transmitter') && !o.dead && distance2d(o, b) < 5) this.damageBuilding(o, o.hp);
    // A bridge falls with its pier.
    if (b.kind === 'trestle') for (const o of this.arena.buildings) if (o.kind === 'span' && !o.dead && distance2d(o, b) < 60) this.damageBuilding(o, o.hp);
    if (b.kind === 'pier') for (const o of this.arena.buildings) if (o.kind === 'deck' && !o.dead && distance2d(o, b) < 20) this.damageBuilding(o, o.hp);
  }

  private damageUnit(u: Unit, id: SectionId, damage: number, by: Unit, weapon: WeaponId | null = null, keen = 0): void {
    const s = u.sections[id]!;
    if (s.core <= 0) return;
    if (u.player && u.chassis.id === 'kolos' && this.kit.working > 0) damage *= BULWARK.damage;
    if (working(u, 'shield') && u.shield > 0) {
      const taken = Math.min(u.shield, damage);
      u.shield -= taken;
      damage -= taken;
      this.events.push({ type: 'absorbed', unit: u });
      if (u.shield <= 0) this.stopDevice(u, 'shield');
      if (damage <= 0) return;
    }
    if (u.player && this.safe) damage = Math.min(damage, s.core * 0.9);
    const absorbed = Math.min(s.armor, damage * (1 - keen));
    s.armor -= absorbed;
    s.core -= damage - absorbed;
    if (s.core > 0) return;
    s.core = 0;
    s.armor = 0;
    this.events.push({ type: 'section', unit: u, section: id });
    // An arm goes with the side of the torso that holds it.
    const arm = id === 'lt' ? 'la' : id === 'rt' ? 'ra' : null;
    if (arm && sectionAlive(u, arm)) {
      u.sections[arm]!.armor = u.sections[arm]!.core = 0;
      this.events.push({ type: 'section', unit: u, section: arm });
    }
    const legless = u.chassis.kind === 'mech' && !sectionAlive(u, 'll') && !sectionAlive(u, 'rl');
    if (id !== 'ct' && id !== 'head' && !legless) return;
    // Losing the head or the legs is not the end of the machine. For the player it is the end of the mission.
    if (id !== 'ct' && !u.player && u.hologram === null) {
      if (id !== 'head') this.topple(u, by);
      else if (alive(u)) this.disable(u, by, u.chassis.kind === 'turret' ? 'guns' : 'pilot');
      return;
    }
    if (u.player) this.record.fatal = { part: legless ? 'Both legs' : SECTION_NAMES[id], by: by.name, weapon: weapon ? WEAPONS[weapon].name : 'Small arms' };
    this.destroy(u, by);
  }

  private vanish(u: Unit): void {
    // Longer than any wreck lies around
    u.deadFor = 99;
    this.events.push({ type: 'hologramOver', unit: u });
  }

  /** Without legs it falls, and goes on shooting from the ground. */
  private topple(u: Unit, by: Unit): void {
    if (u.fallen !== null) return;
    u.fallen = 0;
    u.felledBy = by;
    u.mech.speed = 0;
    // Whatever it was going to do, it cannot get there any more.
    if (u.ai) u.ai.plan = null;
    u.mobility = { ...u.mobility, maxSpeed: 0, jetTime: 0 };
    this.events.push({ type: 'toppled', unit: u });
  }

  /** A fallen enemy gives up when it is left behind or has nothing to shoot with, so that no mission waits for it. */
  private giveUp(u: Unit, dt: number): void {
    if (u.team !== 1 || !u.ai || !alive(u)) return;
    const armed = u.mounts.some((m) => !m.spec.melee && mountAlive(u, m));
    u.idle = armed && u.target && u.ai.canSee ? 0 : u.idle + dt;
    if (u.idle > (armed ? GIVE_UP.alone : GIVE_UP.unarmed)) this.disable(u, u.felledBy ?? u, 'surrender');
  }

  /** The machine is out of the fight, but it stays there in one piece. */
  private disable(u: Unit, by: Unit, cause: 'pilot' | 'guns' | 'surrender'): void {
    u.disabled = true;
    for (const d of Object.values(u.devices)) d.active = 0;
    u.mech.thrusting = false;
    this.events.push({ type: 'disabled', unit: u, cause });
    this.lose(u, by);
  }

  private destroy(u: Unit, by: Unit): void {
    if (u.hologram !== null) return this.vanish(u);
    this.events.push({ type: 'destroyed', unit: u });
    this.arena.woods?.blast(centre(u), 11, 12, by);
    this.arena.woods?.heat(u.mech.x, u.mech.z, u.chassis.kind === 'mech' ? 1.4 : 0.8, by);
    if (u.team === 1) {
      this.disturb(u.mech, 170, 0.5);
      witness(this, u.mech, by === u ? null : by, u);
    }
    if (!u.disabled) return this.lose(u, by);
    // An abandoned machine has been counted already.
    u.disabled = false;
    u.deadFor = 0;
  }

  /** It does not fight any more. */
  private lose(u: Unit, by: Unit): void {
    u.deadFor = 0;
    u.mech.vy = 0;
    if (u.player) this.finish('lost');
    else if (u.team === 0) {
      if (u.chassis.kind !== 'mech') return;
      this.record.wingmenLost++;
      this.radio('I am hit, ejecting!', 'wing');
    } else if (by.player) this.record.kills++;
  }

  /** Push overlapping units apart. */
  private separate(): void {
    const list = this.units.filter((u) => solid(u) && u.hologram === null);
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i]!;
        const b = list[j]!;
        if (Math.abs(a.mech.y - b.mech.y) > 8) continue;
        const gap = distance2d(a.mech, b.mech);
        const overlap = a.chassis.radius + b.chassis.radius - gap;
        if (overlap <= 0) continue;
        const nx = gap > 0.01 ? (a.mech.x - b.mech.x) / gap : 1;
        const nz = gap > 0.01 ? (a.mech.z - b.mech.z) / gap : 0;
        const fixed = (u: Unit) => u.chassis.kind === 'turret' || u.disabled || u.fallen !== null;
        if (!fixed(a)) this.shift(a, nx * overlap * 0.5, nz * overlap * 0.5);
        if (!fixed(b)) this.shift(b, -nx * overlap * 0.5, -nz * overlap * 0.5);
      }
    }
  }

  shift(u: Unit, dx: number, dz: number): void {
    const m = u.mech;
    const x = m.x + dx;
    const z = m.z + dz;
    if (!this.arena.inside(x, z) || this.arena.obstacle(x, z, m.y, u.chassis.radius) || this.arena.cramped(x, z, m.y, u.chassis.radius, u.chassis.height)) return;
    const y = this.arena.ground(x, z, m.y);
    if (y - m.y > MAX_SLOPE * Math.hypot(dx, dz) + 0.05) return;
    // Nobody is pushed off a shore into deep water.
    const far = 8 / (Math.hypot(dx, dz) || 1);
    if (this.arena.pools.length && !m.airborne && this.arena.drowned(m.x + dx * far, m.z + dz * far) && !this.arena.drowned(m.x, m.z)) return;
    m.x = x;
    m.z = z;
    if (!m.airborne) m.y = y;
  }

  /** What the player's weapons achieved, the most useful first. */
  weaponReport(): WeaponLine[] {
    const { shots, hits, damage } = this.record;
    return SOURCES.filter((id) => shots[id]).map((id) => ({ id, shots: shots[id]!, hits: hits[id] ?? 0, damage: damage[id] ?? 0 })).sort((a, b) => b.damage - a.damage);
  }

  accuracy(): string {
    return SOURCES.filter((id) => this.record.shots[id])
      .map((id) => `${id} ${this.record.hits[id] ?? 0}/${this.record.shots[id]} (${Math.round(this.record.damage[id] ?? 0)})`).join(', ');
  }
}

export interface WeaponLine {
  id: Source;
  shots: number;
  hits: number;
  damage: number;
}
