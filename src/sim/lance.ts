import { think, type AiOrders } from './ai';
import type { Building } from './arena';
import type { Battle } from './battle';
import type { Maneuver } from './tactics';
import { alive, centre, cloakReach, cloaked, condition, type Unit } from './unit';
import { bearing, clamp, distance2d, wrapAngle, type Vec2 } from './vec';
import { t } from '../i18n';

/** What the player tells a machine to do with a place or an enemy. */
export type Command = 'move' | 'push' | 'attack';
/** What a machine is doing, for the display */
export type Doing = Command | 'free' | 'follow' | 'hold' | 'guard';

export const LANCE = {
  /** Metres between two mechs of a line, and between two vehicles */
  gap: { mech: 28, other: 17 },
  /** Whoever pushes stops for enemies it sees within this distance, for so many seconds at most, and then presses on for a while */
  engage: 260, fight: 40, press: 6,
  /** How far it goes after somebody from where it met them, and from the place it guards */
  chase: 130, leash: 120,
  /** Distance from which an enemy is attacked from the chosen side, and that of the way round it */
  flank: 115, wide: 175,
  /** Half of the angle that somebody with a direction watches, and how much better they aim there once they stand still */
  sector: 0.87, braced: 0.25, brace: 1.5,
  /** Condition below which a machine reports heavy damage */
  hurt: 0.4,
} as const;

export interface Step {
  kind: Command;
  to: Vec2;
  /** Direction to watch after the arrival, or null */
  face: number | null;
  target: Unit | null;
  building: Building | null;
  /** Places on the way to the chosen side of the target, and where the target stood when they were chosen */
  via: Vec2[];
  was: Vec2;
  /** Share of its speed at which the slowest of the group keeps up */
  pace: number;
}

export interface Aim {
  at: Vec2;
  face?: number | null;
  target?: Unit | null;
  building?: Building | null;
}

/** What one machine has been told */
interface Charge {
  /** What it does now, and after that */
  steps: Step[];
  /** What it does without a step */
  rest: 'follow' | 'hold' | 'guard';
  post: Vec2;
  face: number | null;
  /** Holds its fire */
  quiet: boolean;
  /** Enemy it has stopped for, where it was then, and seconds left for it; without an enemy, seconds for which it presses on */
  foe: Unit | null;
  met: Vec2;
  left: number;
  look: number;
  still: number;
  skill: number;
}

/** An order to walk is a plan that the machine did not make itself. The rest of its mind goes on: it aims, shoots and finds its way as always. */
const MARCH: Maneuver = { id: 'order', time: Infinity, wait: 0, rest: 0, renew: 0, urgent: true, wish: () => 0, place: () => null };
/** So near a place counts as reached */
const THERE = 9;

export interface Group {
  name: string;
  units: Unit[];
}

/** Everybody who takes orders from the player. */
export class Lance {
  private readonly charges = new WeakMap<Unit, Charge>();
  private readonly hurt = new WeakSet<Unit>();
  private said = { text: '', at: -9 };
  /** The group that was chosen last; 0 is all of them */
  pick = 0;

  roster(b: Battle): Unit[] {
    return b.allies.filter((u) => u.ai && u.mobility.maxSpeed > 0);
  }

  /** All together, every mech by itself, and the ordinary machines as one. */
  groups(b: Battle): Group[] {
    const all = this.roster(b);
    const mechs = all.filter((u) => u.chassis.kind === 'mech');
    const others = all.filter((u) => u.chassis.kind !== 'mech');
    const list = mechs.map((u): Group => ({ name: u.name, units: [u] }));
    if (others.length) list.push({ name: 'VEHICLES', units: others });
    return list.length > 1 ? [{ name: 'EVERYBODY', units: all }, ...list] : list;
  }

  chosen(b: Battle): Group | null {
    const groups = this.groups(b);
    this.pick = clamp(this.pick, 0, Math.max(0, groups.length - 1));
    return groups[this.pick] ?? null;
  }

  choose(b: Battle, by: number): void {
    const n = this.groups(b).length;
    if (n) this.pick = (Math.min(this.pick, n - 1) + by + n) % n;
  }

