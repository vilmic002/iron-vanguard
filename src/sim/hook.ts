import type { Building, BuildingKind } from './arena';
import type { Battle } from './battle';
import { cling, gripOf, rough, sideOf } from './climb';
import type { MechControls } from './mech';
import { alive, centre, type Unit } from './unit';
import { approach, bearing, clamp, distance2d, towards, type Vec3 } from './vec';
import { WEAPONS } from './weapons';

/** The cable: how far and how fast it flies, how it pulls, and how long it takes to be ready again. */
export const HOOK = {
  reach: 130, speed: 190, reload: 3.5, heat: 4, pull: 32,
  /** A block stops this far from the mech; the cable slips when it is this much too long. */
  near: 15, slack: 14,
  /** A hit this close below an edge takes the mech over it; anywhere else it hangs on the wall. */
  edge: 6,
  /** Seconds a head of a tower or a tall structure withstands the pull */
  tear: 0.9, topple: 1.1,
} as const;
/** Metres per second at which the winch lifts a mech, and at which it lowers and raises one that hangs: the heavier, the slower, and the heaviest not at all */
const LIFT = (tons: number): { reel: number; hang: number } | null => (tons <= 30 ? { reel: 30, hang: 8 } : tons <= 50 ? { reel: 20, hang: 6 } : tons <= 70 ? { reel: 9, hang: 3 } : null);
/** Metres per second at which a mech drags a block: here the heaviest is the best */
const TOW = (tons: number) => 4 + tons * 0.14;
/** Seconds of pulling, longer for the light ones */
const STRAIN = (tons: number) => 1.6 - tons / 120;
/** What needs a mech that the cable can lift */
const LIFTS: ReadonlySet<HookOffer> = new Set(['CLIMB', 'HANG', 'CROSS']);
/** Tall and thin, so that a mech can pull it over */
const LOOSE: ReadonlySet<BuildingKind> = new Set(['stack', 'gantry', 'crane', 'comms', 'derrick']);
/** Seconds of the fall, shared with the picture */
export const FALL = 1.7;
/** Light things that come apart */
const LIGHT: ReadonlySet<BuildingKind> = new Set(['crates', 'shed', 'crack']);

export type HookWork = 'out' | 'drag' | 'reel' | 'hang' | 'yank' | 'tear' | 'topple';
export type HookOffer = 'DRAG' | 'CLIMB' | 'HANG' | 'CROSS' | 'TOO HEAVY' | 'PULL DOWN' | 'PULL' | 'TEAR OFF' | 'BREAK' | 'TOWARDS IT';

/** The cable of the player's mech. What is lighter comes to it, and what is heavier takes it there. */
export class Hook {
  work: HookWork | null = null;
  /** Where the end of the cable is */
  tip: Vec3 = { x: 0, y: 0, z: 0 };
  charge = 1;
  private age = 0;
  private flight = 0;
  private goal: Vec3 = { x: 0, y: 0, z: 0 };
  block: Building | null = null;
  prey: Unit | null = null;
  private length = 0;
  private start: Vec3 = { x: 0, y: 0, z: 0 };
  private land: Vec3 | null = null;
  /** Where the cable holds the mech on a wall: the place, the heading towards the wall, and the building if it is one */
  private rope: { at: Vec3; face: number; wall: Building | null } | null = null;
  /** Speed of the dragged block, and seconds until it scrapes again */
  private pace = 0;
  private scrape = 0;
  /** Whether the block holds the mech back */
  private taut = false;
  /** Seconds since the block moved, to find paths anew once it lies still */
  private still = 0;
  private moved = false;
  /** Tall things on their way down */
  readonly falling: { b: Building; yaw: number; age: number }[] = [];
  /** Blocks that have lost the ground below them, and their speed */
  private readonly dropping = new Map<Building, number>();

  /** Shoulder from which the cable leaves */
  static origin({ mech, chassis }: Unit): Vec3 {
    const yaw = mech.heading + mech.torsoYaw;
    const side = -chassis.radius * 0.8;
    return { x: mech.x + side * Math.cos(yaw), y: mech.y + chassis.hip * 1.35, z: mech.z - side * Math.sin(yaw) };
  }

  /** Weighs less than the player's mech, or stands on wheels */
  private light(b: Battle, u: Unit): boolean {
    return u.chassis.kind !== 'mech' || u.chassis.tons < b.player.chassis.tons || u.fallen !== null;
  }

