import type { AiState } from './ai';
import type { Battle } from './battle';
import { alive, condition, mountAlive, type Unit } from './unit';
import { bearing, distance2d, wrapAngle, type Vec2 } from './vec';

/**
 * How clever machines are. The difficulty chooses a level; a single machine can have its own in `ai.tactics`,
 * for example the elite of a faction.
 */
export interface Tactics {
  /** Seconds between two decisions */
  pace: number;
  /** How readily it goes behind something when it is hurt, hot or out of shots, 0..1 */
  cover: number;
  /** Largest share of a group that goes round the enemy while the others keep it busy, 0..1 */
  flank: number;
  /** Whoever meets an enemy wakes its friends within this distance, in metres. Of all of these it changes the difficulty most: 70 on Normal halved the victories in Timberline. */
  call: number;
  /** How much it prefers enemies that are damaged already, 0..1 */
  focus: number;
}

export const LEVELS = {
  /** Every machine for itself; also the automatic pilot of the tests, so that it does not get better together with the enemy */
  plain: { pace: 3, cover: 0, flank: 0, call: 0, focus: 0 },
  easy: { pace: 3.5, cover: 0.5, flank: 0, call: 0, focus: 0 },
  normal: { pace: 3, cover: 0.7, flank: 0.34, call: 0, focus: 0 },
  hard: { pace: 1.6, cover: 1, flank: 0.5, call: 60, focus: 0.6 },
} as const satisfies Record<string, Tactics>;

/** Level that belongs to the strength of the enemy, unless a battle names one. */
export const levelFor = (power: number): Tactics => (power < 0.33 ? LEVELS.easy : power < 0.6 ? LEVELS.normal : LEVELS.hard);

/** What a kind of machine likes to do, 0..1 */
interface Habits {
  flank: number;
  cover: number;
  /** Hides while it reloads, and comes out again to shoot */
  peek: number;
}
const HABITS: Record<string, Habits> = {
  lelek: { flank: 1, cover: 1, peek: 0 },
  rys: { flank: 1, cover: 0.8, peek: 0 },
  sakal: { flank: 0.6, cover: 0.6, peek: 0 },
  kondor: { flank: 0, cover: 0.6, peek: 1 },
  // Relies on its armour.
  kolos: { flank: 0, cover: 0, peek: 0 },
  scout: { flank: 0.9, cover: 0.3, peek: 0 },
  tank: { flank: 0.3, cover: 0.6, peek: 0 },
  truck: { flank: 0, cover: 0.8, peek: 1 },
  heli: { flank: 0.8, cover: 0, peek: 0 },
  // Brings its squad and leaves the fighting to others.
  apc: { flank: 0, cover: 0.5, peek: 0 },
};
const NOTHING: Habits = { flank: 0, cover: 0, peek: 0 };

/** Everything that a decision is based on. New mechanics add what they need here. */
export interface Situation {
  u: Unit;
  ai: AiState;
  battle: Battle;
  tactics: Tactics;
  habits: Habits;
  /** Null while it is not fighting */
  target: Unit | null;
  distance: number;
  /** Distance from which it likes to fight */
  preferred: number;
  /** Others of its side who fight the same enemy */
  mates: Unit[];
  /** How hot a forest fire makes the place where it stands, 0..1 */
  fire: number;
}

/** One thing a machine can decide to do. To teach all of them something new, add an entry to MANEUVERS. */
export interface Maneuver {
  id: string;
  /** Seconds: most for the way, waiting after the arrival, and rest before the same machine does it again */
  time: number;
  wait: number;
  rest: number;
  /** A matter of life: done also without an enemy, against orders, and instead of whatever it is doing */
  urgent?: boolean;
  /** Done also by whoever has no enemy in sight */
  alone?: boolean;
  /** Seconds after which the place is chosen anew on the way, for goals that move; 0 for never */
  renew: number;
  /** How much it wants to do this now; 0 means not at all. The strongest wish wins. */
  wish(s: Situation): number;
  /** Where to go for it; null when there is no such place here. */
  place(s: Situation): Vec2 | null;
  /** Whether it has got what it wanted before the time is up; asked whenever the place is chosen anew */
  done?(s: Situation): boolean;
}