  doing(u: Unit): Doing {
    const c = this.charges.get(u);
    if (!c) return u.ai!.order === 'attack' ? 'attack' : u.ai!.order;
    return c.steps[0]?.kind ?? c.rest;
  }
  /** What it still has to do, the present step first */
  steps(u: Unit): readonly Step[] {
    return this.charges.get(u)?.steps ?? [];
  }
  /** Direction that it watches while it stands, or null */
  watching(u: Unit): number | null {
    const c = this.charges.get(u);
    return c && !c.steps.length ? c.face : null;
  }
  quiet(u: Unit): boolean {
    return this.charges.get(u)?.quiet ?? false;
  }

  // ---- Orders -----------------------------------------------------------------------------

  /**
   * Send them somewhere or against somebody. With `then` they do it after everything else they have been told.
   * For a place `face` is the direction to watch there; for an enemy it is the direction in which they strike.
   */
  give(b: Battle, units: readonly Unit[], kind: Command, aim: Aim, then = false): boolean {
    if (b.phase !== 'fighting' || !units.length) return false;
    const { at, face = null, target = null, building = null } = aim;
    const list = this.lined(units, at, face, target !== null || building !== null);
    const pace = Math.min(...units.map((u) => u.mobility.maxSpeed));
    let gone = 0;
    for (const { unit: u, to } of list) {
      const from = then ? this.end(u) : { x: u.mech.x, z: u.mech.z };
      const step: Step = { kind, to, face, target, building, via: [], was: { x: at.x, z: at.z }, pace: pace / u.mobility.maxSpeed };
      if (kind === 'attack') {
        if (face !== null) step.via = this.round(b, u, from, at, to);
      } else {
        const place = this.spot(b, u, from, to);
        if (!place) continue;
        step.to = place;
      }
      gone++;
      const c = this.charge(u);
      if (!then) c.steps = [];
      c.steps.push(step);
      c.foe = null;
      c.left = 0;
      if (kind !== 'move') c.quiet = false;
    }
    if (!gone) {
      b.report({ type: 'denied', text: 'NO WAY THERE' });
      return false;
    }
    this.confirm(b, { move: 'On my way.', push: 'Pushing forward.', attack: 'Copy, attacking your target.' }[kind]);
    return true;
  }

  /** Walk with the player. */
  follow(b: Battle, units: readonly Unit[]): void {
    this.settle(b, units, 'follow', 'Forming up on you.');
  }
  /** Stop here and stay. */
  hold(b: Battle, units: readonly Unit[]): void {
    this.settle(b, units, 'hold', 'Holding position.');
  }
  private settle(b: Battle, units: readonly Unit[], rest: 'follow' | 'hold', words: string): void {
    if (b.phase !== 'fighting' || !units.length) return;
    for (const u of units) Object.assign(this.charge(u), { steps: [], rest, post: { x: u.mech.x, z: u.mech.z }, face: null, foe: null });
    this.confirm(b, words);
  }
  /** Do as they think best, near the player. */
  release(b: Battle, units: readonly Unit[]): void {
    if (b.phase !== 'fighting' || !units.length) return;
    for (const u of units) {
      const c = this.charges.get(u);
      if (c) u.ai!.skill = c.skill;
      this.charges.delete(u);
      Object.assign(u.ai!, { order: 'free', leader: b.player, siege: null, plan: null });
    }
    this.confirm(b, 'Engaging at will.');
  }
  /** Nobody shoots before they are told to, or everybody may again. */
  hush(b: Battle, units: readonly Unit[]): void {
    const quiet = !units.every((u) => this.quiet(u));
    for (const u of units) this.charge(u).quiet = quiet;
    b.report({ type: 'notice', text: quiet ? 'HOLD YOUR FIRE' : 'WEAPONS FREE' });
  }

  private confirm(b: Battle, text: string): void {
    b.report({ type: 'order' });
    if (this.said.text === text && b.time - this.said.at < 8) return;
    this.said = { text, at: b.time };
    b.radio(text, 'wing');
  }

  private charge(u: Unit): Charge {
    let c = this.charges.get(u);
    if (!c) {
      const here = { x: u.mech.x, z: u.mech.z };
      const rest = u.ai!.order === 'hold' ? 'hold' : 'follow';
      c = { steps: [], rest, post: here, face: null, quiet: false, foe: null, met: here, left: 0, look: 0, still: 0, skill: u.ai!.skill };
      this.charges.set(u, c);
    }
    return c;
  }

