import { createAi, think, velocity } from './ai';
import { MAX_SLOPE, type Arena, type Building } from './arena';
import { CHASE, cameraPose, type CameraMode } from './camera';
import { VEHICLES, type SectionId, type VehicleId } from './chassis';
import { CLOAK_START, DEVICES, SHIELD, type Loadout } from './loadout';
import { NO_CONTROLS, stepAircraft, stepMech, type MechControls } from './mech';
import {
  alive, centre, cloakReach, cloaked, createMechUnit, createVehicle, hitSection, mountAlive, muzzle, rayUnit, sectionAlive,
  type Mount, type Order, type Team, type Unit,
} from './unit';
import { footfall, loudness, radarContact, signature, stateOf, suspect, type Radar, type WatchState } from './stealth';
import { along, bearing, clamp, createRandom, direction, distance2d, towards, type Random, type Vec2, type Vec3, wrapAngle } from './vec';
import { WEAPONS, WEAPON_IDS, type WeaponId, type WeaponSpec } from './weapons';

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
  | { type: 'impact'; weapon: WeaponId; spec: WeaponSpec; at: Vec3; owner: Unit; target: Unit | null; building: Building | null; section: SectionId | null; breach: boolean }
  | { type: 'intercept'; at: Vec3; unit: Unit }
  | { type: 'section'; unit: Unit; section: SectionId }
  | { type: 'shutdown' | 'restart' | 'destroyed' | 'flush'; unit: Unit }
  | { type: 'device' | 'deviceOver' | 'absorbed'; unit: Unit }
  | { type: 'collapse'; building: Building }
  | { type: 'radio'; text: string; from: 'command' | 'wing' }
  | { type: 'order'; order: Order }
  | { type: 'denied'; text: string }
  | { type: 'objective' }
  | { type: 'silent'; on: boolean }
  | { type: 'spotted' | 'alarm' }
  | { type: 'won' | 'lost' };

export interface PlayerInput {
  controls: MechControls;
  /** Trigger state of weapon groups 1 to 4. */
  fire: readonly [boolean, boolean, boolean, boolean];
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
  progress?: string;
}

/** What a mission does during a battle. */
export interface MissionScript {
  start(battle: Battle): void;
  update(battle: Battle, dt: number): void;
}

export interface BattleOptions {
  arena: Arena;
  loadout: Loadout;
  start: Vec2;
  heading: number;
  script: MissionScript;
  /** Damage multiplier of enemy weapons. */
  enemyPower: number;
  seed: number;
  /** Aim assist for the player: 0 off, 1 light, 2 strong. */
  assist?: number;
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
/** Pause between weapons of one group in chain fire. */
const CHAIN_GAP = 0.32;
const COOLING: Record<string, number> = { desert: 0.85, arctic: 1.3, city: 1, moon: 0.8, mesa: 1 };

export class Battle {
  readonly arena: Arena;
  readonly player: Unit;
  units: Unit[] = [];
  projectiles: Projectile[] = [];
  objectives: Objective[] = [];
  phase: 'fighting' | 'won' | 'lost' = 'fighting';
  time = 0;
  cameraMode: CameraMode = 'cockpit';
  /** Unit or building under the reticle and the distance to whatever is there. */
  aimed: Unit | null = null;
  aimedBuilding: Building | null = null;
  aimDistance = 0;
  readonly random: Random;
  readonly record = {
    shots: {} as Partial<Record<WeaponId, number>>, hits: {} as Partial<Record<WeaponId, number>>,
    damage: {} as Partial<Record<WeaponId, number>>,
    shutdowns: 0, kills: 0, damageTaken: 0, wingmenLost: 0,
  };
  /** Unit that the aim assist holds on to. */
  assisted: Unit | null = null;
  private readonly chainTimer = [0, 0, 0, 0];
  assist: number;
  /** Sniper mode: no aim assist, shots go exactly where the player points. */
  precise = false;
  /** Part of the mech under the reticle in sniper mode. */
  aimedPart: SectionId | null = null;
  /** Towers that look for the player. */
  radars: Radar[] = [];
  /** The enemy has to notice the player first, searches for him, and calls for help after a few seconds of fighting. Other missions are balanced for enemies that simply attack whoever comes near. */
  guarded = false;
  /** Seconds left of the alarm, and how often it has been raised. */
  alarm = 0;
  alarms = 0;
  private seen = false;
  private events: BattleEvent[] = [];
  private nextId = 1;
  private readonly script: MissionScript;
  private readonly enemyPower: number;
  private readonly coolingFactor: number;