/** What a machine is doing at the moment */
export interface Plan {
  maneuver: Maneuver;
  to: Vec2;
  left: number;
  renew: number;
  /** Seconds since it arrived, 0 on the way */
  there: number;
  /** Friend who keeps the enemy busy meanwhile, and the side on which it goes round, seen from the enemy */
  mate: Unit | null;
  side: number;
}

const heat = (u: Unit) => u.heat / u.heatCap;
/** Share of its weapons that need more than a moment until the next shot */
function reloading(u: Unit): number {
  const guns = u.mounts.filter((m) => mountAlive(u, m));
  return guns.length ? guns.filter((m) => m.cooldown > 1.2).length / guns.length : 0;
}
const doing = (u: Unit, id: string) => u.ai?.plan?.maneuver.id === id;
/** Friend who fights the enemy from where it is */
const keeper = (mates: readonly Unit[]) => mates.find((m) => !m.ai!.plan && m.ai!.canSee);

export const MANEUVERS: readonly Maneuver[] = [
  {
    id: 'fire', time: 7, wait: 0, rest: 0, renew: 1, urgent: true,
    wish: ({ fire }) => (fire > SCORCHED ? 2 : 0),
    place: unburnt,
    done: ({ fire }) => fire === 0,
  },
  {
    id: 'cover', time: 12, wait: 5, rest: 16, renew: 0,
    wish({ u, ai, tactics, habits, target }) {
      if (!target || !ai.canSee) return 0;
      const hurt = condition(u) < 0.5 ? 0.9 : 0;
      const hot = heat(u) > 0.65 ? 0.7 : 0;
      return Math.max(hurt * habits.cover, hot * habits.cover, reloading(u) > 0.6 ? habits.peek * 0.6 : 0) * tactics.cover;
    },
    place: (s) => hidden(s, s.habits.peek ? 70 : 110),
  },
  {
    // Hit from farther away than it can shoot: out of the line of fire, wherever that is.
    id: 'withdraw', time: 14, wait: 7, rest: 12, renew: 0, alone: true,
    wish: ({ ai, target }) => (!target && ai.from && ai.outranged && ai.shock > 34 ? 1.2 : 0),
    place: (s) => hidden(s, 110),
  },
  {
    id: 'flank', time: 24, wait: 0, rest: 14, renew: 3,
    wish({ battle, tactics, habits, target, mates, distance, preferred }) {
      if (!target || distance > Math.max(150, preferred * 2)) return 0;
      // Somebody has to keep the enemy busy in the meantime.
      const going = mates.filter((m) => doing(m, 'flank')).length;
      if (!keeper(mates) || going + 1 > Math.max(1, Math.floor((mates.length + 1) * tactics.flank))) return 0;
      return tactics.flank > 0 ? habits.flank * (0.4 + battle.random() * 0.5) : 0;
    },
    place: around,
    done: (s) => apart(s) > SPREAD,
  },
];

/** Heat of a forest fire that nobody stays in */
const SCORCHED = 0.08;

/** Nearest place out of the fire, with as few flames as possible on the way. It leads against the wind rather than with it, because the fire follows there. */
function unburnt(s: Situation): Vec2 | null {
  const { u, battle: { arena } } = s;
  const woods = arena.woods!;
  let best: Vec2 | null = null;
  let least = Infinity;
  for (const r of [22, 38, 56, 80]) {
    for (let i = 0; i < 12; i++) {
      const a = i * 0.5236;
      const d = { x: -Math.sin(a), z: -Math.cos(a) };
      const p = { x: u.mech.x + d.x * r, z: u.mech.z + d.z * r };
      if (woods.hot(p.x, p.z) > 0 || !free(s, p) || !arena.walkable(u.mech, a, r, u.chassis.radius)) continue;
      let flames = 0;
      for (let k = 6; k < r; k += 8) flames += woods.hot(u.mech.x + d.x * k, u.mech.z + d.z * k);
      const cost = r / 8 + flames * 5 + (d.x * woods.blows.x + d.z * woods.blows.z) * 2;
      if (cost < least) [least, best] = [cost, p];
    }
    // Farther places are no better.
    if (best) return best;
  }
  return best;
}

/** Farther from the middle than this, places are left alone, so that fights do not end at the edge. */
const INNER = 0.72;