  /** Where a machine will be once it has done everything */
  private end(u: Unit): Vec2 {
    return this.charges.get(u)?.steps.at(-1)?.to ?? { x: u.mech.x, z: u.mech.z };
  }

  /** A line abreast across the direction, in which nobody has to cross the way of another. Against an enemy it is an arc before it. */
  private lined(units: readonly Unit[], at: Vec2, face: number | null, foe: boolean): { unit: Unit; to: Vec2 }[] {
    const n = units.length;
    const mid = { x: units.reduce((s, u) => s + u.mech.x, 0) / n, z: units.reduce((s, u) => s + u.mech.z, 0) / n };
    const ahead = face ?? bearing(mid, at);
    const [rx, rz] = [Math.cos(ahead), -Math.sin(ahead)];
    const sorted = [...units].sort((a, b) => a.mech.x * rx + a.mech.z * rz - (b.mech.x * rx + b.mech.z * rz));
    const widths = sorted.map((u) => (u.chassis.kind === 'mech' ? LANCE.gap.mech : LANCE.gap.other));
    const whole = widths.reduce((s, w) => s + w, 0);
    let along = -whole / 2;
    return sorted.map((unit, i) => {
      const side = along + widths[i]! / 2;
      along += widths[i]!;
      if (!foe) return { unit, to: { x: at.x + rx * side, z: at.z + rz * side } };
      const a = ahead + side / LANCE.flank;
      return { unit, to: { x: at.x + Math.sin(a) * LANCE.flank, z: at.z + Math.cos(a) * LANCE.flank } };
    });
  }

  /** The nearest place where it can stand, and to which there is a way. */
  private spot(b: Battle, u: Unit, from: Vec2, p: Vec2): Vec2 | null {
    const { arena } = b;
    const key = `m${u.id}`;
    // Searched from where it starts, so that one look at the map answers for every place.
    arena.forgetPath(key);
    for (let r = 0; r <= 80; r += 8) {
      const n = r === 0 ? 1 : 8 + (r >> 3);
      for (let i = 0; i < n; i++) {
        const a = (i / n) * 2 * Math.PI;
        const q = { x: p.x + Math.cos(a) * r, z: p.z + Math.sin(a) * r };
        if (!arena.inside(q.x, q.z)) continue;
        if (u.chassis.kind === 'air') return q;
        if (arena.obstacle(q.x, q.z, arena.footing(q.x, q.z), u.chassis.radius + 1)) continue;
        if (arena.pathLength(key, q, from, b.time) !== null) return q;
      }
    }
    return null;
  }

  /** The way to the chosen side of an enemy leads round it and not past its guns. */
  private round(b: Battle, u: Unit, from: Vec2, foe: Vec2, to: Vec2): Vec2[] {
    const start = bearing(foe, from);
    const turn = wrapAngle(bearing(foe, to) - start);
    const far = Math.min(LANCE.wide, Math.max(LANCE.flank, distance2d(foe, from)));
    const n = Math.floor(Math.abs(turn) / 0.7);
    const list: Vec2[] = [];
    for (let i = 1; i <= n; i++) {
      const a = start + (turn * i) / (n + 1);
      const p = this.spot(b, u, from, { x: foe.x - Math.sin(a) * far, z: foe.z - Math.cos(a) * far });
      if (p) list.push(p);
    }
    const last = this.spot(b, u, from, to);
    return last ? [...list, last] : list;
  }

  // ---- What they make of it ----------------------------------------------------------------