  constructor(o: BattleOptions) {
    this.arena = o.arena;
    this.script = o.script;
    this.enemyPower = o.enemyPower;
    this.assist = o.assist ?? 0;
    this.random = createRandom(o.seed);
    this.coolingFactor = COOLING[o.arena.terrain.biome]!;
    this.player = createMechUnit(this.nextId++, 0, o.loadout, o.arena, o.start, o.heading, this.coolingFactor);
    this.player.player = true;
    this.units.push(this.player);
    this.script.start(this);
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
    u.tag = o.tag ?? '';
    if (o.name) u.name = o.name;
    // Enemies return to their place when they lose sight of everyone.
    if (team === 1) u.ai!.post = { x: u.mech.x, z: u.mech.z };
    this.units.push(u);
    return u;
  }

  /** Nearest place that is not taken by a building, a cliff or another unit. */
  private freeSpot(at: Vec2): Vec2 {
    for (let r = 0; r < 90; r += 6) {
      for (let a = 0; a < 6.28; a += r === 0 ? 7 : 0.7) {
        const p = { x: at.x + Math.cos(a) * r, z: at.z + Math.sin(a) * r };
        const y = this.arena.terrain.height(p.x, p.z);
        if (!this.arena.inside(p.x, p.z) || this.arena.obstacle(p.x, p.z, y, 6)) continue;
        if (this.units.some((u) => distance2d(u.mech, p) < 11)) continue;
        if ([0, 1.57, 3.14, 4.71].some((h) => !this.arena.walkable(p, h, 8, 2))) continue;
        return p;
      }
    }
    return at;
  }

  radio(text: string, from: 'command' | 'wing' = 'command'): void {
    this.events.push({ type: 'radio', text, from });
  }

  objective(id: string): Objective {
    return this.objectives.find((o) => o.id === id)!;
  }

  addObjective(o: Omit<Objective, 'state'>): void {
    this.objectives.push({ ...o, state: 'active' });
    this.events.push({ type: 'objective' });
  }

  settle(id: string, state: 'done' | 'failed'): void {
    const o = this.objective(id);
    if (o.state !== 'active') return;
    o.state = state;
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
    return this.units.filter((u) => u.team === 0 && !u.player && alive(u));
  }

  // ---- Stealth ----------------------------------------------------------------------------

  /** Run the reactor at low power, or at full power again. */
  toggleSilent(): void {
    const { player } = this;
    if (this.phase !== 'fighting' || player.shutdown || !alive(player)) return;
    player.silent = !player.silent;
    this.events.push({ type: 'silent', on: player.silent });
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
    return { state: this.alarm > 0 ? 'alarm' : stateOf(notice, spotted, search), notice: spotted ? 1 : notice, signature: signature(this.player) };
  }

  /** A noise or an explosion that guards nearby want to look at. */
  disturb(at: Vec2, radius: number, amount: number): void {
    if (!this.guarded) return;
    for (const u of this.units) {
      if (u.team !== 1 || !alive(u) || !u.ai || u.target || distance2d(u.mech, at) > radius) continue;
      // The place is only roughly known from far away.
      const blur = distance2d(u.mech, at) * 0.12;
      suspect(u.ai, { x: at.x + (this.random() * 2 - 1) * blur, z: at.z + (this.random() * 2 - 1) * blur }, amount, 0.7);
    }
  }