  /** What would happen if the cable were fired now, for the display. */
  offer(b: Battle): HookOffer | null {
    const { player } = b;
    const u = b.aimed ?? (b.assisted && distance2d(b.assisted.mech, player.mech) < 60 ? b.assisted : null);
    const far = towards(Hook.origin(player), u ? centre(u) : player.aim).distance;
    if (far > HOOK.reach) return null;
    if (u) return u.chassis.kind === 'turret' ? 'TEAR OFF' : u.chassis.kind === 'air' ? 'PULL DOWN' : this.light(b, u) ? 'PULL' : 'TOWARDS IT';
    const o = b.aimedBuilding;
    if (o?.kind === 'block') return 'DRAG';
    if (o && LOOSE.has(o.kind) && !o.lying) return 'PULL DOWN';
    if (o && LIGHT.has(o.kind)) return 'BREAK';
    if (o && (o.kind === 'door' || o.kind === 'gate')) return null;
    return this.lift(b, player.aim, o);
  }

  /** What the cable would do with the mech itself at a place that holds. */
  private lift(b: Battle, at: Vec3, o: Building | null): HookOffer | null {
    const { mech, chassis } = b.player;
    const land = this.landing(b, at);
    if (!land && !this.wall(b, at, o)) return null;
    if (!LIFT(chassis.tons)) return 'TOO HEAVY';
    return !land ? 'HANG' : land.y - mech.y > 3 ? 'CLIMB' : 'CROSS';
  }

  /** The wall at a place on which one could hang */
  private wall(b: Battle, at: Vec3, o: Building | null): { at: Vec3; face: number; wall: Building | null } | null {
    const { arena, player: { mech, chassis } } = b;
    if (at.y - arena.ground(mech.x, mech.z, mech.y) < chassis.hip * 1.35 + 3 || arena.terrain.indoors(at.x, at.z, at.y - 1)) return null;
    if (o) return { at: { ...at }, face: sideOf(o, at.x, at.z).face, wall: o };
    const [i, j] = [arena.footing(at.x - 2, at.z) - arena.footing(at.x + 2, at.z), arena.footing(at.x, at.z - 2) - arena.footing(at.x, at.z + 2)];
    return Math.hypot(i, j) / 4 < 0.8 ? null : { at: { ...at }, face: Math.atan2(i, j), wall: null };
  }

  /** How far the body of the mech, with the pilot in it, reaches towards the wall */
  private nose(b: Battle): number {
    const { radius, eye } = b.player.chassis;
    return Math.max(radius + 0.5, 1 - eye.z);
  }

  /** Whether some part of the mech would be inside the wall there. Rock leans outwards the lower one gets. */
  private stuck(b: Battle, x: number, z: number, y: number): boolean {
    const { arena, player: { chassis } } = b;
    const { face } = this.rope!;
    const near = this.nose(b);
    return arena.terrain.height(x, z) > y + 0.5 || arena.terrain.height(x - Math.sin(face) * near, z - Math.cos(face) * near) > y + chassis.hip || !!arena.obstacle(x, z, y, chassis.radius * 0.9);
  }

  /** Where a mech hangs in front of its wall at a height: as close as the rock lets it */
  private beside(b: Battle, y: number): { x: number; z: number } {
    const { at, face } = this.rope!;
    const { radius } = b.player.chassis;
    const near = this.nose(b);
    for (let k = near; k < near + 26; k += 0.5) {
      const [x, z] = [at.x + Math.sin(face) * k, at.z + Math.cos(face) * k];
      if (!this.stuck(b, x, z, y)) return { x, z };
    }
    return { x: at.x + Math.sin(face) * radius, z: at.z + Math.cos(face) * radius };
  }

