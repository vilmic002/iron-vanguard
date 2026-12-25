import type { Building, BuildingKind } from './arena';
import type { Battle } from './battle';
import { cling, gripOf, rough, sideOf } from './climb';
import type { MechControls, MechState } from './mech';
import { alive, centre, type Unit } from './unit';
import { approach, bearing, clamp, distance2d, towards, wrapAngle, type Vec2, type Vec3 } from './vec';
import { WEAPONS } from './weapons';

/** The cable: how far and how fast it flies, how it pulls, and how long it takes to be ready again. */
export const HOOK = {
  reach: 130, speed: 190, reload: 3.5, heat: 4, pull: 32,
  /** The shortest cable with a block on it; it slips when it is this much too long. */
  near: 9, slack: 14,
  /** Tall things are pulled over only by a hit this high: a share of their height, and at most so many metres */
  high: 0.35, top: 14,
  /** A hit this close below an edge takes the mech over it; anywhere else it hangs on the wall. */
  edge: 6,
  /** Seconds a head of a tower or a tall structure withstands the pull */
  tear: 0.9, topple: 1.1,
} as const;
/**
 * The winch by weight: how many times the weight of the mech it can pull, metres per second at which it takes the cable in,
 * and at which the mech runs up a wall on it or is let down. The heaviest cannot be lifted at all.
 */
const WINCH = (tons: number): { force: number; reel: number; climb: number; down: number } | null =>
  tons <= 30 ? { force: 2.8, reel: 32, climb: 16, down: 10 } : tons <= 50 ? { force: 2.1, reel: 26, climb: 12, down: 7 } : tons <= 70 ? { force: 1.6, reel: 21, climb: 9, down: 5 } : null;
/** Speeds at which loose cable is taken in, and from which on hitting a wall hurts the legs */
const SLACK = 45;
const CRASH = 13;
/** Whoever pulls himself in with the legs ahead takes a harder blow without harm. */
const BRACED = 50;
/** How long the cable is when nobody pulls: it lies loose on the ground and hangs through. */
const loose = (far: number) => far * 1.035 + 0.6;
/** Metres per second at which a mech drags a block: here the heaviest is the best */
const TOW = (tons: number) => 2 + tons * 0.065;
/** Seconds of pulling, longer for the light ones */
const STRAIN = (tons: number) => 1.6 - tons / 120;
/** What needs a mech that the cable can lift */
const LIFTS: ReadonlySet<HookOffer> = new Set(['CLIMB', 'HANG', 'CROSS']);
/** Tall and thin, so that a mech can pull it over */
const LOOSE: ReadonlySet<BuildingKind> = new Set(['stack', 'gantry', 'crane', 'comms', 'derrick', 'sweeper']);
/** Seconds of the fall, shared with the picture */
export const FALL = 1.7;
/** Light things that come apart */
const LIGHT: ReadonlySet<BuildingKind> = new Set(['crates', 'shed', 'crack']);

/** `rope`: it holds somewhere, and the mech stands, swings or falls at its end; `over`: up over an edge */
export type HookWork = 'out' | 'drag' | 'rope' | 'over' | 'hang' | 'yank' | 'tear' | 'topple';
export type HookOffer = 'DRAG' | 'CLIMB' | 'HANG' | 'CROSS' | 'TOO HEAVY' | 'PULL DOWN' | 'AIM HIGHER' | 'PULL' | 'TEAR OFF' | 'BREAK' | 'TOWARDS IT';