  private raiseAlarm(): void {
    if (this.alarm <= 0) {
      this.alarms++;
      this.events.push({ type: 'alarm' });
    }
    this.alarm = 35;
    for (const u of this.hostiles()) if (u.ai && !u.target) suspect(u.ai, this.player.mech, 0.6, 0.7);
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

  command(order: Order): void {
    if (this.wingmen.length === 0 || this.phase !== 'fighting') return;
    if (order === 'attack' && !this.player.target) {
      this.events.push({ type: 'denied', text: 'Select a target first.' });
      return;
    }
    // The same order again is only confirmed on the display.
    const known = this.wingmen.every((w) => w.ai!.order === order && (order !== 'attack' || w.target === this.player.target));
    this.events.push({ type: 'order', order });
    if (known) return;
    for (const w of this.wingmen) {
      w.ai!.order = order;
      if (order === 'attack') w.target = this.player.target;
    }
    this.radio({
      attack: 'Copy, attacking your target.', follow: 'Forming up on you.', hold: 'Holding position.', free: 'Engaging at will.',
    }[order], 'wing');
  }

  /** Target under the reticle, else the one closest to it; repeated use goes through the rest. */
  selectTarget(): void {
    const { player } = this;
    if (this.aimed && this.aimed !== player.target) {
      this.setTarget(this.aimed);
      return;
    }
    const yaw = player.mech.heading + player.mech.torsoYaw;
    const range = this.radarRange;
    const list = this.hostiles()
      .filter((u) => distance2d(u.mech, player.mech) < range)
      .map((u) => {
        const angle = Math.atan2(player.mech.x - u.mech.x, player.mech.z - u.mech.z) - yaw;
        return { u, off: Math.abs(Math.atan2(Math.sin(angle), Math.cos(angle))) };
      })
      .sort((a, b) => a.off - b.off);
    const current = list.findIndex((e) => e.u === player.target);
    this.setTarget(list[(current + 1) % Math.max(1, list.length)]?.u ?? null);
  }

  /** Switch on the flares or the shield, and the cloak on or off. */
  activate(u: Unit = this.player): void {
    if (!u.device || u.shutdown || !alive(u) || this.phase !== 'fighting') return;
    if (u.device === 'cloak') {
      // Works from a battery that drains and charges slowly, and can be switched at any time.
      if (u.active > 0) this.uncloak(u);
      else if (u.charge >= CLOAK_START) {
        u.active = u.charge * DEVICES.cloak.time;
        this.events.push({ type: 'device', unit: u });
      } else if (u.player) this.events.push({ type: 'denied', text: 'Equipment is recharging.' });
      return;
    }
    if (u.charge < 1 || u.active > 0) {
      if (u.player) this.events.push({ type: 'denied', text: 'Equipment is recharging.' });
      return;
    }
    u.charge = 0;
    u.active = DEVICES[u.device].time;
    if (u.device === 'shield') {
      u.shield = SHIELD;
      u.heat = Math.min(u.heatCap * 0.98, u.heat + 8);
    }
    this.events.push({ type: 'device', unit: u });
  }

  private uncloak(u: Unit): void {
    u.active = 0;
    this.events.push({ type: 'deviceOver', unit: u });
  }

  private stepDevice(u: Unit, dt: number): void {
    if (!u.device) return;
    if (u.active <= 0) {
      u.charge = Math.min(1, u.charge + dt / DEVICES[u.device].reload);
      return;
    }
    // Standing still, the cloak uses less than half of the energy.
    const drain = u.device === 'cloak' ? 0.4 + 0.6 * Math.min(1, Math.abs(u.mech.speed) / 22) : 1;
    u.active = u.shutdown ? 0 : Math.max(0, u.active - dt * drain);
    if (u.device === 'cloak' && !u.shutdown) u.charge = u.active / DEVICES.cloak.time;
    if (u.active === 0) this.events.push({ type: 'deviceOver', unit: u });
    if (u.device !== 'flares') return;
    // Missiles go for the hot flares, which fall behind.
    for (const p of this.projectiles) {
      if (p.target !== u) continue;
      p.target = null;
      p.aim = { x: u.mech.x + (this.random() - 0.5) * 60, y: u.mech.y + 18 + this.random() * 20, z: u.mech.z + (this.random() - 0.5) * 60 };
    }
    for (const other of this.units) if (other.target === u) other.lock = 0;
  }

  /** The enemy closest to the player, for a surprise from behind. */
  selectNearest(): void {
    const { mech } = this.player;
    this.setTarget(this.hostiles().filter((u) => distance2d(u.mech, mech) < this.radarRange).sort((a, b) => distance2d(a.mech, mech) - distance2d(b.mech, mech))[0] ?? null);
  }

  /** Distance of the nearest guided missile that is flying at the player, or null. */
  get incoming(): number | null {
    let near = Infinity;
    for (const p of this.projectiles) if (p.target === this.player) near = Math.min(near, towards(p, centre(this.player)).distance);
    return near < Infinity ? near : null;
  }

  private setTarget(u: Unit | null): void {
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
      if (u.deadFor !== null) {
        u.deadFor += dt;
        // Wrecks fall to the ground.
        const ground = this.arena.ground(u.mech.x, u.mech.z, u.mech.y);
        if (u.mech.y > ground) {
          u.mech.vy -= this.arena.gravity * dt;
          u.mech.y = Math.max(ground, u.mech.y + u.mech.vy * dt);
        }
        continue;
      }
      this.cool(u, dt);
      // An order to attack ends with the target.
      if (u.ai?.order === 'attack' && u.ai.leader && !(u.target && alive(u.target))) u.ai.order = 'follow';
      if (u.player) this.stepPlayer(u, input, dt);
      else this.stepAi(u, dt);
      this.stepDevice(u, dt);
      this.updateLock(u, dt);
      this.stepMounts(u, dt);
    }
    this.separate();
    this.stepProjectiles(dt);
    this.stepStealth(dt);
    this.units = this.units.filter((u) => u.player || (u.deadFor ?? 0) < 45);
  }

