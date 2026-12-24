import type { Building } from './arena';
import { ALERT, findWreck, reached, stepAlert, type Sting } from './alert';
import type { Battle } from './battle';
import { NO_CONTROLS, type MechControls } from './mech';
import { cloakReach, alive, centre, cloaked, condition, lowered, mountAlive, type Mount, type Order, type Unit } from './unit';
import { CURIOUS, HUNTER, traced, visibility } from './stealth';
import { call, pinning, plan, tacticsOf, type Plan, type Tactics } from './tactics';
import { bearing, clamp, distance2d, wrapAngle, type Random, type Vec2, type Vec3 } from './vec';

export interface AiState {
  order: Order;
  /** Unit that a wingman follows. */
  leader: Unit | null;
  /** Place to guard or walk to while nothing is in sight. */
  post: Vec2 | null;
  /** Area that it does not leave */
  zone: { west: number; east: number; north: number; south: number } | null;
  /** Building to destroy. */
  siege: Building | null;
  /** Hostile units farther than this are ignored until the unit is attacked. */
  sight: number;
  alerted: boolean;
  side: number;
  sideTimer: number;
  stuck: number;
  /** Where it was a while ago, and how long it has been trying to get away from there */
  spot: Vec2;
  trying: number;
  reverse: number;
  hold: number;
  think: number;
  canSee: boolean;
  jump: number;
  error: Vec3;
  /** How sure a guard is that somebody is there, 0..1; at 1 it attacks. */
  notice: number;
  /** Where it suspects somebody, and seconds left of looking around there. */
  seen: Vec2 | null;
  search: number;
  /** Seconds left of being on its guard after a shock, and of looking at what caused it */
  shock: number;
  gaze: number;
  /** Where it believes the shot came from */
  from: Vec2 | null;
  /** Seconds until it has warned the others by radio, 0 when it is not about to, and whether they know already */
  word: number;
  told: boolean;
  /** Seconds at a suspicious place without finding anybody */
  linger: number;
  /** The last hits it took, seconds left of firing at where they came from, and whether that is too far for its weapons */
  sting: Sting | null;
  blind: number;
  outranged: boolean;
  /** Seconds since it last saw its target, and seconds it has been fighting. */
  lost: number;
  contact: number;
  /** Places it walks to one after another, and its speed on the way. */
  patrol: readonly Vec2[] | null;
  leg: number;
  pace: number;
  /** Seconds left of falling back. */
  retreat: number;
  /** 0..1; better pilots aim more precisely and shoot more often. */
  skill: number;
  /** Own level of cleverness, or null for that of its side */
  tactics: Tactics | null;
  /** What it has decided to do, seconds until the next decision, and until it may do the same again */
  plan: Plan | null;
  decide: number;
  rests: Record<string, number>;
  /** What a cloaked hunter is about to do, and for how many seconds more */
  hunt: { phase: 'stalk' | 'strike' | 'slip' | 'lurk'; left: number; health: number } | null;
  /** Keeps the enemy busy while others go round it. */
  pins: boolean;
}

export interface AiOrders {
  controls: MechControls;
  aim: Vec3 | null;
  fire: Mount[];
}

export function createAi(random: Random, skill = 0.5, sight = 420): AiState {
  return {
    order: 'free', leader: null, post: null, zone: null, siege: null, sight, alerted: false,
    side: random() < 0.5 ? -1 : 1, sideTimer: 4 + random() * 6, stuck: 0, reverse: 0, spot: { x: 0, z: 0 }, trying: 0,
    hold: 0.8 + random() * 1.5, think: random() * 0.3, canSee: false, jump: 4 + random() * 10,
    error: { x: 0, y: 0, z: 0 }, retreat: 0, skill,
    notice: 0, seen: null, search: 0, shock: 0, gaze: 0, from: null, word: 0, told: false, linger: 0, sting: null, blind: 0, outranged: false, lost: 0, contact: 0, patrol: null, leg: 0, pace: 0.35,
    tactics: null, plan: null, decide: random() * 2, rests: {}, hunt: null, pins: false,
  };
}