/** The cable of the player's mech. What is lighter comes to it, and what is heavier takes it there. */
export class Hook {
  work: HookWork | null = null;
  /** Where the end of the cable is */
  tip: Vec3 = { x: 0, y: 0, z: 0 };
  charge = 1;
  /** Whether this mech has been told that it is too heavy to be lifted */
  refused = false;
  private age = 0;
  private flight = 0;
  /** How fast the cable carries the mech through the air, 0..1 */
  rush = 0;
  /** Speed of the winch, and of the mech on a wall */
  private wind = 0;
  /** The wall that it is pulled up: a place in it and the heading towards it */
  private prop: Building | null = null;
  private side: { at: Vec3; face: number } | null = null;
  private goal: Vec3 = { x: 0, y: 0, z: 0 };
  block: Building | null = null;
  prey: Unit | null = null;
  /** What moves as a whole and holds the cable */
  private rides: string | null = null;
  private length = 0;
  private land: Vec3 | null = null;
  /** Where the cable holds the mech on a wall: the place, the heading towards the wall, and the building if it is one */
  private rope: { at: Vec3; face: number; wall: Building | null } | null = null;
  /** Where the claw holds the block, seen from its middle, and how high above its foot */
  private grab = { u: 0, v: 0, up: 0 };
  /** How much of the pull goes into its front edge instead of moving it */
  private dig = 0;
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

  /** Whether the mech hangs on something that moves, and not only stands on it */
  hangsOn(id: string, mech: MechState): boolean {
    return this.rides === id && (this.work === 'hang' || this.work === 'over' || (this.work === 'rope' && mech.hang !== null));
  }