  private stepPlayer(u: Unit, input: PlayerInput, dt: number): void {
    const active = this.phase === 'fighting' && !u.shutdown;
    this.move(u, active ? this.assistControls(u, input.controls) : NO_CONTROLS, dt);
    if (u.target && !alive(u.target)) this.setTarget(null);
    this.aimPlayer();
    if (!u.target && this.aimed) this.setTarget(this.aimed);
    if (this.phase === 'fighting' && input.flush && u.coolant > 0 && u.heat > 0) {
      u.coolant = Math.max(0, u.coolant - dt * 0.3);
      u.heat = Math.max(0, u.heat - dt * 24);
      this.events.push({ type: 'flush', unit: u });
    }
    if (!active) return;
    for (let i = 0; i < 4; i++) {
      this.chainTimer[i]! -= dt;
      if (!input.fire[i]) continue;
      for (const m of u.mounts) {
        if (m.group !== i + 1 || m.cooldown > 0 || !mountAlive(u, m)) continue;
        // Machine guns keep firing all the time.
        const single = this.player.loadout!.chain?.includes(m.group) && m.spec.shot !== 'bullet';
        if (single && this.chainTimer[i]! > 0) continue;
        this.trigger(u, m);
        if (single) this.chainTimer[i] = CHAIN_GAP;
      }
    }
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
    if (u.shutdown || this.phase === 'lost') {
      this.move(u, NO_CONTROLS, dt);
      return;
    }
    const orders = think(u, this, dt);
    if (orders.aim) u.aim = orders.aim;
    this.move(u, orders.controls, dt);
    for (const m of orders.fire) this.trigger(u, m);
  }

  private move(u: Unit, controls: MechControls, dt: number): void {
    const m = u.mech;
    const before = Math.floor(m.cycle * 2);
    const limping = u.chassis.kind === 'mech' && (!sectionAlive(u, 'll') || !sectionAlive(u, 'rl'));
    const mobility = limping ? { ...u.mobility, maxSpeed: u.mobility.maxSpeed * 0.45 } : u.silent ? { ...u.mobility, maxSpeed: u.mobility.maxSpeed * 0.45 } : u.mobility;
    if (u.chassis.kind === 'air') {
      stepAircraft(m, controls, mobility, this.arena, dt);
      return;
    }
    const landing = stepMech(m, controls, mobility, this.arena, dt);
    if (landing > 0) this.events.push({ type: 'land', unit: u, speed: landing });
    if (u.chassis.kind === 'mech' && Math.floor(m.cycle * 2) !== before) {
      this.events.push({ type: 'step', unit: u });
      if (u.team === 0) this.disturb(m, footfall(u), 0.12);
    }
    if (m.thrusting) u.heat += dt * 1.5;
  }