  /** Fire the cable, or let go of what hangs on it. */
  use(b: Battle): void {
    if (b.phase !== 'fighting' || b.player.shutdown || !alive(b.player)) return;
    if (this.work && this.work !== 'hang') return this.release(b);
    // From the wall it goes on to the next one, or down.
    const offer = this.offer(b);
    if (this.work) {
      const { at } = this.rope!;
      const { aim } = b.player;
      const elsewhere = aim.y > at.y + 6 || distance2d(at, aim) > 8;
      if (!elsewhere || !offer || !LIFTS.has(offer)) return this.release(b);
    }
    if (offer === 'TOO HEAVY') return b.report({ type: 'denied', text: 'Your mech is too heavy for the winch.' });
    if (this.charge < 1) return b.report({ type: 'denied', text: 'Still recharging.' });
    const { player } = b;
    const u = b.aimed ?? (b.assisted && distance2d(b.assisted.mech, player.mech) < 60 ? b.assisted : null);
    const from = Hook.origin(player);
    const to = u ? centre(u) : { ...player.aim };
    const { distance } = towards(from, to);
    if (distance > HOOK.reach) return b.report({ type: 'denied', text: 'Too far for the cable.' });
    Object.assign(this, { work: 'out', tip: { ...from }, start: from, goal: to, age: 0, charge: 0, flight: distance / HOOK.speed, prey: u, block: u ? null : b.aimedBuilding, land: null });
    player.heat = Math.min(player.heatCap * 0.98, player.heat + HOOK.heat);
    b.report({ type: 'hook', at: from, what: 'fire' });
  }

  release(b: Battle, text?: string): void {
    if (!this.work) return;
    const { mech } = b.player;
    if (this.work === 'reel') mech.vy = Math.max(mech.vy, -4);
    if (this.rope && mech.hang !== null) Object.assign(mech, { airborne: true, vx: 0, vy: 0, vz: 0 });
    mech.hang = null;
    this.rope = null;
    if (this.block && this.moved) this.settle(b);
    this.work = null;
    this.prey = this.block = this.land = null;
    this.charge = 0;
    if (text) b.report({ type: 'notice', text });
    b.report({ type: 'hook', at: { ...this.tip }, what: 'back' });
  }

  private settle(b: Battle): void {
    this.moved = false;
    b.arena.invalidatePaths();
  }

  /** Where the mech would come down if it hauled itself to a point: on top of the edge that was hit, never far below it. */
  private landing(b: Battle, at: Vec3): Vec3 | null {
    const { arena, player } = b;
    const { mech, chassis } = player;
    const far = distance2d(mech, at) || 1;
    const [dx, dz] = [(at.x - mech.x) / far, (at.z - mech.z) / far];
    const inside = arena.terrain.indoors(at.x, at.z, at.y - 1);
    if (far < 9 && at.y - mech.y < 6) return null;
    for (let s = 0; s <= 27; s += 3) {
      const [x, z] = [at.x + dx * s, at.z + dz * s];
      if (!arena.inside(x, z) || arena.terrain.works?.closed?.(x, z)) continue;
      const y = inside ? arena.terrain.height(x, z) : Math.max(arena.ground(x, z, 1e4), arena.footing(x, z));
      if (y - at.y > HOOK.edge && y - mech.y > 3) return null;
      if (y < at.y - 5 || y - mech.y > HOOK.reach * 0.75) continue;
      const level = (a: number, c: number) => (inside ? arena.terrain.height(a, c) : arena.ground(a, c, y + 2));
      // Level enough to stand on, and with room for the shoulders
      const r = 2.5;
      if ([[r, 0], [-r, 0], [0, r], [0, -r]].some(([i, j]) => Math.abs(level(x + i!, z + j!) - y) > r * 0.95)) continue;
      if (arena.obstacle(x, z, y, chassis.radius) || arena.cramped(x, z, y, chassis.radius, chassis.height)) continue;
      return { x, y, z };
    }
    return null;
  }