  /** What holds the cable has moved. */
  ride(id: string, shift: (p: Vec2) => void, dy: number, vault: { from: Vec3; to: Vec3 } | null): void {
    if (this.rides !== id || !this.work) return;
    for (const p of new Set([this.goal, this.land, this.side?.at, this.rope?.at, vault?.from, vault?.to])) {
      if (!p) continue;
      shift(p);
      p.y += dy;
    }
  }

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
    if (o && LOOSE.has(o.kind) && !o.lying) return this.low(o, player.aim) ? 'AIM HIGHER' : 'PULL DOWN';
    if (o && LIGHT.has(o.kind)) return 'BREAK';
    if (o && (o.kind === 'door' || o.kind === 'gate')) return null;
    return this.lift(b, player.aim, o);
  }

  /** Whether the mech stands so near to a wall that it cannot aim at its upper edge */
  tooNear(b: Battle): boolean {
    const { mech: m, chassis } = b.player;
    const wall = b.aimed ? null : b.aimedBuilding;
    if (!wall || !WINCH(chassis.tons) || this.work || m.airborne || Math.abs(m.speed) > 3 || LOOSE.has(wall.kind) || LIGHT.has(wall.kind)) return false;
    const { far } = sideOf(wall, m.x, m.z);
    const up = wall.y + wall.h - HOOK.edge - m.y - chassis.hip - chassis.eye.y;
    return far < 40 && up > 0 && Math.atan2(up, Math.max(1, far)) > chassis.pitchUp && up < HOOK.reach * 0.6;
  }

  /** Below its centre of mass a tower only trembles. */
  private low(o: Building, at: Vec3): boolean {
    return at.y - o.y < Math.min(HOOK.top, o.h * HOOK.high);
  }

  /** What the cable would do with the mech itself at a place that holds. */
  private lift(b: Battle, at: Vec3, o: Building | null): HookOffer | null {
    const { mech, chassis } = b.player;
    const land = this.landing(b, at);
    if (!land && !this.wall(b, at, o)) return null;
    if (!WINCH(chassis.tons)) return 'TOO HEAVY';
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
    const { face } = this.side!;
    const near = this.nose(b);
    return arena.terrain.height(x, z) > y + 0.5 || arena.terrain.height(x - Math.sin(face) * near, z - Math.cos(face) * near) > y + chassis.hip || !!arena.obstacle(x, z, y, chassis.radius * 0.9);
  }

  /** Where a mech hangs in front of its wall at a height: as close as the rock lets it */
  private beside(b: Battle, y: number): { x: number; z: number } {
    const { at, face } = this.side!;
    const near = this.nose(b);
    for (let k = near; k < near + 26; k += 0.5) {
      const [x, z] = [at.x + Math.sin(face) * k, at.z + Math.cos(face) * k];
      if (!this.stuck(b, x, z, y)) return { x, z };
    }
    return { x: b.player.mech.x, z: b.player.mech.z };
  }

  /** Fire the cable, or let go of what hangs on it. */
  use(b: Battle): void {
    if (b.phase !== 'fighting' || b.player.shutdown || !alive(b.player)) return;
    // Halfway over the edge there is nothing to let go of.
    if (this.work === 'over') return;
    const swings = this.work === 'rope' && b.player.mech.airborne;
    if (this.work && this.work !== 'hang' && !swings) return this.release(b);
    // From the wall it goes on to the next one, or down.
    const offer = this.offer(b);
    if (this.work) {
      const at = this.rope?.at ?? this.goal;
      const { aim } = b.player;
      // Higher up only from the end of the cable; whoever hangs below it wants to get down.
      const up = b.player.mech.y > at.y - b.player.chassis.hip * 1.35 - 2;
      const elsewhere = (up && aim.y > at.y + 6) || distance2d(at, aim) > 14;
      if (!elsewhere || !offer || !LIFTS.has(offer)) return this.release(b);
    }
    if (offer === 'AIM HIGHER') return b.report({ type: 'denied', text: 'Too low: up there it would tip over.' });
    if (offer === 'TOO HEAVY') this.refused = true;
    if (offer === 'TOO HEAVY') return b.report({ type: 'denied', text: 'Your mech is too heavy for the winch.' });
    if (this.charge < 1) return b.report({ type: 'denied', text: 'Still recharging.' });
    const { player } = b;
    const u = b.aimed ?? (b.assisted && distance2d(b.assisted.mech, player.mech) < 60 ? b.assisted : null);
    const from = Hook.origin(player);
    const to = u ? centre(u) : { ...player.aim };
    const { distance } = towards(from, to);
    if (distance > HOOK.reach) return b.report({ type: 'denied', text: 'Too far for the cable.' });
    Object.assign(this, { work: 'out', tip: { ...from }, goal: to, age: 0, charge: 0, flight: distance / HOOK.speed, prey: u, block: u ? null : b.aimedBuilding, land: null });
    player.heat = Math.min(player.heatCap * 0.98, player.heat + HOOK.heat);
    b.report({ type: 'hook', at: from, what: 'fire' });
  }

  release(b: Battle, text?: string): void {
    if (!this.work) return;
    const { mech } = b.player;
    if (this.rope && mech.hang !== null) Object.assign(mech, { airborne: true, vx: 0, vy: 0, vz: 0 });
    if (this.work === 'over') mech.vault = null;
    mech.hang = mech.reel = null;
    this.rope = this.side = this.prop = null;
    this.rush = this.wind = 0;
    if (this.block?.lean) {
      this.block.lean = undefined;
      b.report({ type: 'moved', building: this.block });
    }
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
        // The heavier one stays where it is.
        this.tie(b, null, null);
      }
      return;
    }
    const { block } = this;
    if (block?.kind === 'block') {
      this.work = 'drag';
      const [dx, dz] = [this.goal.x - block.x, this.goal.z - block.z];
      this.grab = { u: dx * block.cos - dz * block.sin, v: dx * block.sin + dz * block.cos, up: clamp(this.goal.y - block.y, 0, block.h) };
      this.length = loose(distance2d(player.mech, this.goal));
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
    this.rides = block?.rig ?? null;
    const shut = block && (block.kind === 'door' || block.kind === 'gate');
    const land = shut ? null : this.landing(b, this.goal);
    const rope = shut ? null : this.wall(b, this.goal, block);
    if (land || rope) return this.tie(b, land, rope);
    b.report({ type: 'notice', text: 'NOTHING TO HOLD ON TO' });
    // It still hangs on the old place.
    if (this.rope) this.work = 'hang';
    else this.release(b);
  }

  /** The wall below a place on top of it, on the way that the mech comes; null when there is only a step or a slope. */
  private edge(b: Battle, land: Vec3): { at: Vec3; face: number } | null {
    const { arena, player: { mech, chassis } } = b;
    if (land.y - mech.y < chassis.hip * 1.2 || arena.terrain.indoors(land.x, land.z, land.y)) return null;
    const face = bearing(mech, land);
    const height = (k: number) => arena.ground(land.x + Math.sin(face) * k, land.z + Math.cos(face) * k, land.y + 1);
    for (let k = 0; k < Math.min(60, distance2d(mech, land)); k += 0.5) {
      if (height(k) > land.y - 2) continue;
      // Steep enough that the mech would hang on it
      return height(k + 5) < land.y - chassis.hip * 1.1 ? { at: { x: land.x + Math.sin(face) * k, y: land.y, z: land.z + Math.cos(face) * k }, face } : null;
    }
    return null;
  }

  /** The claw holds. The cable lies loose until somebody pulls. */
  private tie(b: Battle, land: Vec3 | null, rope: Hook['rope']): void {
    const { player } = b;
    const { mech } = player;
    if (!WINCH(player.chassis.tons) && !this.prey) return this.release(b, 'TOO HEAVY FOR THE WINCH');
    const hung = mech.hang !== null;
    this.rope = null;
    this.land = land;
    this.side = (land && this.edge(b, land)) ?? rope;
    this.prop = rope?.wall ?? null;
    Object.assign(mech, { cling: null, vault: null, hang: null });
    if (hung) Object.assign(mech, { airborne: true, vx: 0, vy: 0, vz: 0 });
    const far = towards(this.shoulder(player), this.goal).distance;
    // Whoever is in the air already hangs on it at once.
    this.length = mech.airborne ? far + 0.5 : loose(far);
    this.wind = this.rush = 0;
    this.taut = false;
    this.work = 'rope';
  }

  /** Where the cable pulls at the mech */
  private shoulder({ mech, chassis }: Unit): Vec3 {
    return { x: mech.x, y: mech.y + chassis.hip * 1.35, z: mech.z };
  }

  /** The legs turn to a heading, the view stays where it is. */
  private face(b: Battle, to: number, rate: number, dt: number): void {
    const { mech, chassis } = b.player;
    const turn = clamp(wrapAngle(to - mech.heading), -rate * dt, rate * dt);
    mech.heading += turn;
    mech.torsoYaw = clamp(mech.torsoYaw - turn, -chassis.yawLimit, chassis.yawLimit);
  }

  /** One step of the mech at the end of the cable. Returns false when it moves by itself. */
  carry(b: Battle, c: MechControls, dt: number): boolean {
    if (this.rope && (this.work === 'hang' || this.work === 'out')) return this.dangle(b, c, dt);
    const { mech } = b.player;
    if (this.work === 'over') {
      if (!this.over(mech, dt)) {
        this.release(b);
        Object.assign(mech, { airborne: false, vx: 0, vy: 0, vz: 0 });
        b.report({ type: 'claw', unit: b.player, last: true });
      }
      return true;
    }
    if (this.work !== 'rope') return false;
    if (mech.cling || (c.jets && mech.airborne)) {
      // Off the cable with all the speed that it has given
      this.release(b);
      return false;
    }
    if (this.prop?.dead) {
      this.release(b, 'THE WALL IS GONE');
      return false;
    }
    return mech.airborne ? this.swing(b, c, dt) : this.stand(b, c, dt);
  }

  /** On the ground the winch only helps the legs along. It lifts the mech as soon as the cable leads up steeply enough. */
  private stand(b: Battle, c: MechControls, dt: number): boolean {
    const { player } = b;
    const { mech, chassis } = player;
    const { dir, distance } = towards(this.shoulder(player), this.goal);
    const pull = c.throttle > 0.15 ? c.throttle : 0;
    this.rush = approach(this.rush, 0, 2 * dt);
    if (distance > HOOK.reach + 25) {
      this.release(b, 'THE CABLE SLIPPED');
      return false;
    }
    if (this.prey ? distance2d(mech, this.prey.mech) < chassis.radius + this.prey.chassis.radius + 5 : distance < chassis.hip * 1.6 && dir.y < 0.5) {
      if (this.prey && mech.speed > 8) {
        this.prey.stagger = Math.max(this.prey.stagger, 1.2);
        b.report({ type: 'staggered', unit: this.prey });
      }
      this.release(b);
      return false;
    }
    if (!pull) {
      // The drum turns freely, and the cable hangs through.
      this.length = Math.max(this.length, loose(distance));
      this.taut = false;
      return false;
    }
    this.length = Math.max(distance, this.length - SLACK * dt);
    if (this.length > distance + 0.1) return false;
    if (!this.taut) b.report({ type: 'hook', at: { x: mech.x, y: mech.y + 0.5, z: mech.z }, what: 'tight', force: 0.35 });
    this.taut = true;
    if (distance2d(mech, this.goal) > 3) this.face(b, bearing(mech, this.goal), 2.2, dt);
    const winch = WINCH(chassis.tons);
    if (!winch || dir.y * winch.force * pull < 1) return false;
    // Off its feet
    const speed = Math.max(0, mech.speed);
    Object.assign(mech, { airborne: true, thrusting: false, claws: false, grab: 0, vx: -Math.sin(mech.heading) * speed + dir.x * 3, vy: 3 + dir.y * 3, vz: -Math.cos(mech.heading) * speed + dir.z * 3, speed: 0 });
    this.wind = winch.reel * 0.4;
    b.report({ type: 'hook', at: { x: mech.x, y: mech.y + 0.5, z: mech.z }, what: 'tight', force: 1 });
    return true;
  }

  /** In the air it is a weight on a cable: it falls, swings, and hits what is in the way. */
  private swing(b: Battle, c: MechControls, dt: number): boolean {
    const { arena, player } = b;
    const { mech, chassis } = player;
    const winch = WINCH(chassis.tons);
    if (!winch) return false;
    const { gravity } = arena;
    const at = this.shoulder(player);
    const { dir, distance } = towards(at, this.goal);
    const v = { x: mech.vx, y: mech.vy - gravity * dt, z: mech.vz };
    for (const k of ['x', 'z'] as const) v[k] *= 1 - 0.1 * dt;
    if (c.throttle > 0.15) {
      if (this.length > distance) this.length = Math.max(distance, this.length - SLACK * dt);
      // The more weight there is on the cable, the slower the winch turns.
      const speed = Math.hypot(v.x, v.y, v.z);
      const load = Math.max(0, dir.y * gravity + speed ** 2 / Math.max(4, this.length) * 0.25) / (winch.force * gravity);
      this.wind = approach(this.wind, winch.reel * c.throttle * clamp((1 - load) * 2, 0.12, 1), winch.reel * 2.6 * dt);
      this.length -= this.wind * dt;
    } else {
      this.wind = 0;
      if (c.throttle < -0.15) this.length -= c.throttle * winch.down * 1.6 * dt;
    }
    this.length = Math.max(2.5, this.length);
    const next = { x: at.x + v.x * dt, y: at.y + v.y * dt, z: at.z + v.z * dt };
    const line = towards(next, this.goal);
    if (line.distance > this.length) {
      const over = line.distance - this.length;
      const out = v.x * line.dir.x + v.y * line.dir.y + v.z * line.dir.z;
      if (!this.taut && out < -4) b.report({ type: 'hook', at: { ...mech }, what: 'tight', force: Math.min(1, -out / 14) });
      this.taut = true;
      for (const k of ['x', 'y', 'z'] as const) {
        next[k] += line.dir[k] * over;
        v[k] += line.dir[k] * Math.max(0, this.wind - out);
      }
    } else if (line.distance < this.length - 0.5) this.taut = false;
    const flat = Math.hypot(v.x, v.z);
    this.rush = Math.min(1, Math.hypot(flat, v.y) / 30);
    if (flat > 4) this.face(b, Math.atan2(-v.x, -v.z), 2.4, dt);
    const { x, z } = next;
    const y = next.y - chassis.hip * 1.35;
    const wall = this.meets(b, x, z, y, v);
    if (wall && wall.into > -0.5 && this.goal.y > next.y - 1) {
      this.slam(b, wall, v, c.throttle > 0.15 ? BRACED : CRASH);
      return true;
    }
    if (wall || !arena.inside(x, z)) {
      // Above the end of the cable nothing holds it on the wall: it slides off.
      Object.assign(mech, { vx: -v.x * 0.2, vy: Math.min(0, v.y), vz: -v.z * 0.2 });
      mech.y = Math.max(arena.ground(mech.x, mech.z, mech.y), mech.y + mech.vy * dt);
      return true;
    }
    const floor = arena.ground(x, z, Math.max(y, mech.y));
    if (y <= floor && v.y <= 1) {
      Object.assign(mech, { x, y: floor, z, airborne: false, reel: null, vx: 0, vy: 0, vz: 0, speed: clamp(-v.x * Math.sin(mech.heading) - v.z * Math.cos(mech.heading), 0, player.mobility.maxSpeed) });
      b.report({ type: 'land', unit: player, speed: -v.y });
      this.length = Math.max(this.length, distance);
      return true;
    }
    const near = clamp(1 - distance2d(next, this.goal) / 24, 0, 1);
    Object.assign(mech, { x, y: Math.max(y, floor), z, thrusting: false, vx: v.x, vy: v.y, vz: v.z, reel: { near, wall: false, lift: Math.asin(clamp(line.dir.y, -1, 1)) } });
    return true;
  }

  /** The wall that the mech would hit there, the heading towards it, and how fast it goes into it */
  private meets(b: Battle, x: number, z: number, y: number, v: Vec3): { face: number; into: number; wall: Building | null } | null {
    const { arena, player: { mech, chassis } } = b;
    const o = arena.obstacle(x, z, y, chassis.radius * 0.9);
    const flat = Math.hypot(v.x, v.z) || 1;
    const near = this.nose(b);
    const [ax, az] = [x + (v.x / flat) * near, z + (v.z / flat) * near];
    const rock = arena.terrain.height(x, z) > y + 2.2 || arena.terrain.height(ax, az) > y + chassis.hip;
    if (!o && !rock) return null;
    let face = Math.atan2(-v.x, -v.z);
    if (o) face = sideOf(o, mech.x, mech.z).face;
    else {
      const h = (i: number, j: number) => arena.terrain.height(ax + i, az + j);
      const [i, j] = [h(-3, 0) - h(3, 0), h(0, -3) - h(0, 3)];
      if (Math.hypot(i, j) > 2) face = Math.atan2(i, j);
    }
    return { face, into: -v.x * Math.sin(face) - v.z * Math.cos(face), wall: o };
  }

  /** Feet first into the wall, and there it hangs. */
  private slam(b: Battle, { face, into, wall }: { face: number; into: number; wall: Building | null }, v: Vec3, safe: number): void {
    const { player } = b;
    const { mech, chassis } = player;
    const [sin, cos] = [Math.sin(face), Math.cos(face)];
    if (!this.side || Math.cos(this.side.face - face) < 0.5) this.side = { at: { x: mech.x - sin * chassis.radius, y: mech.y, z: mech.z - cos * chassis.radius }, face };
    this.rope = { at: { ...this.goal }, face: this.side.face, wall: wall ?? this.prop };
    this.work = 'hang';
    this.wind = clamp(v.y * 0.5, 0, WINCH(chassis.tons)!.climb);
    this.rush = 0;
    Object.assign(mech, { airborne: false, hang: this.side.face, reel: null, vx: 0, vy: 0, vz: 0, speed: 0 });
    b.report({ type: 'hook', at: { x: mech.x - sin * chassis.radius, y: mech.y + chassis.hip * 0.5, z: mech.z - cos * chassis.radius }, what: 'slam', force: clamp(into / 24, 0.1, 1) * (0.5 + chassis.tons / 140) });
    b.disturb(mech, 40 + into * 2 + chassis.tons, 0.3);
    if (into <= safe) return;
    // The legs take the blow.
    for (const leg of ['ll', 'rl'] as const) b.hurt(player, leg, (into - safe) * chassis.tons * 0.012, player);
    b.report({ type: 'notice', text: 'HARD IMPACT' });
  }

  /** Over the edge, close to it and never up into the air above it */
  private over(mech: MechState, dt: number): boolean {
    const v = mech.vault!;
    v.age += dt;
    const t = Math.min(1, v.age / v.time);
    const up = 1 - (1 - Math.min(1, t / 0.55)) ** 2;
    const on = clamp((t - 0.22) / 0.78, 0, 1) ** 1.2;
    Object.assign(mech, { x: v.from.x + (v.to.x - v.from.x) * on, y: v.from.y + (v.to.y - v.from.y) * up, z: v.from.z + (v.to.z - v.from.z) * on });
    return t < 1;
  }

  /** How far the cable hangs through in the middle */
  slack(u: Unit): number {
    if (this.work === 'out') return 0.5;
    if (this.work !== 'rope' && this.work !== 'drag') return this.work === 'hang' && this.wind < 0.5 ? 0.35 : 0;
    const far = this.work === 'drag' ? distance2d(u.mech, this.tip) : towards(this.shoulder(u), this.goal).distance;
    return Math.sqrt(0.375 * far * Math.max(0, this.length - far));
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
    const winch = WINCH(chassis.tons)!;
    mech.heading -= c.turn * chassis.turnRate * 0.7 * dt;
    if (Math.abs(c.turn) < 0.1) this.face(b, face, 1.6, dt);
    // As high as the claw, or with the hands on the edge if one can stand above it
    const { land } = this;
    const top = land ? land.y - chassis.hip : at.y - chassis.hip * 1.35;
    const push = Math.abs(c.throttle) > 0.15 && this.work === 'hang' ? c.throttle : 0;
    if (push > 0.4 && mech.y >= top - 0.05 && !land && wall && gripOf(player) && rough(b, player, wall)) {
      this.release(b);
      cling(b, player, wall);
      return true;
    }
    this.wind = approach(this.wind, push * (push > 0 ? winch.climb : winch.down), winch.climb * 2 * dt);
    mech.y = this.wind > 0 ? Math.max(mech.y, Math.min(top, mech.y + this.wind * dt)) : mech.y + this.wind * dt;
    if (mech.y >= top && this.wind > 0) this.wind = 0;
    // It runs up the wall, step by step.
    const steps = Math.floor(mech.cycle * 2);
    mech.cycle += (this.wind * dt) / (chassis.hip * 1.5);
    if (Math.floor(mech.cycle * 2) !== steps) b.report({ type: 'claw', unit: player, last: false });
    mech.reel = this.wind > 1 ? { near: 1, wall: true, lift: 1.2 } : null;
    const { x, z } = this.beside(b, mech.y);
    mech.x = approach(mech.x, x, 14 * dt);
    mech.z = approach(mech.z, z, 14 * dt);
    if (land && push > 0 && mech.y >= top - 0.05) {
      Object.assign(mech, { hang: null, vault: { from: { x: mech.x, y: mech.y, z: mech.z }, to: land, age: 0, time: clamp(distance2d(mech, land) / 11, 0.35 + chassis.tons / 200, 1.4) } });
      this.rope = null;
      this.work = 'over';
      return true;
    }
    const floor = arena.ground(mech.x, mech.z, mech.y);
    if (mech.y <= floor + 0.05 && this.wind <= 0) {
      // Down on its feet, still on the cable
      Object.assign(mech, { y: floor, airborne: false, hang: null, reel: null, speed: 0 });
      this.rope = null;
      if (this.work === 'hang') this.work = 'rope';
      this.length = loose(towards(this.shoulder(player), at).distance);
      this.taut = false;
    }
    return true;
  }

  step(b: Battle, dt: number): void {
    const { player } = b;
    if (!this.work || this.work === 'hang' || this.work === 'rope') this.charge = Math.min(1, this.charge + dt / HOOK.reload);
    if (this.work && (player.shutdown || !alive(player))) this.release(b);
    this.age += dt;
    const from = Hook.origin(player);
    if (this.work === 'out') {
      const k = Math.min(1, this.age / this.flight);
      if (this.prey) this.goal = centre(this.prey);
      this.tip = { x: from.x + (this.goal.x - from.x) * k, y: from.y + (this.goal.y - from.y) * k, z: from.z + (this.goal.z - from.z) * k };
      if (k === 1) this.grip(b);
    } else if (this.work === 'rope') {
      if (this.prey && !alive(this.prey)) this.release(b);
      else if (this.prey) this.goal = centre(this.prey);
      this.tip = this.goal;
    } else if (this.work === 'over') this.tip = this.goal;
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
      else if (this.age > (HOOK.topple * STRAIN(player.chassis.tons)) / clamp(((this.goal.y - block.y) / block.h) * 1.6, 0.6, 1.5)) {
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
    const { u, v, up } = this.grab;
    const hold = () => ({ x: block.x + u * block.cos + v * block.sin, y: block.y + up, z: block.z - u * block.sin + v * block.cos });
    this.tip = hold();
    const far = distance2d(mech, this.tip);
    // The winch only takes in what hangs loose. The block moves when the mech walks away from it, and only then.
    this.length = Math.max(HOOK.near, Math.min(this.length, loose(far)));
    if (Math.abs(mech.speed) < 0.5) this.length = approach(this.length, loose(far), 2.5 * dt);
    if (far > this.length + HOOK.slack || Math.abs(mech.y - block.y) > 45) return this.release(b, 'THE CABLE SLIPPED');
    this.taut = far > this.length;
    // Held high, it digs its front edge into the ground; held low, it slides. It takes a moment until so much weight moves.
    const high = (this.dig = clamp(up / block.h - 0.45, 0, 0.55));
    const most = tow * (1 - high * 0.8);
    this.pace = this.taut ? Math.min(most, this.pace + (most / 1.3) * dt) : Math.max(0, this.pace - tow * 2 * dt);
    const pull = Math.min(far - this.length, this.pace * dt);
    const [px, pz] = [(mech.x - this.tip.x) / far, (mech.z - this.tip.z) / far];
    const lean = this.taut ? high * 0.16 : 0;
    if (block.lean || lean) {
      const angle = approach(block.lean?.angle ?? 0, lean, 0.12 * dt);
      block.lean = angle > 0 ? { x: this.taut ? px : block.lean!.x, z: this.taut ? pz : block.lean!.z, angle } : undefined;
      b.report({ type: 'moved', building: block });
    }
    if (pull > 0.001 && !this.dropping.has(block)) {
      const [dx, dz] = [px * pull, pz * pull];
      // The claw goes where the cable pulls it. The rest follows by its weight, so a block that is held at a corner turns.
      const [rx, rz] = [this.tip.x - block.x, this.tip.z - block.z];
      const turn = (rz * dx - rx * dz) / ((block.w ** 2 + block.d ** 2) / 9 + rx * rx + rz * rz);
      // Along the wall when it cannot go straight on
      if (this.slide(b, block, dx - rz * turn, dz + rx * turn, turn) || this.slide(b, block, dx, 0) || this.slide(b, block, 0, dz)) {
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

  private slide(b: Battle, o: Building, dx: number, dz: number, turn = 0): boolean {
    const length = Math.hypot(dx, dz) + Math.abs(turn) * o.w * 0.5;
    if (length < 1e-4) return false;
    const [x, z] = [o.x + dx, o.z + dz];
    if (!b.arena.inside(x, z) || b.arena.jammed(o, x, z)) return false;
    o.bridge = false;
    const y = this.rest(b, o, x, z);
    if (y - o.y > length * 1.1 + 0.05) return false;
    o.x = x;
    o.z = z;
    o.yaw += turn;
    o.cos = Math.cos(o.yaw);
    o.sin = Math.sin(o.yaw);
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
    // A searchlight goes out as soon as its tower leans.
    if (o.kind === 'sweeper') o.idle = true;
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
    return this.work === 'rope' && this.taut && !u.mech.airborne ? 1.25 : this.work === 'drag' ? (this.taut ? Math.min(0.9, (TOW(u.chassis.tons) * (1 - this.dig * 0.8)) / u.mobility.maxSpeed) : 0.8) : this.work === 'yank' || this.work === 'tear' || this.work === 'topple' ? clamp(1 - this.age, 0.3, 1) : 1;
  }
}