/** How each class fights: distance it keeps as a share of its range, and the courses it takes around its target. */
interface Style {
  keep: number;
  near: number;
  far: number;
  /** Angles to the direct course when too far, at a good distance, and too close. */
  course: readonly [number, number, number];
  /** Seconds between changes of side. */
  swing: number;
  /** Weapons fired at once. */
  volley: number;
  /** Share of its condition below which it breaks off for a while. */
  nerve: number;
}
const NORMAL: Style = { keep: 0.45, near: 70, far: 240, course: [0.7, 1.45, 2.1], swing: 6, volley: 2, nerve: 0 };
const STYLES: Record<string, Style> = {
  // Runs circles around its victim, changes direction all the time.
  rys: { keep: 0.3, near: 45, far: 110, course: [0.55, 1.5, 2], swing: 3.5, volley: 2, nerve: 0.35 },
  lelek: { keep: 0.5, near: 90, far: 260, course: [0.55, 1.5, 2.2], swing: 4, volley: 2, nerve: 0.5 },
  sakal: { ...NORMAL, nerve: 0.3 },
  // Stays away and backs off when somebody comes close.
  kondor: { keep: 0.55, near: 170, far: 360, course: [0.5, 1.4, 2.5], swing: 9, volley: 2, nerve: 0 },
  // Walks straight at you and fires everything at once.
  kolos: { keep: 0.28, near: 80, far: 150, course: [0.1, 0.6, 1.3], swing: 14, volley: 2, nerve: 0 },
  scout: { ...NORMAL, near: 40, far: 90, swing: 4 },
  apc: { ...NORMAL, near: 70, far: 120, swing: 7 },
  truck: { ...NORMAL, keep: 0.6, near: 200, far: 480 },
  heli: { keep: 0.4, near: 70, far: 130, course: [0.25, 1.3, 1.9], swing: 5, volley: 2, nerve: 0 },
};

/** Carries a blade, a saw or a hammer and comes close to use it. */
const BRAWLER: Style = { keep: 0, near: 8, far: 8, course: [0.1, 0.15, 0.6], swing: 5, volley: 2, nerve: 0 };

const axis = (v: number) => clamp(v, -1, 1);

const eyeOf = (u: Unit): Vec3 => ({ x: u.mech.x, y: u.mech.y + u.chassis.height * 0.9, z: u.mech.z });

function chooseTarget(u: Unit, ai: AiState, battle: Battle): Unit | null {
  const hidden = (other: Unit) => cloaked(other) && distance2d(u.mech, other.mech) > cloakReach(other) && !(other === u.target && traced(eyeOf(u), other, battle.arena));
  if (ai.order === 'attack' && u.target && alive(u.target)) return u.target;
  const { focus } = tacticsOf(u, battle);
  let best: Unit | null = null;
  let score = Infinity;
  for (const other of battle.units) {
    if (other.team === u.team || !alive(other) || hidden(other)) continue;
    // Air defence sees and prefers whoever flies.
    const d = distance2d(u.mech, other.mech) * (u.chassis.id === 'flak' ? (other.mech.airborne ? 0.45 : 1.3) : 1);
    if (d > (ai.alerted ? ai.sight * 2 : ai.sight)) continue;
    // Prefer near targets, stay with the current one, and favour the player a little.
    const s = d * (other === u.target ? (ai.plan ? 0.4 : 0.7) : 1) * (other.player ? 0.85 : 1) * (other.chassis.kind === 'mech' ? 1 : 1.25) * (other.hologram !== null ? 0.5 : 1)
      * (focus > 0 ? 1 - focus * 0.4 * (1 - condition(other)) : 1);
    if (s < score) {
      score = s;
      best = other;
    }
  }
  return best;
}

/** What a guard makes of what it sees. It has to be sure before it attacks, and remembers where it last saw somebody. */
function watch(u: Unit, ai: AiState, battle: Battle, dt: number): Unit | null {
  findWreck(battle, u);
  const sight = ai.sight * (ai.alerted ? 1.8 : ai.shock > 0 ? ALERT.sharp : 1);
  let best: Unit | null = null;
  let score = 0;
  for (const other of battle.units) {
    if (other.team === u.team || !alive(other)) continue;
    // Air defence sees whoever flies much better.
    const v = other === u.target && traced(eyeOf(u), other, battle.arena) ? 0.6 : visibility(u, other, sight * (u.chassis.id === 'flak' && other.mech.airborne ? 1.8 : 1), battle.arena);
    const s = v * (other === u.target ? 1.5 : 1) * (other.player ? 1.15 : 1) * (other.hologram !== null ? 1.6 : 1);
    if (s <= score) continue;
    score = s;
    best = other;
  }
  if (best) {
    ai.notice = Math.min(1, ai.notice + Math.min(1, score) * dt * (ai.alerted || ai.search > 0 ? 3 : 1.5));
    ai.lost = 0;
    if (ai.notice >= CURIOUS) {
      ai.seen = { x: best.mech.x, z: best.mech.z };
      ai.search = Math.max(ai.search, 16);
    }
    if (ai.notice >= 1) return best;
  } else {
    ai.lost += dt;
    if (!u.target) ai.notice = Math.max(0, ai.notice - dt * 0.12);
  }
  const old = u.target;
  if (!old || !alive(old)) return null;
  // Out of sight: it still knows for a while where the other one went.
  if (ai.lost < 5 && !cloaked(old)) return old;
  ai.seen = { x: old.mech.x, z: old.mech.z };
  ai.search = 25;
  ai.notice = 0.6;
  return null;
}

