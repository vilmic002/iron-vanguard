import type { Battle } from './battle';
import { standing, type Squad } from './infantry';
import { alive } from './unit';
import { distance2d, type Vec2 } from './vec';

/** A place where the engineers have something to do. */
export interface Site extends Vec2 {
  id: string;
  /** What they do there, for the display */
  name: string;
  /** Seconds that all of them together need */
  time: number;
  worked: number;
  done: boolean;
  /** They can start there now. */
  open: boolean;
}

export type CrewOrder = 'aboard' | 'come' | 'work' | 'wait';
export const CREW = {
  size: 6, pace: 8.5, board: 15, reach: 80, near: 7,
  /** Seconds until one of the wounded can walk again while they ride along */
  heal: 11,
  /** Armor that they weld back on each second while the mech stands still, and how much of it they carry */
  repair: 2.2, plates: 170,
  /** Speed of the last steps to the legs of the mech, and the longest time for them */
  hop: 13, climb: 2.4,
  /** After this many seconds on the way back they turn up beside the mech, whatever river lies between */
  patience: 22,
} as const;

/** Engineers who go through the land with the player: they ride on the mech, get off where there is work, and come back. */
export class Crew {
  order: CrewOrder = 'come';
  site: Site | null = null;
  plates: number = CREW.plates;
  /** Welding right now */
  mending = false;
  readonly size: number;
  private clock = 0;
  private healing = 0;
  private lull = 0;
  private away = 0;
  /** Seconds since they were told to climb in; the battle counts them as aboard at once */
  private boarding = 0;

  constructor(readonly squad: Squad) {
    this.size = squad.soldiers.length;
    Object.assign(squad, { pace: CREW.pace, grit: 0.82 });
  }

  get count(): number {
    return standing(this.squad);
  }

  /** Whether the next order to them matters more than any to others: there is work, or they are on foot. */
  wanted(b: Battle): boolean {
    return this.count > 0 && (!this.aboard || this.open(b) !== null);
  }

  /** The place to which they could be sent now */
  offer(b: Battle): Site | null {
    return this.count > 0 && this.order !== 'work' ? this.open(b) : null;
  }

  get aboard(): boolean {
    return this.squad.aboard === true;
  }

  /** Nearest place with work that is still to be done */
  private open(b: Battle): Site | null {
    const list = b.sites.filter((s) => s.open && !s.done && distance2d(s, b.player.mech) < CREW.reach);
    return list.sort((p, q) => distance2d(p, b.player.mech) - distance2d(q, b.player.mech))[0] ?? null;
  }

  /** What one more press would tell them */
  next(b: Battle): CrewOrder {
    if (this.order === 'work') return 'come';
    const site = this.open(b);
    if (this.aboard) return site ? 'work' : 'wait';
    if (site) return 'work';
    return this.order === 'come' ? 'wait' : 'come';
  }

  command(b: Battle, order = this.next(b)): void {
    if (order === 'work') this.site = this.open(b);
    if (order === 'work' && !this.site) order = 'wait';
    if (this.aboard && order !== 'aboard') this.leave(b);
    this.order = order;
    this.clock = 0;
    b.report({ type: 'notice', text: { work: 'TEAM: ON IT', wait: 'TEAM: HOLDING HERE', come: 'TEAM: COMING TO YOU', aboard: 'TEAM ABOARD' }[order] });
  }

  private leave(b: Battle): void {
    const { squad } = this;
    const { mech, chassis } = b.player;
    squad.aboard = false;
    const back = { x: mech.x + Math.sin(mech.heading) * (chassis.radius + 4), z: mech.z + Math.cos(mech.heading) * (chassis.radius + 4) };
    const at = b.arena.obstacle(back.x, back.z, mech.y, 1.5) ? mech : back;
    this.put(b, at);
  }

  private put(b: Battle, at: Vec2): void {
    Object.assign(this.squad, { x: at.x, z: at.z, route: [] });
    for (const p of this.squad.soldiers) if (p.down === null) Object.assign(p, { x: at.x + p.dx * 0.6, z: at.z + p.dz * 0.6, y: b.arena.footing(at.x + p.dx * 0.6, at.z + p.dz * 0.6), inside: false });
  }