/** Whether somebody can stand at a place. */
function free({ u, ai: { zone }, battle: { arena } }: Situation, p: Vec2): boolean {
  // A guard does not leave what it guards.
  if (zone && (p.x < zone.west || p.x > zone.east || p.z < zone.north || p.z > zone.south)) return false;
  if (Math.hypot(p.x, p.z) > arena.edge * INNER) return false;
  if (arena.woods && arena.woods.hot(p.x, p.z) > 0) return false;
  return u.chassis.kind === 'air' || (!arena.obstacle(p.x, p.z, arena.terrain.height(p.x, p.z), u.chassis.radius + 2) && arena.walkable(p, 0, 4, u.chassis.radius));
}

/** Whether the way there is not much longer than the straight line. */
function reachable({ u, battle }: Situation, p: Vec2, most: number): boolean {
  if (u.chassis.kind === 'air') return true;
  battle.arena.forgetPath(`m${u.id}`);
  const way = battle.arena.pathLength(`m${u.id}`, u.mech, p, battle.time);
  return way !== null && way < most;
}

/** Nearest place that the enemy cannot see. It comes from the shape of the map alone, so every new map works. */
function hidden(s: Situation, reach: number): Vec2 | null {
  const { u, ai, battle: { arena }, target } = s;
  const threat = target?.mech ?? { ...ai.from!, y: arena.footing(ai.from!.x, ai.from!.z) };
  const eye = { x: threat.x, y: threat.y + (target?.chassis.height ?? 9) * 0.9, z: threat.z };
  const away = bearing(threat, u.mech);
  let tries = 2;
  for (let r = 18; r <= reach; r += r < 50 ? 14 : 24) {
    // Away from the enemy first, then more and more to the sides; never towards it
    for (const turn of [0, 0.5, -0.5, 1, -1, 1.5, -1.5]) {
      const a = away + turn * s.ai.side;
      const p = { x: u.mech.x - Math.sin(a) * r, z: u.mech.z - Math.cos(a) * r };
      if (!free(s, p)) continue;
      // Both shoulders have to be behind it, because nobody stops on the spot and the enemy moves too.
      const seen = [-5, 5].some((k) => {
        const [x, z] = [p.x + Math.cos(away) * k, p.z - Math.sin(away) * k];
        return arena.clear(eye, { x, y: arena.terrain.height(x, z) + u.chassis.height * 0.85, z });
      });
      if (seen) continue;
      if (reachable(s, p, r * 2 + 30)) return p;
      if (--tries === 0) return null;
    }
  }
  return null;
}

/** Angle between two friends, seen from the enemy, at which it cannot face both */
const SPREAD = 1.9;

/** Angle between this machine and the friend who keeps the enemy busy, to the left or to the right, seen from the enemy */
function bend({ u, ai, target, mates }: Situation): number | null {
  // On the way it stays with the friend it has started with.
  const friend = ai.plan?.mate ?? keeper(mates);
  return friend && target ? wrapAngle(bearing(target.mech, u.mech) - bearing(target.mech, friend.mech)) : null;
}
const apart = (s: Situation) => Math.abs(bend(s) ?? Math.PI);

/** The next stretch on an arc round the enemy, until it stands between this machine and the friend who keeps it busy. */
function around(s: Situation): Vec2 | null {
  const { u, ai, target, mates, preferred, distance } = s;
  const off = bend(s);
  if (off === null || Math.abs(off) > SPREAD) return null;
  const t = target!.mech;
  const mine = bearing(t, u.mech);
  // On the side where it stands already, unless another one goes round there.
  let side = ai.plan?.side ?? (Math.sign(off) || ai.side);
  const other = ai.plan ? undefined : mates.find((m) => doing(m, 'flank'));
  if (other?.ai!.plan!.side === side) side = -side;
  const far = Math.max(45, Math.min(distance, preferred));
  let tries = 3;
  for (const turn of [0.7, 1, 0.4]) {
    for (const wide of [1, 1.35, 0.75]) {
      const a = mine + turn * side;
      const p = { x: t.x - Math.sin(a) * far * wide, z: t.z - Math.cos(a) * far * wide };
      if (!free(s, p)) continue;
      if (reachable(s, p, distance2d(u.mech, p) * 2 + 40)) return p;
      if (--tries === 0) return null;
    }
  }
  return null;
}

export const tacticsOf = (u: Unit, battle: Battle): Tactics => (u.player ? LEVELS.plain : u.ai?.tactics ?? battle.tactics[u.team]);

/** When somebody last searched for a place. Only one machine does so in each step, so that big battles do not stutter; the others wait for their turn. */
const searched = new WeakMap<Battle, number>();