  /** Everybody thinks for themselves; whoever has an order gets it put into their mind first. */
  think(u: Unit, b: Battle, dt: number): AiOrders {
    if (u.team === 0 && !this.hurt.has(u) && u.chassis.kind === 'mech' && condition(u) < LANCE.hurt) {
      this.hurt.add(u);
      b.report({ type: 'notice', text: t('{0}: HEAVY DAMAGE', u.name) });
    }
    const c = this.charges.get(u);
    if (!c) return think(u, b, dt);
    const ai = u.ai!;
    const { mech: m } = u;
    ai.leader = b.player;
    ai.siege = null;
    c.look -= dt;
    let to: Vec2 | null = null;
    let pace = 1;
    /** Stands where it is, whatever it would like to do */
    let rooted = false;
    ai.order = 'hold';

    const step = this.current(u, b, c);
    if (step) {
      if (step.kind === 'attack') {
        if (step.via.length) {
          to = step.via[0]!;
          pace = step.pace;
        } else {
          ai.order = 'attack';
          if (step.target) u.target = step.target;
          else ai.siege = step.building;
        }
      } else {
        const foe = step.kind === 'push' ? this.stops(u, b, c, dt) : null;
        if (foe) {
          ai.order = 'attack';
          u.target = foe;
        } else {
          to = step.to;
          pace = step.pace;
        }
      }
    } else if (c.rest === 'follow') {
      ai.order = 'follow';
      to = this.beside(u, b, c);
    } else if (c.rest === 'guard') {
      const away = distance2d(m, c.post);
      if (c.look <= 0) {
        c.look = 0.8;
        const foe = this.spotted(u, b, null, LANCE.engage);
        c.foe = foe && distance2d(foe.mech, c.post) < LANCE.engage && away < LANCE.leash ? foe : null;
      }
      if (c.foe && alive(c.foe) && away < LANCE.leash) {
        ai.order = 'attack';
        u.target = c.foe;
      } else if (away > THERE * 2) to = c.post;
      else rooted = true;
    } else {
      rooted = true;
      // Pushed away by somebody
      if (distance2d(m, c.post) > THERE * 2) to = c.post;
    }

    if (rooted && !to && c.face !== null) {
      if (c.look <= 0) {
        c.look = 0.5;
        c.foe = this.spotted(u, b, c.face, ai.alerted ? ai.sight * 1.5 : ai.sight);
      }
      if (c.foe && alive(c.foe)) {
        ai.order = 'attack';
        u.target = c.foe;
      }
    }
    c.still = rooted && Math.abs(m.speed) < 1 ? c.still + dt : 0;
    const braced = c.face !== null && c.still > LANCE.brace && u.target !== null && this.within(u, u.target, c.face);
    ai.skill = c.skill + (braced ? LANCE.braced : 0);

    // Out of a forest fire it finds the way by itself.
    const scorched = u.chassis.kind !== 'air' && (b.arena.woods?.hot(m.x, m.z) ?? 0) > 0.08;
    const own = ai.plan?.maneuver;
    if (to && !scorched) {
      if (own !== MARCH) ai.plan = { maneuver: MARCH, to, left: Infinity, renew: 0, there: 0, mate: null, side: 1 };
      else ai.plan!.to = to;
    } else if (own === MARCH || (rooted && !own?.urgent)) ai.plan = null;
    // Nobody who has to stay looks for cover somewhere else.
    if (rooted) ai.decide = Math.max(ai.decide, 0.5);

    const orders = think(u, b, dt);
    const { controls } = orders;
    const now = ai.plan as typeof ai.plan;
    if (now?.maneuver === MARCH) {
      if (controls.throttle > 0) controls.throttle *= pace;
      controls.jets = ai.reverse > 0 && controls.jets;
      if (controls.throttle > 0 && this.flames(u, b)) controls.throttle = 0;
    } else if (rooted && !now) {
      const off = c.face === null ? 0 : wrapAngle(c.face - m.heading);
      Object.assign(controls, { throttle: 0, jets: false, turn: Math.abs(off) > 0.05 ? clamp(-off * 3, -1, 1) : 0 });
      // It has not been stuck, it has just stayed.
      Object.assign(ai, { stuck: 0, trying: 0, reverse: 0 });
    }
    if (c.quiet) orders.fire = [];
    return orders;
  }

  /** The step it is at; whatever is done is left behind. */
  private current(u: Unit, b: Battle, c: Charge): Step | null {
    const { mech: m } = u;
    for (let step = c.steps[0]; step; step = c.steps[0]) {
      if (step.kind === 'attack') {
        const over = step.target ? !alive(step.target) : (!step.building || step.building.dead || step.building.open);
        if (!over) {
          // The place was chosen for where the enemy stood then.
          if (step.target && distance2d(step.target.mech, step.was) > 70) step.via = [];
          while (step.via[0] && distance2d(m, step.via[0]) < THERE * 1.6) step.via.shift();
          return step;
        }
        this.finish(u, b, c, step, 'guard', '{0}: TARGET DOWN');
      } else {
        if (distance2d(m, step.to) > (c.steps.length > 1 ? THERE * 1.8 : THERE)) return step;
        this.finish(u, b, c, step, step.kind === 'push' ? 'guard' : 'hold', '{0}: IN POSITION');
      }
    }
    return null;
  }