  /** The end of the cable has arrived. */
  private grip(b: Battle): void {
    const { player } = b;
    b.report({ type: 'hook', at: { ...this.goal }, what: 'hit' });
    this.age = 0;
    if (this.prey) {
      if (!alive(this.prey)) return this.release(b);
      if (this.prey.chassis.kind === 'turret') this.work = 'tear';
      else if (this.light(b, this.prey)) this.work = 'yank';
      else {
        // Pulled towards the heavier one, to stop right in front of it
        const { mech, chassis } = this.prey;
        const gap = distance2d(mech, player.mech);
        const k = Math.max(0, gap - chassis.radius - player.chassis.radius - 4) / gap;
        const [x, z] = [player.mech.x + (mech.x - player.mech.x) * k, player.mech.z + (mech.z - player.mech.z) * k];
        this.haul(b, { x, y: b.arena.ground(x, z, Math.max(mech.y, player.mech.y) + 2), z });
      }
      return;
    }
    const { block } = this;
    if (block?.kind === 'block') {
      this.work = 'drag';
      this.length = Math.max(HOOK.near, distance2d(player.mech, block));
      this.pace = this.scrape = 0;
      return;
    }
    if (block && LOOSE.has(block.kind) && !block.lying) {
      this.work = 'topple';
      return;
    }
    if (block && LIGHT.has(block.kind)) {
      b.damageBuilding(block, block.kind === 'crack' ? 60 : 200);
      return this.release(b);
    }
    this.block = null;
    const shut = block && (block.kind === 'door' || block.kind === 'gate');
    const land = shut ? null : this.landing(b, this.goal);
    if (land) {
      this.rope = null;
      player.mech.hang = null;
      return this.haul(b, land);
    }
    const rope = shut ? null : this.wall(b, this.goal, block);
    if (rope) {
      this.rope = rope;
      player.mech.hang = null;
      const y = rope.at.y - player.chassis.hip * 1.35;
      return this.haul(b, { ...this.beside(b, y), y });
    }
    b.report({ type: 'notice', text: 'NOTHING TO HOLD ON TO' });
    // It still hangs on the old place.
    if (this.rope) this.work = 'hang';
    else this.release(b);
  }

  private haul(b: Battle, land: Vec3): void {
    const { mech, chassis } = b.player;
    const lift = LIFT(chassis.tons);
    if (!lift) return this.release(b, 'TOO HEAVY FOR THE WINCH');
    Object.assign(mech, { cling: null, vault: null });
    this.work = 'reel';
    this.age = 0;
    this.start = { x: mech.x, y: mech.y, z: mech.z };
    this.land = land;
    this.flight = Math.max(0.35, towards(this.start, land).distance / lift.reel);
    mech.airborne = true;
  }

  /** One step of the mech while it hangs on the cable. Returns false when it moves by itself. */
  carry(b: Battle, c: MechControls, dt: number): boolean {
    if (this.rope && (this.work === 'hang' || this.work === 'out')) return this.dangle(b, c, dt);
    if (this.work !== 'reel' || !this.land) return false;
    const { arena, player: { mech, chassis } } = b;
    this.age += dt;
    const t = Math.min(1, this.age / this.flight);
    const { start, land } = this;
    const rise = land.y - start.y;
    // Up along the wall first, then over the edge
    const flat = rise > 6 ? t ** 1.7 : t;
    const up = rise > 6 ? Math.min(1, t * 1.35) : t;
    const before = { x: mech.x, y: mech.y, z: mech.z };
    const [x, z] = [start.x + (land.x - start.x) * flat, start.z + (land.z - start.z) * flat];
    if (this.rope) return this.rise(b, t, dt);
    let y = start.y + rise * up + 4 * up * (1 - t) * 1.2;
    const inside = arena.terrain.indoors(mech.x, mech.z, mech.y);
    if (inside) y = Math.min(y, arena.terrain.ceiling(x, z, mech.y) - chassis.height - 0.3);
    y = Math.max(y, inside ? arena.terrain.height(x, z) : arena.ground(x, z, y + 3));
    if (arena.cramped(x, z, y, 0, 0)) {
      this.release(b);
      return true;
    }
    Object.assign(mech, { x, y, z, airborne: true, thrusting: false, vx: (x - before.x) / dt, vy: (y - before.y) / dt, vz: (z - before.z) / dt });
    if (t < 1) return true;
    Object.assign(mech, { vx: mech.vx * 0.25, vy: -3, vz: mech.vz * 0.25 });
    if (this.prey && alive(this.prey)) {
      this.prey.stagger = Math.max(this.prey.stagger, 1.2);
      b.report({ type: 'staggered', unit: this.prey });
    }
    this.release(b);
    return true;
  }

  /** On the way to a place on a wall: straight there, and up along the wall wherever it stands out. */
  private rise(b: Battle, t: number, dt: number): boolean {
    const { mech } = b.player;
    const { start } = this;
    const land = this.land!;
    const k = t * t * (3 - 2 * t);
    const y = start.y + (land.y - start.y) * k;
    let [x, z] = [start.x + (land.x - start.x) * k, start.z + (land.z - start.z) * k];
    if (this.stuck(b, x, z, y)) ({ x, z } = this.beside(b, y));
    const most = 40 * dt;
    [x, z] = [clamp(x, mech.x - most, mech.x + most), clamp(z, mech.z - most, mech.z + most)];
    Object.assign(mech, { x, y, z, airborne: true, thrusting: false, vx: 0, vy: 0, vz: 0, speed: 0 });
    if (t < 1) return true;
    Object.assign(mech, { airborne: false, hang: this.rope!.face });
    this.work = 'hang';
    this.land = null;
    b.report({ type: 'claw', unit: b.player, last: false });
    return true;
  }

