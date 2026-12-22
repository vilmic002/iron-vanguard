import { createAi, pathClear, think, type AiState } from './ai';
import {
  MECH_RADIUS, along, cameraPose, direction, distance2d, rayMech, rayTerrain, torsoPoint, towards,
  type CameraMode, type Vec3,
} from './geometry';
import { MECH, NO_CONTROLS, STRIDE, createMech, stepMech, type MechControls, type MechState } from './mech';
import type { Terrain } from './terrain';
import { HEAT, WEAPONS, WEAPON_IDS, type WeaponId } from './weapons';

export interface Unit {
  id: number;
  player: boolean;
  mech: MechState;
  armor: number;
  maxArmor: number;
  heat: number;
  shutdown: boolean;
  cooldowns: Record<WeaponId, number>;
  aim: Vec3;
  /** Missiles of the current salvo still to be launched. */
  salvo: number;
  salvoTimer: number;
  /** Seconds since destruction; null while alive. */
  deadFor: number | null;
  ai: AiState | null;
}

export interface Projectile {
  id: number;
  weapon: 'cannon' | 'missiles';
  owner: Unit;
  position: Vec3;
  dir: Vec3;
  travelled: number;
}

export type BattleEvent =
  | { type: 'step'; unit: Unit }
  | { type: 'fire'; weapon: WeaponId; unit: Unit; from: Vec3; to: Vec3 }
  | { type: 'impact'; weapon: WeaponId; at: Vec3; owner: Unit; target: Unit | null }
  | { type: 'shutdown' | 'restart' | 'destroyed'; unit: Unit }
  | { type: 'wave' | 'waveCleared' | 'won' | 'lost' };

export interface PlayerInput {
  controls: MechControls;
  fire: Record<WeaponId, boolean>;
}

export const NO_INPUT: PlayerInput = {
  controls: NO_CONTROLS,
  fire: { laser: false, cannon: false, missiles: false },
};

export const PLAYER_ARMOR = 200;
export const ENEMY_ARMOR = 85;
const ENEMY_DAMAGE = 0.25;
/** Number of enemies in each wave. */
export const WAVES = [1, 2, 3] as const;
const WAVE_BREAK = 6;
/** Share of full armor repaired between waves. */
const REPAIR = 0.25;
const AIM_RANGE = 450;
/** Tolerance for aiming; shots get slightly more, so whatever the reticle marks is really hit. */
const AIM_PAD = 0.4;
const HIT_PAD = 0.5;

export class Battle {
  readonly player: Unit;
  units: Unit[] = [];
  projectiles: Projectile[] = [];
  /** Events since the last call to `takeEvents`. */
  private events: BattleEvent[] = [];
  phase: 'fighting' | 'won' | 'lost' = 'fighting';
  /** Current wave, counted from one; zero before the first. */
  wave = 0;
  waveTimer = 3;
  time = 0;
  cameraMode: CameraMode = 'chase';
  /** Enemy under the reticle. */
  target: Unit | null = null;
  readonly record = {
    shots: { laser: 0, cannon: 0, missiles: 0 },
    hits: { laser: 0, cannon: 0, missiles: 0 },
    shutdowns: 0,
    kills: 0,
  };
  private nextId = 1;
  private randomState: number;

  constructor(readonly terrain: Terrain, seed = 1) {
    this.randomState = (Math.abs(Math.floor(seed)) % 2147483646) + 1;
    this.player = this.createUnit(true, createMech(terrain));
    this.units.push(this.player);
  }

  private readonly random = (): number =>
    (this.randomState = (this.randomState * 16807) % 2147483647) / 2147483647;

  get enemiesLeft(): number {
    return this.units.filter((u) => !u.player && u.deadFor === null).length;
  }

  takeEvents(): BattleEvent[] {
    const events = this.events;
    this.events = [];
    return events;
  }

  private createUnit(player: boolean, mech: MechState): Unit {
    const maxArmor = player ? PLAYER_ARMOR : ENEMY_ARMOR;
    return {
      id: this.nextId++, player, mech, armor: maxArmor, maxArmor, heat: 0, shutdown: false,
      cooldowns: { laser: 0, cannon: 0, missiles: 0 },
      aim: along({ x: mech.x, y: mech.y + 6, z: mech.z }, direction(mech.heading, 0), 100),
      salvo: 0, salvoTimer: 0, deadFor: null, ai: player ? null : createAi(this.random),
    };
  }

  step(input: PlayerInput, dt: number): void {
    if (this.phase === 'fighting') {
      this.time += dt;
      this.updateWaves(dt);
    }
    for (const u of this.units) {
      if (u.deadFor !== null) {
        u.deadFor += dt;
        continue;
      }
      this.cool(u, dt);
      if (u.player) this.stepPlayer(u, input, dt);
      else this.stepEnemy(u, dt);
      this.launchSalvo(u, dt);
    }
    this.separate();
    this.stepProjectiles(dt);
  }