  private finish(u: Unit, b: Battle, c: Charge, step: Step, rest: 'guard' | 'hold', words: string): void {
    c.steps.shift();
    const place = step.kind === 'attack' ? { x: u.mech.x, z: u.mech.z } : step.to;
    Object.assign(c, { rest, post: place, face: step.kind === 'attack' ? null : step.face, foe: null, left: 0, look: 0 });
    if (!c.steps.length) b.report({ type: 'notice', text: t(words, u.name) });
  }

  /** Enemy for whom a pushing machine stops */
  private stops(u: Unit, b: Battle, c: Charge, dt: number): Unit | null {
    c.left -= dt;
    if (c.foe) {
      const lost = !alive(c.foe) || distance2d(u.mech, c.foe.mech) > LANCE.engage * 1.3 || distance2d(u.mech, c.met) > LANCE.chase;
      if (!lost && c.left > 0) return c.foe;
      // The next one is taken on at once, but whoever cannot be beaten or caught is left behind.
      c.left = alive(c.foe) ? LANCE.press : 0;
      c.foe = null;
      c.look = 0;
    }
    if (c.look > 0 || c.left > 0) return null;
    c.look = 0.5;
    c.foe = this.spotted(u, b, null, LANCE.engage);
    if (c.foe) {
      c.met = { x: u.mech.x, z: u.mech.z };
      c.left = LANCE.fight;
    }
    return c.foe;
  }

  private within(u: Unit, foe: Unit, face: number): boolean {
    return Math.abs(wrapAngle(bearing(u.mech, foe.mech) - face)) < LANCE.sector;
  }

  /** The enemy it would shoot at first among those in the open: near ones, and in its sector before all others. */
  private spotted(u: Unit, b: Battle, face: number | null, reach: number): Unit | null {
    const eye = { x: u.mech.x, y: u.mech.y + u.chassis.height * 0.75, z: u.mech.z };
    const list = b.units.filter((e) => e.team === 1 && alive(e) && !(cloaked(e) && distance2d(u.mech, e.mech) > cloakReach(e)))
      .map((e) => ({ e, d: distance2d(u.mech, e.mech) }))
      .filter(({ d }) => d < reach)
      .map(({ e, d }) => ({ e, cost: d * (e === u.target ? 0.75 : 1) * (face === null ? 1 : this.within(u, e, face) ? 0.5 : 1.6) }))
      .sort((p, q) => p.cost - q.cost);
    return list.find(({ e }) => b.arena.clear(eye, centre(e)))?.e ?? null;
  }

  /** Its place in the formation behind and beside the player, once it is close. */
  private beside(u: Unit, b: Battle, c: Charge): Vec2 | null {
    const { mech } = b.player;
    if (distance2d(u.mech, mech) > 60) {
      c.look = 0;
      return null;
    }
    if (c.look <= 0) {
      c.look = 1.2;
      const i = this.roster(b).filter((e) => this.doing(e) === 'follow').indexOf(u);
      const [side, back] = [(i % 2 ? 1 : -1) * (24 + (i >> 1) * 12), 10 + (i >> 1) * 16];
      const p = {
        x: mech.x + Math.cos(mech.heading) * side + Math.sin(mech.heading) * back,
        z: mech.z - Math.sin(mech.heading) * side + Math.cos(mech.heading) * back,
      };
      const free = u.chassis.kind === 'air' || (!b.arena.obstacle(p.x, p.z, b.arena.footing(p.x, p.z), u.chassis.radius + 2) && b.arena.walkable(u.mech, bearing(u.mech, p), distance2d(u.mech, p), u.chassis.radius));
      c.post = free ? p : { x: u.mech.x, z: u.mech.z };
    }
    return distance2d(u.mech, c.post) > THERE ? c.post : null;
  }

  /** A forest fire on the next few steps: it waits until that has burnt down. */
  private flames(u: Unit, b: Battle): boolean {
    const { woods } = b.arena;
    if (!woods?.burning.length || u.chassis.kind === 'air') return false;
    const { x, z, heading } = u.mech;
    return [8, 16].some((d) => woods.flames(x - Math.sin(heading) * (d + u.chassis.radius), z - Math.cos(heading) * (d + u.chassis.radius)));
  }
}