  /** On the wall: the stick raises and lowers the mech and turns it; whoever has claws goes on from the end of the cable. */
  private dangle(b: Battle, c: MechControls, dt: number): boolean {
    const { arena, player } = b;
    const { mech, chassis } = player;
    const { at, face, wall } = this.rope!;
    if (c.jets) {
      this.release(b);
      Object.assign(mech, { vx: Math.sin(face) * 9, vy: 7, vz: Math.cos(face) * 9, rest: 0.8 });
      return false;
    }
    if (wall?.dead) {
      this.release(b, 'THE WALL IS GONE');
      return false;
    }
    mech.heading -= c.turn * chassis.turnRate * 0.7 * dt;
    const top = at.y - chassis.hip * 1.35;
    const push = Math.abs(c.throttle) > 0.15 ? c.throttle : 0;
    if (push > 0.4 && mech.y >= top - 0.05 && this.work === 'hang' && wall && gripOf(player) && rough(b, player, wall)) {
      this.release(b);
      cling(b, player, wall);
      return true;
    }
    mech.y = Math.min(top, mech.y + push * LIFT(chassis.tons)!.hang * dt);
    const { x, z } = this.beside(b, mech.y);
    mech.x = approach(mech.x, x, 12 * dt);
    mech.z = approach(mech.z, z, 12 * dt);
    const floor = arena.ground(mech.x, mech.z, mech.y);
    if (push < 0 && mech.y <= floor + 0.05) {
      this.release(b);
      Object.assign(mech, { y: floor, airborne: false });
    }
    return true;
  }

  step(b: Battle, dt: number): void {
    const { player } = b;
    if (!this.work || this.work === 'hang') this.charge = Math.min(1, this.charge + dt / HOOK.reload);
    if (this.work && (player.shutdown || !alive(player))) this.release(b);
    this.age += this.work === 'reel' ? 0 : dt;
    const from = Hook.origin(player);
    if (this.work === 'out') {
      const k = Math.min(1, this.age / this.flight);
      if (this.prey) this.goal = centre(this.prey);
      this.tip = { x: from.x + (this.goal.x - from.x) * k, y: from.y + (this.goal.y - from.y) * k, z: from.z + (this.goal.z - from.z) * k };
      if (k === 1) this.grip(b);
    } else if (this.work === 'reel') this.tip = this.prey ? centre(this.prey) : this.goal;
    else if (this.work === 'hang') this.tip = this.rope!.at;
    else if (this.work === 'yank') this.yank(b, dt);
    else if (this.work === 'tear') {
      const { prey } = this;
      this.tip = prey ? { ...centre(prey) } : this.tip;
      if (!prey || !alive(prey)) this.release(b);
      else if (this.age > HOOK.tear * STRAIN(player.chassis.tons)) {
        b.hurt(prey, prey.sections.head ? 'head' : 'ct', 200, player);
        this.release(b, 'TORN OFF');
      }
    } else if (this.work === 'topple') {
      const { block } = this;
      this.tip = this.goal;
      if (!block || block.dead) this.release(b);
      else if (this.age > HOOK.topple * STRAIN(player.chassis.tons)) {
        this.fell(b, block, bearing(block, player.mech));
        this.release(b, 'IT IS COMING DOWN');
      }
    } else if (this.work === 'drag') this.drag(b, dt);
    this.drop(b, dt);
    this.topple(b, dt);
  }