  private stepPlayer(u: Unit, input: PlayerInput, dt: number): void {
    this.move(u, u.shutdown ? NO_CONTROLS : input.controls, dt);
    this.aimPlayer();
    if (u.shutdown || this.phase !== 'fighting') return;
    for (const id of WEAPON_IDS) if (input.fire[id]) this.fire(u, id);
  }

  private stepEnemy(u: Unit, dt: number): void {
    if (u.shutdown || this.player.deadFor !== null) {
      this.move(u, NO_CONTROLS, dt);
      return;
    }
    const orders = think(
      u, this.player, u.ai!, this.terrain, this.random, () => this.lineOfFire(u, this.player), dt,
    );
    u.aim = orders.aim;
    this.move(u, orders.controls, dt);
    if (orders.fire) this.fire(u, orders.fire);
  }

  private move(u: Unit, controls: MechControls, dt: number): void {
    const before = Math.floor(u.mech.walked / (STRIDE / 2));
    stepMech(u.mech, controls, this.terrain, dt);
    if (Math.floor(u.mech.walked / (STRIDE / 2)) !== before) this.events.push({ type: 'step', unit: u });
  }

  private cool(u: Unit, dt: number): void {
    u.heat = Math.max(0, u.heat - (u.shutdown ? HEAT.shutdownCooling : HEAT.cooling) * dt);
    for (const id of WEAPON_IDS) u.cooldowns[id] = Math.max(0, u.cooldowns[id] - dt);
    if (u.shutdown && u.heat <= HEAT.restart) {
      u.shutdown = false;
      this.events.push({ type: 'restart', unit: u });
    }
  }

  /** Find what the centre of the screen points at, so that every weapon converges there. */
  private aimPlayer(): void {
    const m = this.player.mech;
    const pose = cameraPose(m, this.cameraMode, this.terrain);
    const dir = direction(pose.yaw, pose.pitch);
    // Ignore everything between the chase camera and the front of the mech.
    const skip = this.cameraMode === 'chase' ? 22 : 4;
    const origin = along(pose, dir, skip);
    let distance = rayTerrain(origin, dir, AIM_RANGE, this.terrain) ?? AIM_RANGE;
    this.target = null;
    for (const u of this.units) {
      if (u.player || u.deadFor !== null) continue;
      const hit = rayMech(origin, dir, distance, u.mech, AIM_PAD);
      if (hit !== null) {
        distance = hit;
        this.target = u;
      }
    }
    this.player.aim = along(origin, dir, distance);
  }

  private lineOfFire(from: Unit, to: Unit): boolean {
    const a = { x: from.mech.x, y: from.mech.y + 7, z: from.mech.z };
    const b = { x: to.mech.x, y: to.mech.y + 6, z: to.mech.z };
    const { dir, distance } = towards(a, b);
    return rayTerrain(a, dir, distance, this.terrain) === null;
  }

  private fire(u: Unit, id: WeaponId): void {
    if (u.cooldowns[id] > 0 || u.shutdown) return;
    const spec = WEAPONS[id];
    u.cooldowns[id] = spec.cooldown;
    u.heat += spec.heat;
    if (u.player) this.record.shots[id] += spec.salvo;

    if (id === 'laser') this.fireLaser(u);
    else if (id === 'cannon') this.launch(u, id);
    else {
      u.salvo = spec.salvo;
      u.salvoTimer = 0;
    }
    if (u.heat >= HEAT.max) {
      u.heat = HEAT.max;
      u.shutdown = true;
      if (u.player) this.record.shutdowns++;
      this.events.push({ type: 'shutdown', unit: u });
    }
  }

  private fireLaser(u: Unit): void {
    const spec = WEAPONS.laser;
    const from = torsoPoint(u.mech, spec.muzzle);
    const { dir } = towards(from, u.aim);
    let distance = rayTerrain(from, dir, spec.range, this.terrain);
    let target: Unit | null = null;
    for (const other of this.units) {
      if (other.player === u.player || other.deadFor !== null) continue;
      const hit = rayMech(from, dir, distance ?? spec.range, other.mech, HIT_PAD);
      if (hit !== null) {
        distance = hit;
        target = other;
      }
    }
    const to = along(from, dir, distance ?? spec.range);
    this.events.push({ type: 'fire', weapon: 'laser', unit: u, from, to });
    if (distance !== null) this.impact('laser', to, u, target);
  }

  private launchSalvo(u: Unit, dt: number): void {
    if (u.salvo <= 0 || u.deadFor !== null) return;
    u.salvoTimer -= dt;
    if (u.salvoTimer > 0) return;
    u.salvoTimer = 0.08;
    u.salvo--;
    this.launch(u, 'missiles');
  }