/** Keep the plan up to date, or make a new one. Runs for every machine in each step, but looks at the map only now and then. */
export function plan(u: Unit, battle: Battle, preferred: number, brawler: boolean, dt: number): Plan | null {
  const ai = u.ai!;
  const tactics = tacticsOf(u, battle);
  const target = u.target && alive(u.target) ? u.target : null;
  const { woods } = battle.arena;
  const fire = woods && u.chassis.kind !== 'air' ? woods.hot(u.mech.x, u.mech.z) : 0;
  for (const id in ai.rests) ai.rests[id]! -= dt;

  // Everything that can be known, only when it is needed
  const look = (): Situation => ({
    u, ai, battle, tactics, target, preferred, fire, habits: HABITS[u.chassis.id] ?? NOTHING,
    distance: target ? distance2d(u.mech, target.mech) : Infinity,
    mates: target ? battle.units.filter((m) => m !== u && m.team === u.team && !m.player && m.ai && alive(m) && m.target === target) : [],
  });

  const busy = searched.get(battle) === battle.time;
  const p = ai.plan;
  // Nothing else counts in a fire.
  if (fire > SCORCHED && !p?.maneuver.urgent) {
    ai.plan = null;
    ai.decide = 0;
  }
  if (p && ai.plan) {
    const { maneuver } = p;
    p.left -= dt;
    p.renew -= dt;
    if (p.there > 0 || (maneuver.wait > 0 && distance2d(u.mech, p.to) < 6)) p.there += dt;
    // Found where it hides
    const found = p.there > 0.7 && ai.canSee;
    let goes = (target !== null || maneuver.urgent === true || maneuver.alone === true) && !found && (p.there > 0 ? p.there < maneuver.wait : p.left > 0);
    if (goes && !busy && maneuver.renew > 0 && (p.renew <= 0 || distance2d(u.mech, p.to) < 10)) {
      p.renew = maneuver.renew;
      searched.set(battle, battle.time);
      const s = look();
      const to = maneuver.done?.(s) ? null : maneuver.place(s);
      if (to) p.to = to;
      // Without a next place it still goes to the last one.
      else if (maneuver.done?.(s) || distance2d(u.mech, p.to) < 10) goes = false;
    }
    if (goes) return p;
    ai.plan = null;
    ai.rests[maneuver.id] = maneuver.rest;
  }

  ai.decide -= dt;
  if (ai.decide > 0 || busy || u.mobility.maxSpeed <= 0) return null;
  ai.decide = tactics.pace * (0.8 + battle.random() * 0.4);
  // Whoever has an order, or comes close to strike, has made up its mind.
  const settled = brawler || ai.order === 'follow' || ai.order === 'hold';
  if (settled && fire <= SCORCHED) return null;
  const s = look();
  let best: Maneuver | null = null;
  let most = 0.25;
  for (const m of MANEUVERS) {
    if ((ai.rests[m.id] ?? 0) > 0 || (settled && !m.urgent)) continue;
    const wish = m.wish(s);
    if (wish <= most) continue;
    most = wish;
    best = m;
  }
  if (!best) return null;
  searched.set(battle, battle.time);
  const to = best.place(s);
  if (!to) {
    // Nothing of the kind around here; do not search again at once.
    ai.rests[best.id] = best.urgent ? 0.5 : 4;
    return null;
  }
  const side = target ? Math.sign(wrapAngle(bearing(target.mech, to) - bearing(target.mech, u.mech))) || 1 : 1;
  return (ai.plan = { maneuver: best, to, left: best.time, renew: best.renew, there: 0, mate: keeper(s.mates) ?? null, side });
}

/** Whether friends are on their way round the enemy, so that whoever stays should keep it busy. */
export const pinning = (u: Unit, battle: Battle): boolean =>
  u.target !== null && battle.units.some((m) => m !== u && m.team === u.team && m.target === u.target && alive(m) && doing(m, 'flank'));

/** Wake friends nearby. Where the enemy has to be noticed first, guards raise the alarm in their own way. */
export function call(u: Unit, battle: Battle): void {
  const { call: reach } = tacticsOf(u, battle);
  if (reach <= 0 || battle.guarded) return;
  for (const m of battle.units) if (m !== u && m.team === u.team && m.ai && m.ai.sight > 0 && alive(m) && distance2d(m.mech, u.mech) < reach) m.ai.alerted = true;
}