  private yank(b: Battle, dt: number): void {
    const { prey } = this;
    const { player } = b;
    if (!prey || !alive(prey)) return this.release(b);
    this.tip = centre(prey);
    prey.stagger = Math.max(prey.stagger, 0.3);
    if (prey.chassis.kind === 'air') {
      // Faster down than its engine can lift it
      prey.mech.y -= (HOOK.pull + 22) * dt;
      if (prey.mech.y > b.arena.ground(prey.mech.x, prey.mech.z, prey.mech.y) + 4 && this.age < 4) return;
      b.hurt(prey, 'ct', 200, player);
      return this.release(b, 'BROUGHT DOWN');
    }
    const gap = distance2d(prey.mech, player.mech) - prey.chassis.radius - player.chassis.radius;
    const { dir } = towards({ ...prey.mech, y: 0 }, { ...player.mech, y: 0 });
    const before = { x: prey.mech.x, z: prey.mech.z };
    for (let left = Math.min(HOOK.pull * dt, Math.max(0, gap - 4)); left > 0; left -= 0.5) b.shift(prey, dir.x * Math.min(0.5, left), dir.z * Math.min(0.5, left));
    const caught = distance2d(before, prey.mech) < 0.02 && this.age > 0.3;
    if (gap > 5 && !caught && this.age < 4.5) return;
    prey.stagger = prey.chassis.kind === 'mech' ? 2 : 3.2;
    b.report({ type: 'staggered', unit: prey });
    if (prey.chassis.kind !== 'mech') b.hurt(prey, 'ct', 5, player);
    this.release(b);
  }

  // ---- Blocks -----------------------------------------------------------------------------

  private drag(b: Battle, dt: number): void {
    const { block } = this;
    if (!block || block.dead) return this.release(b);
    const { mech, chassis } = b.player;
    const tow = TOW(chassis.tons);
    this.length = Math.max(HOOK.near, this.length - tow * 0.5 * dt);
    this.tip = { x: block.x, y: block.y + block.h * 0.55, z: block.z };
    const far = distance2d(mech, block);
    if (far > this.length + HOOK.slack || Math.abs(mech.y - block.y) > 45) return this.release(b, 'THE CABLE SLIPPED');
    this.taut = far > this.length;
    // It takes a moment until so much weight moves.
    this.pace = this.taut ? Math.min(tow, this.pace + (tow / 1.3) * dt) : Math.max(0, this.pace - tow * 2 * dt);
    const pull = Math.min(far - this.length, this.pace * dt);
    if (pull > 0.001 && !this.dropping.has(block)) {
      const [dx, dz] = [((mech.x - block.x) / far) * pull, ((mech.z - block.z) / far) * pull];
      // Along the wall when it cannot go straight on
      if (this.slide(b, block, dx, dz) || this.slide(b, block, dx, 0) || this.slide(b, block, 0, dz)) {
        this.still = 0;
        this.moved = true;
        if ((this.scrape -= dt) <= 0) {
          this.scrape = 0.3;
          b.report({ type: 'hook', at: { x: block.x, y: block.y + 0.5, z: block.z }, what: 'drag' });
        }
        return;
      }
    }
    if ((this.still += dt) > 0.4 && this.moved) this.settle(b);
  }

  /** Height at which a block would rest at a place: on the highest thing below it */
  private rest(b: Battle, o: Building, x: number, z: number): number {
    const r = Math.min(o.w, o.d) * 0.36;
    let y = -Infinity;
    for (const [i, j] of [[0, 0], [r, r], [-r, r], [r, -r], [-r, -r]] as const) {
      const h = b.arena.footing(x + i, z + j);
      y = Math.max(y, o.bridge && h === o.y + o.h ? b.arena.terrain.height(x + i, z + j) : h);
    }
    return y;
  }

  private slide(b: Battle, o: Building, dx: number, dz: number): boolean {
    const length = Math.hypot(dx, dz);
    if (length < 1e-4) return false;
    const [x, z] = [o.x + dx, o.z + dz];
    if (!b.arena.inside(x, z) || b.arena.jammed(o, x, z)) return false;
    o.bridge = false;
    const y = this.rest(b, o, x, z);
    if (y - o.y > length * 1.1 + 0.05) return false;
    o.x = x;
    o.z = z;
    if (o.y - y > 1.2) this.dropping.set(o, 0);
    else o.y = y;
    b.arena.sort(o);
    b.report({ type: 'moved', building: o });
    return true;
  }