  /** They run to the legs of the mech and are gone one after another; the wounded are carried. */
  private board(b: Battle, dt: number): void {
    if (this.squad.soldiers.every((p) => p.inside)) return;
    this.boarding += dt;
    const { mech, chassis } = b.player;
    for (const p of this.squad.soldiers) {
      const d = distance2d(p, mech);
      if (this.boarding > CREW.climb || d < chassis.radius + 0.6 || (p.down !== null && this.boarding > 1)) p.inside = true;
      if (p.inside || p.down !== null) continue;
      const [x, z] = [p.x + ((mech.x - p.x) / d) * CREW.hop * dt, p.z + ((mech.z - p.z) / d) * CREW.hop * dt];
      Object.assign(p, { x, z, y: b.arena.footing(x, z), moving: true, heading: Math.atan2(p.x - mech.x, p.z - mech.z), walked: p.walked + (CREW.hop * dt) / 1.7 });
    }
  }

  /** Walk to a place around cliffs and houses. */
  private walk(b: Battle, to: Vec2): void {
    const { squad } = this;
    const far = distance2d(squad, to);
    const straight = Math.atan2(squad.x - to.x, squad.z - to.z);
    const heading = far < 20 && (far < 9 || b.arena.walkable(squad, straight, far - 4, 1.5)) ? null : b.arena.pathHeading('crew', squad, to, b.time);
    squad.route = [heading === null ? { x: to.x, z: to.z } : { x: squad.x - Math.sin(heading) * 13, z: squad.z - Math.cos(heading) * 13 }];
  }

  step(b: Battle, dt: number): void {
    const { squad } = this;
    const { player } = b;
    if (!alive(player) || this.count === 0) return;
    if (this.aboard) {
      this.order = 'aboard';
      squad.x = player.mech.x;
      squad.z = player.mech.z;
      this.board(b, dt);
      this.tend(b, dt);
      return;
    }
    this.away = this.order === 'come' && distance2d(squad, player.mech) > 30 ? this.away + dt : 0;
    if (this.away > CREW.patience && !player.mech.airborne) {
      const back = { x: player.mech.x + Math.sin(player.mech.heading) * 11, z: player.mech.z + Math.cos(player.mech.heading) * 11 };
      this.put(b, b.arena.obstacle(back.x, back.z, player.mech.y, 1.5) ? player.mech : back);
    }
    const goal = this.order === 'work' ? this.site : this.order === 'come' ? player.mech : null;
    if ((this.clock -= dt) <= 0) {
      this.clock = 0.35;
      if (!goal) squad.route = [];
      else if (this.order === 'work' && distance2d(squad, goal) < CREW.near) squad.route = [];
      else this.walk(b, goal);
    }
    if (this.order === 'work' && this.site) this.work(b, this.site, dt);
    if (this.order === 'come' && !player.mech.airborne && distance2d(squad, player.mech) < CREW.board && Math.abs(player.mech.speed) < 11) {
      squad.aboard = true;
      this.boarding = 0;
      squad.route = [];
      squad.target = null;
      b.report({ type: 'notice', text: 'TEAM ABOARD' });
    }
  }

  private work(b: Battle, s: Site, dt: number): void {
    if (s.done || !s.open) {
      this.order = 'come';
      return;
    }
    if (distance2d(this.squad, s) > CREW.near + 3) return;
    s.worked += (dt * this.count) / this.size;
    if (s.worked < s.time) return;
    s.worked = s.time;
    s.done = true;
    this.order = 'come';
    this.clock = 0;
    b.report({ type: 'notice', text: 'WORK DONE' });
  }

  /** On board they patch up each other, and the mech whenever it stands still. */
  private tend(b: Battle, dt: number): void {
    const hurt = this.squad.soldiers.find((p) => p.down !== null);
    if (hurt && (this.healing += dt) > CREW.heal) {
      this.healing = 0;
      Object.assign(hurt, { down: null, vx: 0, vy: 0, vz: 0 });
    }
    this.mending = false;
    this.lull = Math.abs(b.player.mech.speed) < 1 && !b.player.mech.airborne ? this.lull + dt : 0;
    if (this.lull < 1.5 || this.plates <= 0) return;
    const amount = Math.min(this.plates, CREW.repair * dt);
    this.mending = b.repair(b.player, amount);
    if (!this.mending) return;
    this.plates -= amount;
    if (this.plates <= 0) b.report({ type: 'notice', text: 'TEAM: NO ARMOR PLATES LEFT' });
  }
}