  private launch(u: Unit, weapon: 'cannon' | 'missiles'): void {
    const spec = WEAPONS[weapon];
    const from = torsoPoint(u.mech, spec.muzzle);
    const { dir } = towards(from, u.aim);
    const wobble = () => (this.random() * 2 - 1) * spec.spread;
    const spread = { x: dir.x + wobble(), y: dir.y + wobble(), z: dir.z + wobble() };
    const shot = towards({ x: 0, y: 0, z: 0 }, spread).dir;
    this.projectiles.push({
      id: this.nextId++, weapon, owner: u, position: { ...from }, dir: shot, travelled: 0,
    });
    this.events.push({ type: 'fire', weapon, unit: u, from, to: along(from, shot, 10) });
  }

  private stepProjectiles(dt: number): void {
    this.projectiles = this.projectiles.filter((p) => {
      const spec = WEAPONS[p.weapon];
      const length = spec.speed * dt;
      let distance = rayTerrain(p.position, p.dir, length, this.terrain);
      let target: Unit | null = null;
      for (const u of this.units) {
        if (u.player === p.owner.player || u.deadFor !== null) continue;
        const hit = rayMech(p.position, p.dir, distance ?? length, u.mech, HIT_PAD);
        if (hit !== null) {
          distance = hit;
          target = u;
        }
      }
      if (distance !== null) {
        this.impact(p.weapon, along(p.position, p.dir, distance), p.owner, target);
        return false;
      }
      p.position = along(p.position, p.dir, length);
      p.travelled += length;
      return p.travelled < spec.range;
    });
  }

  private impact(weapon: WeaponId, at: Vec3, owner: Unit, target: Unit | null): void {
    this.events.push({ type: 'impact', weapon, at, owner, target });
    if (!target || this.phase !== 'fighting') return;
    if (owner.player) this.record.hits[weapon]++;
    target.armor -= WEAPONS[weapon].damage * (owner.player ? 1 : ENEMY_DAMAGE);
    if (target.armor > 0) return;

    target.armor = 0;
    target.deadFor = 0;
    target.salvo = 0;
    this.events.push({ type: 'destroyed', unit: target });
    if (target.player) {
      this.phase = 'lost';
      this.events.push({ type: 'lost' });
      return;
    }
    this.record.kills++;
    if (this.enemiesLeft > 0) return;
    if (this.wave >= WAVES.length) {
      this.phase = 'won';
      this.events.push({ type: 'won' });
    } else {
      this.waveTimer = WAVE_BREAK;
      this.player.armor = Math.min(this.player.maxArmor, this.player.armor + this.player.maxArmor * REPAIR);
      this.events.push({ type: 'waveCleared' });
    }
  }

  private updateWaves(dt: number): void {
    if (this.enemiesLeft > 0 || this.wave >= WAVES.length) return;
    this.waveTimer -= dt;
    if (this.waveTimer > 0) return;
    this.units = this.units.filter((u) => u.player);
    const count = WAVES[this.wave]!;
    this.wave++;
    for (let i = 0; i < count; i++) this.units.push(this.createUnit(false, this.spawnPoint()));
    this.events.push({ type: 'wave' });
  }

  /** A place on open ground from which an enemy can walk straight to the player. */
  private spawnPoint(): MechState {
    const p = this.player.mech;
    let fallback: MechState | null = null;
    for (let tries = 0; tries < 150; tries++) {
      const angle = this.random() * Math.PI * 2;
      // Accept closer places when the surroundings are cramped.
      const range = (140 + this.random() * 50) * (1 - tries / 300);
      const x = p.x + Math.sin(angle) * range;
      const z = p.z + Math.cos(angle) * range;
      if (Math.max(Math.abs(x), Math.abs(z)) > 325) continue;
      const mech = createMech(this.terrain, x, z, angle);
      if (this.units.some((u) => distance2d(u.mech, mech) < 25)) continue;
      if (pathClear(x, z, angle, range - 5, this.terrain)) return mech;
      if (!fallback && pathClear(x, z, angle, 30, this.terrain)) fallback = mech;
    }
    return fallback ?? createMech(this.terrain, 0, p.z > 0 ? -60 : 60, 0);
  }

  /** Push overlapping mechs apart. */
  private separate(): void {
    const alive = this.units.filter((u) => u.deadFor === null);
    for (let i = 0; i < alive.length; i++) {
      for (let j = i + 1; j < alive.length; j++) {
        const a = alive[i]!.mech;
        const b = alive[j]!.mech;
        const gap = distance2d(a, b);
        const overlap = MECH_RADIUS * 2.2 - gap;
        if (overlap <= 0) continue;
        const nx = gap > 0.01 ? (a.x - b.x) / gap : 1;
        const nz = gap > 0.01 ? (a.z - b.z) / gap : 0;
        this.shift(a, (nx * overlap) / 2, (nz * overlap) / 2);
        this.shift(b, (-nx * overlap) / 2, (-nz * overlap) / 2);
      }
    }
  }

  private shift(m: MechState, dx: number, dz: number): void {
    const y = this.terrain.height(m.x + dx, m.z + dz);
    if (y - m.y > MECH.maxSlope * Math.hypot(dx, dz) + 0.05) return;
    m.x += dx;
    m.z += dz;
    m.y = y;
  }
}