  private cool(u: Unit, dt: number): void {
    u.heat = Math.max(0, u.heat - u.cooling * (u.shutdown ? 1.5 : u.silent ? 0.5 : 1) * dt);
    if (u.shutdown && u.heat <= u.heatCap * RESTART) {
      u.shutdown = false;
      this.events.push({ type: 'restart', unit: u });
    }
  }

  /** Find what the centre of the screen points at, so that every weapon converges there. */
  private aimPlayer(): void {
    const { mech, chassis } = this.player;
    const pose = cameraPose(mech, chassis, this.cameraMode, this.arena);
    const dir = direction(pose.yaw, pose.pitch);
    // Ignore everything between the chase camera and the front of the mech.
    const skip = this.cameraMode === 'chase' ? chassis.height * CHASE + 5 : 3;
    const origin = along(pose, dir, skip);
    const hit = this.arena.ray(origin, dir, AIM_RANGE);
    let distance = hit?.distance ?? AIM_RANGE;
    this.aimed = null;
    this.aimedBuilding = hit?.building ?? null;
    for (const u of this.units) {
      if (u.team === 0 || !alive(u)) continue;
      const t = rayUnit(origin, dir, distance, u, AIM_PAD);
      if (t !== null) {
        distance = t;
        this.aimed = u;
        this.aimedBuilding = null;
      }
    }
    this.aimDistance = distance + (this.cameraMode === 'chase' ? 5 : 3);
    this.player.aim = along(origin, dir, distance);
    this.assisted = null;
    this.aimedPart = this.precise && this.aimed?.chassis.kind === 'mech' ? hitSection(this.aimed, this.player.aim, this.random, true) : null;
    if (this.precise) return;
    const cone = ASSIST_CONE[this.assist] ?? 0;
    if (cone === 0) return;
    let best = Infinity;
    for (const u of this.units) {
      if (u.team === 0 || !alive(u)) continue;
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
    m.cooldown = m.spec.cooldown + (m.spec.salvo - 1) * m.spec.interval;
    m.pending = m.spec.salvo;
    // Firing gives a cloaked mech away.
    if (cloaked(u)) this.uncloak(u);
    if (u.team === 0) {
      u.flare = Math.min(1, u.flare + (m.spec.quiet ? 0.25 : 0.7));
      this.disturb(u.mech, loudness(m.spec), 0.5);
    }
    m.timer = 0;
    u.heat += m.spec.heat;
    if (u.player) this.record.shots[m.id] = (this.record.shots[m.id] ?? 0) + m.spec.salvo;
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
      m.cooldown = Math.max(0, m.cooldown - dt);
      if (m.pending <= 0) continue;
      if (!mountAlive(u, m)) {
        m.pending = 0;
        continue;
      }
      m.timer -= dt;
      while (m.pending > 0 && m.timer <= 0) {
        m.pending--;
        m.timer += m.spec.interval || 1;
        this.shoot(u, m);
      }
    }
  }

  private shoot(u: Unit, m: Mount): void {
    const { spec } = m;
    const from = muzzle(u, m);
    const lobbed = spec.shot === 'mortar';
    // A mortar round takes the long way, up and down again.
    // It reaches a selected target behind a hill as long as the torso faces it.
    const { target: marked } = u;
    const over = lobbed && marked && alive(marked) && Math.abs(wrapAngle(bearing(u.mech, marked.mech) - u.mech.heading - u.mech.torsoYaw)) < 0.2;
    const goal = over ? this.leadPoint(from, marked, spec.speed * 0.8) : u.player && this.assisted ? this.leadPoint(from, this.assisted, spec.shot === 'guided' ? 0 : lobbed ? spec.speed * 0.8 : spec.speed) : u.aim;
    const aim = towards(from, goal).dir;
    const wobble = () => (this.random() * 2 - 1) * spec.spread;
    const lift = spec.shot === 'guided' ? 0.38 : 0;
    const dir = towards({ x: 0, y: 0, z: 0 }, { x: aim.x + wobble(), y: aim.y + wobble() + lift, z: aim.z + wobble() }).dir;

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
      const locked = spec.shot === 'guided' && u.lock >= 1;
      this.projectiles.push({
        ...from, id: this.nextId++, spec, weapon: m.id, owner: u, dir, travelled: 0,
        target: locked ? u.target : null, aim: spec.shot === 'guided' ? { ...u.aim } : null, lob: null,
      });
      this.events.push({ type: 'fire', weapon: m.id, spec, unit: u, from, to: along(from, dir, 10) });
      return;
    }
    const hit = this.trace(from, dir, spec.range, u);
    const to = along(from, dir, hit?.distance ?? spec.range);
    this.events.push({ type: 'fire', weapon: m.id, spec, unit: u, from, to });
    if (hit) this.impact(m.id, spec, to, u, hit.unit, hit.building);
  }