  /** Blocks fall into holes, and onto whoever stands there. */
  private drop(b: Battle, dt: number): void {
    for (const [o, speed] of this.dropping) {
      const v = speed + b.arena.gravity * 1.4 * dt;
      const floor = this.rest(b, o, o.x, o.z);
      this.dropping.set(o, v);
      o.y = Math.max(floor, o.y - v * dt);
      b.report({ type: 'moved', building: o });
      if (o.y > floor) continue;
      this.dropping.delete(o);
      const at = { x: o.x, y: o.y + 1, z: o.z };
      b.report({ type: 'thud', at, weight: 1 });
      for (const u of b.units) {
        if (!alive(u) || u.player || distance2d(u.mech, o) > o.w * 0.6 + u.chassis.radius || Math.abs(u.mech.y - o.y) > 12) continue;
        b.hurt(u, 'ct', 60, b.player);
      }
      // In a hole its top becomes part of the way.
      const around = [[16, 0], [-16, 0], [0, 16], [0, -16]].map(([i, j]) => b.arena.terrain.height(o.x + i!, o.z + j!)).sort((p, q) => q - p);
      o.bridge = Math.abs(around[1]! - (o.y + o.h)) < 2.4;
      b.arena.invalidatePaths();
    }
  }

  // ---- Tall things ------------------------------------------------------------------------

  /** Start the fall of something tall towards a direction. */
  fell(b: Battle, o: Building, yaw: number): void {
    if (o.lying || o.dead || this.falling.some((f) => f.b === o)) return;
    this.falling.push({ b: o, yaw: o.falls ?? yaw, age: 0 });
    b.report({ type: 'topple', building: o, yaw: o.falls ?? yaw });
  }

  private topple(b: Battle, dt: number): void {
    for (const f of [...this.falling]) {
      f.age += dt;
      if (f.age < FALL) continue;
      this.falling.splice(this.falling.indexOf(f), 1);
      this.crash(b, f.b, f.yaw);
    }
  }

  /** It hits the ground: whatever is below suffers, and a derrick stays there as a bridge. */
  private crash(b: Battle, o: Building, yaw: number): void {
    const { arena } = b;
    const [dx, dz] = [-Math.sin(yaw), -Math.cos(yaw)];
    const foot = { x: o.x, y: o.y, z: o.z };
    const [long, thick, wide] = [o.h, Math.min(o.w, o.d), Math.max(o.w, o.d)];
    const tip = arena.terrain.height(foot.x + dx * long, foot.z + dz * long);
    const bridge = o.falls !== null;
    const top = bridge ? Math.max(foot.y, tip) + 0.7 : foot.y + thick * 0.8;
    Object.assign(o, {
      x: foot.x + (dx * long) / 2, z: foot.z + (dz * long) / 2, y: top - thick, w: wide, d: long, h: thick, yaw, cos: Math.cos(yaw), sin: Math.sin(yaw), turned: false,
      lying: { ...foot, y: top - thick / 2, yaw }, bridge, hangs: bridge,
    });
    arena.sort(o);
    for (const u of b.units) {
      if (!alive(u)) continue;
      const [ax, az] = [u.mech.x - foot.x, u.mech.z - foot.z];
      const on = ax * dx + az * dz;
      if (on < 4 || on > long + 3 || Math.abs(ax * dz - az * dx) > thick / 2 + u.chassis.radius || u.mech.y > top + 6 || u.mech.y < top - thick - 8) continue;
      b.hurt(u, 'ct', u.player ? 10 : 55, b.player);
      u.stagger = Math.max(u.stagger, 2);
    }
    for (let s = 6; s < long; s += 8) {
      const at = { x: foot.x + dx * s, y: 0, z: foot.z + dz * s };
      at.y = arena.terrain.height(at.x, at.z) + 0.5;
      if (s % 16 < 8) b.report({ type: 'thud', at: { ...at, y: Math.max(at.y, top - thick) }, weight: 0.7 });
      b.infantry.hit(b, at, { ...WEAPONS.mortar, blast: thick * 0.7 }, b.player);
      const under = arena.obstacle(at.x, at.z, at.y, 0);
      if (under && under !== o && under.kind !== 'block') b.damageBuilding(under, 220);
    }
    if (bridge) arena.invalidatePaths();
    else b.damageBuilding(o, o.hp);
  }

  /** How fast a mech walks with something on the cable: no faster than what it drags */
  load(u: Unit): number {
    return this.work === 'drag' ? (this.taut ? Math.min(0.9, TOW(u.chassis.tons) / u.mobility.maxSpeed) : 0.8) : this.work === 'yank' || this.work === 'tear' || this.work === 'topple' ? clamp(1 - this.age, 0.3, 1) : 1;
  }
}