/** Largest angle between the legs and the enemy at which the torso still reaches it, also when it changes sides */
const BEARING = 1.5;

/** Turn towards a heading, avoiding obstacles that are right in front. */
function steer(u: Unit, wanted: number, side: number, battle: Battle): number {
  for (const turn of [0, 0.45, -0.45, 0.95, -0.95, 1.5, -1.5]) {
    const angle = wanted + turn * side;
    if (battle.arena.walkable(u.mech, angle, 22, u.chassis.radius)) return angle;
  }
  return wanted;
}

export function think(u: Unit, battle: Battle, dt: number): AiOrders {
  const ai = u.ai!;
  const m = u.mech;
  // A hunter uses its blade only while it strikes.
  const brawler = !u.player && (!ai.hunt || ai.hunt.phase === 'stalk' || ai.hunt.phase === 'strike') && u.mounts.some((w) => w.spec.melee && mountAlive(u, w));
  const style = u.player ? NORMAL : brawler ? BRAWLER : (STYLES[u.chassis.id] ?? NORMAL);
  const { arena, random, time } = battle;
  ai.hold -= dt;
  ai.sideTimer -= dt;
  ai.jump -= dt;
  if (u.target) ai.contact += dt;
  else if (battle.guarded) {
    if (!u.player) stepAlert(battle, u, dt);
    ai.contact = 0;
    ai.search = Math.max(0, ai.search - dt);
    if (ai.search === 0) {
      ai.seen = null;
      ai.alerted = false;
    }
  }
  else if (ai.search > 0 && !u.player && (ai.search -= dt) <= 0) Object.assign(ai, { search: 0, seen: null });
  if (ai.sideTimer <= 0) {
    ai.side = -ai.side;
    ai.sideTimer = style.swing * (0.7 + random());
  }

  ai.think -= dt;
  if (ai.think <= 0) {
    ai.think = 0.3;
    const before = u.target;
    u.target = !battle.guarded || u.team === 0 || ai.sight >= HUNTER || ai.order === 'attack' ? chooseTarget(u, ai, battle) : ai.sight > 0 ? watch(u, ai, battle, 0.3) : null;
    if (u.target && !before) call(u, battle);
    // It has lost somebody in a cloak and looks for him where he was last.
    if (before && !u.target && !u.player && alive(before) && cloaked(before)) Object.assign(ai, { seen: { x: before.mech.x, z: before.mech.z }, search: 25, notice: 0.6 });
    ai.pins = !u.player && !ai.plan && pinning(u, battle);
    if (ai.siege?.dead) ai.siege = null;
    const guess = !u.target && !ai.siege && ai.blind > 0 && ai.from ? { x: ai.from.x, y: arena.footing(ai.from.x, ai.from.z) + 6, z: ai.from.z } : null;
    const goal = guess ?? (u.target ? centre(u.target) : ai.siege ? { x: ai.siege.x, y: ai.siege.y + ai.siege.h * 0.6, z: ai.siege.z } : null);
    const eye = { x: m.x, y: m.y + u.chassis.height * 0.75 - lowered(u), z: m.z };
    ai.canSee = false;
    if (goal && (u.target || guess)) ai.canSee = arena.clear(eye, goal);
    else if (goal && ai.siege) {
      const l = Math.hypot(goal.x - eye.x, goal.y - eye.y, goal.z - eye.z);
      const hit = arena.ray(eye, { x: (goal.x - eye.x) / l, y: (goal.y - eye.y) / l, z: (goal.z - eye.z) / l }, l);
      ai.canSee = hit === null || hit.building === ai.siege;
    }
    if (u.target) {
      const d = distance2d(m, u.target.mech);
      const jammed = u.target.modules.includes('jammer') ? 1.6 : 1;
      const size = (0.5 + d * 0.013 + Math.abs(u.target.mech.speed) * 0.07 + (u.target.mech.airborne && u.chassis.id !== 'flak' ? 2 : 0)) * (1.7 - ai.skill) * jammed
        // Of a cloaked one it knows only about where he went.
        * (cloaked(u.target) && u.target.vanished ? 1.4 + distance2d(u.target.vanished, u.target.mech) * 0.08 : 1);
      const drift = (v: number) => v * 0.6 + (random() * 2 - 1) * size;
      ai.error = { x: drift(ai.error.x), y: drift(ai.error.y) * 0.8, z: drift(ai.error.z) };
    } else if (guess) {
      const size = distance2d(m, guess) * ALERT.miss;
      ai.error = { x: (random() * 2 - 1) * size, y: (random() * 2 - 1) * size * 0.4, z: (random() * 2 - 1) * size };
    } else ai.error = { x: 0, y: 0, z: 0 };
  }

  const target = u.target && alive(u.target) ? u.target : null;
  // Fire at a place where somebody must be, though nobody can be seen there
  const guess = !target && !ai.siege && ai.blind > 0 && ai.from ? { x: ai.from.x, y: arena.footing(ai.from.x, ai.from.z) + 6, z: ai.from.z } : null;
  const goalPoint: Vec3 | null = guess ?? (target ? centre(target) : ai.siege ? { x: ai.siege.x, y: ai.siege.y + ai.siege.h * 0.5, z: ai.siege.z } : null);
  const distance = goalPoint ? distance2d(m, goalPoint) : Infinity;
  const guns = u.mounts.filter((w) => mountAlive(u, w));
  // Range at which most of the damage can be dealt
  let power = 0;
  let reach = 0;
  for (const { spec, barrels } of guns) {
    const dps = (barrels.length * spec.damage * spec.salvo) / (spec.cooldown + spec.interval * spec.salvo);
    power += dps;
    reach += dps * spec.range;
  }
  reach /= power || 1;
  const preferred = clamp(reach * style.keep, style.near, style.far);

  const current = plan(u, battle, preferred, brawler, dt);
  // Once in a fight a badly damaged light mech turns away; the cleverer ones look for real cover instead.
  if (tacticsOf(u, battle).cover === 0 && style.nerve > 0 && ai.retreat === 0 && u.team === 1 && target && condition(u) < style.nerve) ai.retreat = 4.5;
  if (ai.retreat > 0) ai.retreat = Math.max(0.001, ai.retreat - dt);

  const controls: MechControls = { ...NO_CONTROLS };
  if (u.mobility.maxSpeed > 0) move();

  function move(): void {
    let course: number | null = null;
    let throttle = 1;
    let backs = false;
    const flies = u.chassis.kind === 'air';
    const path = (key: string, to: Vec2) => flies ? bearing(m, to) : arena.pathHeading(key, m, to, time);
    const { leader } = ai;
    const leaderFar = leader && alive(leader) && distance2d(m, leader.mech) > (target ? 230 : 45);

    if (ai.order === 'hold' && !current?.maneuver.urgent) throttle = 0;
    else if (!current?.maneuver.urgent && leader && alive(leader) && (ai.order === 'follow' ? distance2d(m, leader.mech) > 40 : ai.order === 'free' && leaderFar)) {
      course = path(`u${leader.id}`, leader.mech);
    } else if (ai.order === 'follow' && !current?.maneuver.urgent) throttle = 0;
    else if (current) {
      const rest = distance2d(m, current.to);
      const straight = bearing(m, current.to);
      // The squares of the path finding are too coarse for the last stretch.
      if (current.there > 0) throttle = 0;
      else course = flies || (rest < 30 && arena.walkable(m, straight, rest, u.chassis.radius)) ? straight : path(`m${u.id}`, current.to) ?? straight;
      if (current.maneuver.wait > 0 && rest < 30) throttle *= Math.max(0.3, rest / 30);
    } else if (goalPoint && !guess) {
      const direct = bearing(m, goalPoint);
      if (ai.canSee && distance < preferred * 1.5) {
        // Circle; close in or back off to stay at the preferred distance.
        const offset = ai.retreat > 0.01 ? 2.7 : style.course[distance > preferred * 1.15 ? 0 : distance > preferred * 0.65 ? 1 : 2];
        // Too close: a hunter goes backwards with its face to the enemy. If it turned away, its weapons could not follow.
        backs = !!ai.hunt && !brawler && offset > BEARING && ai.retreat <= 0.01 && u.chassis.yawLimit < 2.9;
        if (backs) {
          const free = arena.walkable(m, m.heading + Math.PI, 16, u.chassis.radius);
          course = direct + (free ? 0.45 : BEARING) * ai.side;
          throttle = free ? -1 : 0.7;
        } else course = flies ? direct + offset * ai.side : steer(u, direct + offset * ai.side, ai.side, battle);
        // Enemies walk a stretch, then stand and shoot, instead of running circles without a break.
        if (!backs && u.team === 1 && u.chassis.kind === 'mech' && !brawler && ai.retreat <= 0.01 && distance < preferred * 1.15) throttle = ai.sideTimer < style.swing * (ai.pins ? 0.75 : 0.45) ? 0 : 0.8;
      } else {
        course = path(target ? `u${target.id}` : `b${ai.siege!.id}`, goalPoint) ?? direct;
      }
    } else if (ai.seen) {
      if (!reached(battle, u, `s${u.id}`, ai.seen, 22)) {
        course = path(`s${u.id}`, ai.seen);
        throttle = 0.55;
      } else throttle = 0;
    } else if (ai.patrol) {
      const next = ai.patrol[ai.leg % ai.patrol.length]!;
      const key = `p${Math.round(next.x)},${Math.round(next.z)}`;
      if (reached(battle, u, key, next, 24)) ai.leg++;
      course = path(key, next);
      throttle = ai.pace;
    } else if (ai.post && !reached(battle, u, `p${Math.round(ai.post.x)},${Math.round(ai.post.z)}`, ai.post, 25)) {
      course = path(`p${Math.round(ai.post.x)},${Math.round(ai.post.z)}`, ai.post);
      throttle = 0.6;
    } else throttle = 0;

    // Whoever holds a place does not leave it, however good the chase.
    if (ai.zone && course !== null) {
      const { zone } = ai;
      const out = (x: number, z: number) => x < zone.west || x > zone.east || z < zone.north || z > zone.south;
      if (out(m.x, m.z)) course = path(`p${zone.west},${zone.north}`, { x: (zone.west + zone.east) / 2, z: (zone.north + zone.south) / 2 }) ?? course;
      else if (out(m.x - Math.sin(course) * 14, m.z - Math.cos(course) * 14)) throttle = 0;
    }
    // Fights must not wander off to the edge of the map. A hunter with the enemy near it fights where it is.
    if (throttle > 0 && !(ai.hunt && distance < 150) && !leader && !u.player && !ai.patrol && Math.hypot(m.x, m.z) > arena.edge * 0.72) course = path('middle', { x: 0, z: 0 }) ?? course;

    // Nobody walks into flames: round them if there is a way, else it waits until they have burnt down.
    const { woods } = arena;
    if (woods?.burning.length && course !== null && throttle > 0 && !flies && !current?.maneuver.urgent) {
      const clear = (turn: number) => [8, 16, 24].every((d) => !woods.flames(m.x - Math.sin(course! + turn) * (d + u.chassis.radius), m.z - Math.cos(course! + turn) * (d + u.chassis.radius)));
      const turn = [0, 0.5, -0.5, 1, -1, 1.5, -1.5].map((a) => a * ai.side).find((a) => clear(a) && (a === 0 || arena.walkable(m, course! + a, 22, u.chassis.radius)));
      if (turn === undefined) throttle = 0;
      else course += turn;
    }

    if (course !== null) {
      const off = wrapAngle(course - m.heading);
      controls.turn = axis(-off * 3);
      if (Math.abs(off) > 1.1) throttle *= 0.3;
      else if (Math.abs(off) > 0.5) throttle *= 0.7;
    }
    if ((throttle > 0 || backs) && Math.abs(m.speed) < 0.6 && !m.airborne) ai.stuck += dt;
    else ai.stuck = Math.max(0, ai.stuck - dt);
    // Sliding to and fro in a corner counts as well.
    if (distance2d(m, ai.spot) > 5) {
      ai.spot = { x: m.x, z: m.z };
      ai.trying = 0;
    } else if (Math.abs(throttle) > 0.2 && !m.airborne) ai.trying += dt;
    if (ai.trying > 4) {
      ai.trying = 0;
      ai.stuck = 2;
    }
    if (ai.stuck > 1.4) {
      ai.stuck = 0;
      ai.reverse = 1.5 + random();
      ai.side = -ai.side;
    }
    if (ai.reverse > 0) {
      ai.reverse -= dt;
      throttle = -0.9;
      controls.turn = ai.side;
    }
    controls.throttle = throttle;

    // Jump now and then in a fight, and always when stuck; but not on the way to a hiding place.
    if (u.mobility.jetTime > 0 && !(current && current.maneuver.wait > 0 && ai.reverse <= 0)) {
      if (ai.jump <= 0 && m.fuel > 0.95 && ai.retreat <= 0.01 && ((target && ai.canSee) || ai.reverse > 0)) ai.jump = 9 + random() * 14 + (u.team === 1 ? 14 : 0);
      controls.jets = ai.jump > (u.team === 1 ? 22.4 : 8.4) && m.fuel > 0.25 && (!battle.guarded || target !== null || ai.reverse > 0);
    }
  }

  if (!goalPoint) {
    if (!battle.guarded || u.team === 0 || ai.sight <= 0 || ai.sight >= HUNTER) controls.centerTorso = true;
    else {
      // Look at the suspicious place, or slowly from side to side.
      const sweep = Math.sin(time * 0.45 + u.id * 1.7) * (u.chassis.kind === 'turret' ? 2.4 : Math.abs(m.speed) > 2 ? 0.35 : 1);
      const near = ai.seen !== null && distance2d(m, ai.seen) < 30;
      const wanted = ai.seen && !near ? wrapAngle(bearing(m, ai.seen) - m.heading) : sweep;
      controls.torsoYaw = clamp(-wrapAngle(wanted - m.torsoYaw) * 2, -0.5, 0.5);
      controls.torsoPitch = axis(-m.torsoPitch * 3);
    }
    return { controls, aim: null, fire: [] };
  }

  // Lead moving targets according to the next projectile weapon that will be ready.
  const next = guns.filter((w) => w.spec.speed > 0 && w.spec.shot !== 'guided' && w.cooldown < 0.5)[0];
  const lead = next && target ? distance / next.spec.speed : 0;
  const v = target ? velocity(target) : { x: 0, y: 0, z: 0 };
  const aim: Vec3 = {
    x: goalPoint.x + v.x * lead + ai.error.x, y: goalPoint.y + v.y * lead + ai.error.y, z: goalPoint.z + v.z * lead + ai.error.z,
  };
  const yawError = wrapAngle(bearing(m, aim) - m.heading - m.torsoYaw);
  const wantedPitch = Math.atan2(aim.y - (m.y + u.chassis.hip + 1), distance);
  const pitchError = clamp(wantedPitch, -u.chassis.pitchDown, u.chassis.pitchUp) - m.torsoPitch;
  controls.torsoYaw = axis(-yawError * 6);
  controls.torsoPitch = axis(pitchError * 6);

  const fire: Mount[] = [];
  const aligned = Math.abs(yawError) < 0.09 && Math.abs(pitchError) < 0.14;
  if (ai.canSee && aligned && ai.hold <= 0) {
    let heat = u.heat;
    for (const w of guns) {
      if (w.cooldown > 0 || distance > (w.spec.melee ? w.spec.range + 1.5 : w.spec.range * 0.92) || heat + w.spec.heat * w.barrels.length > u.heatCap * 0.85) continue;
      if (w.spec.shot === 'guided' && (target ? u.lock < 1 : guess !== null)) continue;
      fire.push(w);
      heat += w.spec.heat * w.barrels.length;
      if (fire.length >= style.volley && w.spec.shot !== 'bullet') break;
    }
    if (fire.some((w) => w.spec.shot !== 'bullet' && !w.spec.flow)) ai.hold = (0.5 + (1.6 - ai.skill) * (0.4 + random())) * (ai.pins ? 0.85 : 1);
  }
  return { controls, aim, fire };
}

export function velocity(u: Unit): Vec3 {
  const m = u.mech;
  if (m.airborne) return { x: m.vx, y: m.vy, z: m.vz };
  return { x: -Math.sin(m.heading) * m.speed, y: 0, z: -Math.cos(m.heading) * m.speed };
}