  private trace(from: Vec3, dir: Vec3, length: number, owner: Unit): { distance: number; unit: Unit | null; building: Building | null } | null {
    const hit = this.arena.ray(from, dir, length);
    let distance = hit?.distance ?? null;
    let unit: Unit | null = null;
    for (const u of this.units) {
      if (u.team === owner.team || !alive(u)) continue;
      const t = rayUnit(from, dir, distance ?? length, u, HIT_PAD);
      if (t !== null) {
        distance = t;
        unit = u;
      }
    }
    return distance === null ? null : { distance, unit, building: unit ? null : hit!.building };
  }

  private stepProjectiles(dt: number): void {
    this.projectiles = this.projectiles.filter((p) => {
      if (p.aim) this.guide(p, dt);
      if (p.lob) this.lob(p);
      const length = p.spec.speed * dt;
      const hit = this.trace(p, p.dir, length, p.owner);
      if (hit) {
        this.impact(p.weapon, p.spec, along(p, p.dir, hit.distance), p.owner, hit.unit, hit.building);
        return false;
      }
      Object.assign(p, along(p, p.dir, length));
      p.travelled += length;
      if (this.intercepted(p)) return false;
      return p.travelled < p.spec.range * (p.lob ? 2.5 : p.aim ? 1.25 : 1);
    });
    for (const u of this.units) u.intercept = Math.max(0, u.intercept - dt);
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

  private impact(weapon: WeaponId, spec: WeaponSpec, at: Vec3, owner: Unit, target: Unit | null, building: Building | null): void {
    const damage = spec.damage * owner.power;
    const section = target ? hitSection(target, at, this.random, owner.player && this.precise) : null;
    const armor = section ? target!.sections[section]!.armor : 0;
    this.events.push({ type: 'impact', weapon, spec, at, owner, target, building, section, breach: armor > 0 && armor <= damage });
    if (this.phase !== 'fighting') return;
    if (owner.player && (target || building)) this.record.damage[weapon] = (this.record.damage[weapon] ?? 0) + damage;
    if (building) this.damageBuilding(building, damage);
    if (spec.blast) this.blast(weapon, spec.blast, at, owner, target, damage);
    if (!target) return;
    if (owner.player) this.record.hits[weapon] = (this.record.hits[weapon] ?? 0) + 1;
    if (target.player) this.record.damageTaken += damage;
    this.provoke(target, owner, spec);
    if (spec.burn && !(target.device === 'shield' && target.active > 0)) {
      target.heat += spec.burn;
      this.overheat(target);
    }
    this.damageUnit(target, section!, damage, owner);
  }

  /** Whoever is hit looks for the one who fired; a silenced shot only tells the direction. */
  private provoke(u: Unit, owner: Unit, spec: WeaponSpec): void {
    if (!u.ai || owner.team === u.team) return;
    u.ai.alerted = true;
    if (!this.guarded) return;
    const blur = spec.quiet ? distance2d(u.mech, owner.mech) * 0.3 : 0;
    suspect(u.ai, { x: owner.mech.x + (this.random() * 2 - 1) * blur, z: owner.mech.z + (this.random() * 2 - 1) * blur }, 0.7, 0.9);
  }

  /** Damage to enemies near an explosion, less with distance. */
  private blast(weapon: WeaponId, radius: number, at: Vec3, owner: Unit, struck: Unit | null, damage: number): void {
    for (const u of this.units) {
      if (u === struck || u.team === owner.team || !alive(u)) continue;
      const gap = Math.max(0, towards(at, { x: u.mech.x, y: clamp(at.y, u.mech.y, u.mech.y + u.chassis.height), z: u.mech.z }).distance - u.chassis.radius);
      if (gap >= radius) continue;
      const share = damage * (1 - gap / radius);
      if (owner.player) {
        this.record.damage[weapon] = (this.record.damage[weapon] ?? 0) + share;
        if (!struck) this.record.hits[weapon] = (this.record.hits[weapon] ?? 0) + 1;
      }
      if (u.player) this.record.damageTaken += share;
      this.provoke(u, owner, WEAPONS[weapon]);
      this.damageUnit(u, hitSection(u, at, this.random), share, owner);
      struck ??= u;
    }
  }

  damageBuilding(b: Building, damage: number): void {
    if (b.dead) return;
    b.hp -= damage;
    if (b.hp > 0) return;
    b.hp = 0;
    b.dead = true;
    this.arena.invalidatePaths();
    this.events.push({ type: 'collapse', building: b });
    if (b.team !== 0) this.disturb(b, 300, 0.5);
  }

  private damageUnit(u: Unit, id: SectionId, damage: number, by: Unit): void {
    const s = u.sections[id]!;
    if (s.core <= 0) return;
    if (u.device === 'shield' && u.active > 0 && u.shield > 0) {
      const taken = Math.min(u.shield, damage);
      u.shield -= taken;
      damage -= taken;
      this.events.push({ type: 'absorbed', unit: u });
      if (u.shield <= 0) {
        u.active = 0;
        this.events.push({ type: 'deviceOver', unit: u });
      }
      if (damage <= 0) return;
    }
    const absorbed = Math.min(s.armor, damage);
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
    if (id === 'ct' || id === 'head' || legless) this.destroy(u, by);
  }

  private destroy(u: Unit, by: Unit): void {
    u.deadFor = 0;
    u.mech.vy = 0;
    this.events.push({ type: 'destroyed', unit: u });
    if (u.team === 1) this.disturb(u.mech, 170, 0.5);
    if (u.player) this.finish('lost');
    else if (u.team === 0) {
      this.record.wingmenLost++;
      this.radio('I am hit, ejecting!', 'wing');
    } else if (by.player) this.record.kills++;
  }

  /** Push overlapping units apart. */
  private separate(): void {
    const list = this.units.filter((u) => alive(u));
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
        const fixed = (u: Unit) => u.chassis.kind === 'turret';
        if (!fixed(a)) this.shift(a, nx * overlap * 0.5, nz * overlap * 0.5);
        if (!fixed(b)) this.shift(b, -nx * overlap * 0.5, -nz * overlap * 0.5);
      }
    }
  }

  private shift(u: Unit, dx: number, dz: number): void {
    const m = u.mech;
    const x = m.x + dx;
    const z = m.z + dz;
    if (!this.arena.inside(x, z) || this.arena.obstacle(x, z, m.y, u.chassis.radius)) return;
    const y = this.arena.ground(x, z, m.y);
    if (y - m.y > MAX_SLOPE * Math.hypot(dx, dz) + 0.05) return;
    m.x = x;
    m.z = z;
    if (!m.airborne) m.y = y;
  }

  /** Accuracy per weapon, for the report. */
  /** What the player's weapons achieved, the most useful first. */
  weaponReport(): WeaponLine[] {
    const { shots, hits, damage } = this.record;
    return WEAPON_IDS.filter((id) => shots[id]).map((id) => ({ id, shots: shots[id]!, hits: hits[id] ?? 0, damage: damage[id] ?? 0 })).sort((a, b) => b.damage - a.damage);
  }

  accuracy(): string {
    return WEAPON_IDS.filter((id) => this.record.shots[id])
      .map((id) => `${id} ${this.record.hits[id] ?? 0}/${this.record.shots[id]} (${Math.round(this.record.damage[id] ?? 0)})`).join(', ');
  }
}

export interface WeaponLine {
  id: WeaponId;
  shots: number;
  hits: number;
  damage: number;
}
