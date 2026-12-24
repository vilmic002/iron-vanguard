import type { AiState } from './ai';
import type { Battle } from './battle';
import { HUNTER, suspect } from './stealth';
import { alive, centre, cloakReach, cloaked, mountAlive, type Unit } from './unit';
import { bearing, distance2d, wrapAngle, type Vec2 } from './vec';
import type { WeaponSpec } from './weapons';

/**
 * What guards make of explosions, hits and wrecks. Nothing here is the full alarm: that needs somebody who really sees the player for a while.
 * Distances in metres, times in seconds. `word` is how long a witness takes to warn the others by radio. Whoever snipes has to reload in that time:
 * the silenced rifle needs six seconds, the long one nine, and both need a moment to aim.
 */
export const ALERT = {
  /** This near nobody misses an explosion; farther away one has to look that way */
  witness: 60, view: 320, wreck: 45,
  shock: 45, gaze: 1.3, word: 13, help: 6, reach: 200, warned: 30,
  /** Seconds of firing at a place where nobody can be seen, and by how much of the distance those shots miss */
  blind: 5, miss: 0.07,
  /** Shots from within so many metres and seconds count as coming from the same place */
  place: 25, memory: 25,
  /** How much farther an alarmed guard sees */
  sharp: 1.35,
  /** Seconds in one place before it looks somewhere else */
  linger: 2.6,
} as const;

/** What a guard remembers of the shots that hit it */
export interface Sting extends Vec2 {
  at: number;
  /** Shots from there */
  count: number;
}

const watches = (u: Unit): u is Unit & { ai: AiState } => u.team === 1 && alive(u) && u.ai !== null && u.ai.sight > 0 && u.ai.sight < HUNTER && !u.shutdown;
const blurred = (b: Battle, p: Vec2, by: number): Vec2 => ({ x: p.x + (b.random() * 2 - 1) * by, z: p.z + (b.random() * 2 - 1) * by });
const range = (u: Unit) => Math.max(0, ...u.mounts.filter((m) => mountAlive(u, m)).map((m) => m.spec.range));

/** A guard is startled: it looks at a place first, then to where the shot came from, as far as it can tell, and searches there. */
export function startle(u: Unit, at: Vec2, from: Vec2 | null, word: number = ALERT.word): void {
  if (!watches(u) || u.target) return;
  const { ai } = u;
  // Whoever is looking for somebody already does not turn back to every new noise.
  if (ai.shock <= 0 || from) {
    ai.gaze = ALERT.gaze;
    ai.seen = { x: at.x, z: at.z };
    ai.from = from;
  }
  if (ai.shock <= 0) ai.told = false;
  if (!ai.told) ai.word = ai.word > 0 ? Math.min(ai.word, word) : word;
  ai.shock = ALERT.shock;
  ai.search = Math.max(ai.search, ALERT.shock);
  ai.notice = Math.max(ai.notice, 0.6);
}

/** Something blew up. Everybody near is startled, and so is whoever looks that way. `by` is the one who fired, or null when nobody can tell. */
export function witness(b: Battle, at: Vec2 & { y: number }, by: Unit | null, victim: Unit | null = null): void {
  if (!b.guarded) return;
  for (const u of b.units) {
    if (u === victim || !watches(u) || u.target) continue;
    const d = distance2d(u.mech, at);
    if (d > ALERT.view) continue;
    if (d > ALERT.witness) {
      if (Math.abs(wrapAngle(bearing(u.mech, at) - u.mech.heading - u.mech.torsoYaw)) > 1.15) continue;
      if (!b.arena.clear({ x: u.mech.x, y: u.mech.y + u.chassis.height * 0.9, z: u.mech.z }, { ...at, y: at.y + 4 })) continue;
    }
    // It saw the shot arrive, not the one who fired.
    startle(u, at, by && by.team !== u.team ? blurred(b, by.mech, distance2d(at, by.mech) * 0.25) : null);
    if (victim) victim.noted = true;
  }
}

/** A guard has been hit and survived. A loud shot tells where it came from, a second one from the same place gives the player away. */
export function sting(b: Battle, u: Unit, owner: Unit, spec: WeaponSpec): void {
  if (!watches(u) || u.target) return;
  const { ai } = u;
  const old = ai.sting;
  const same = old && b.time - old.at < ALERT.memory && distance2d(old, owner.mech) < ALERT.place;
  // All the shots of one burst are one hit.
  const count = !same ? 1 : b.time - old.at > 0.8 ? old.count + 1 : old.count;
  ai.sting = { x: same ? old.x : owner.mech.x, z: same ? old.z : owner.mech.z, at: same && count === old.count ? old.at : b.time, count };
  const d = distance2d(u.mech, owner.mech);
  const reach = d < range(u) * 0.92;
  const from = blurred(b, owner.mech, d * (spec.quiet ? (count > 1 ? 0.12 : 0.3) : 0.05));
  startle(u, from, from, reach ? ALERT.word : ALERT.help);
  ai.notice = Math.max(ai.notice, 0.9);
  ai.outranged = !reach;
  if (!spec.quiet || count > 1) ai.blind = ALERT.blind;
  if (count < (spec.quiet ? 3 : 2) || !reach || (cloaked(owner) && d > cloakReach(owner))) return;
  if (!b.arena.clear({ x: u.mech.x, y: u.mech.y + u.chassis.height * 0.9, z: u.mech.z }, centre(owner))) return;
  Object.assign(ai, { notice: 1, lost: 0, contact: 0, blind: 0 });
  u.target = owner;
}

/** Whoever is near enough hears by radio of a suspicious place. It is not the alarm: they only go and look. */
export function radio(b: Battle, from: Vec2, place: Vec2, by: Unit): void {
  let heard = 0;
  for (const o of b.units) {
    if (o === by || !watches(o) || o.target || distance2d(o.mech, from) > b.wordReach) continue;
    heard++;
    const guess = blurred(b, place, 18);
    if (o.ai.shock > 0) continue;
    suspect(o.ai, guess, 0.6, 0.7);
    Object.assign(o.ai, { shock: ALERT.warned, search: Math.max(o.ai.search, ALERT.warned), from: guess, seen: guess, told: true, word: 0 });
  }
  if (heard) b.report({ type: 'warned', unit: by });
}

/** Whether a machine is as near to a place as it can get. Some places are on a slope or a roof, where the way ends below them. */
export function reached(b: Battle, u: Unit, key: string, to: Vec2, near: number): boolean {
  const d = distance2d(u.mech, to);
  return d < near || (u.chassis.kind !== 'air' && d < 60 && (b.arena.pathLength(key, u.mech, to, b.time) ?? Infinity) < b.arena.nav * 1.5);
}

/** One step of a guard without a target. */
export function stepAlert(b: Battle, u: Unit, dt: number): void {
  if (!watches(u)) return;
  const { ai } = u;
  ai.blind = Math.max(0, ai.blind - dt);
  if (ai.shock <= 0) return;
  ai.shock = Math.max(0, ai.shock - dt);
  if (ai.shock === 0) ai.from = null;
  if (ai.word > 0 && (ai.word -= dt) <= 0) {
    ai.word = 0;
    ai.told = true;
    const place = ai.from ?? ai.seen ?? u.mech;
    radio(b, u.mech, place, u);
  }
  if (u.target) return;
  if (ai.gaze > 0) {
    ai.gaze -= dt;
    if (ai.gaze <= 0 && ai.from) ai.seen = { ...ai.from };
    return;
  }
  // It does not stand and wait, it looks round the place.
  if (!ai.seen || u.mobility.maxSpeed <= 0 || !reached(b, u, `s${u.id}`, ai.seen, 24)) return;
  ai.linger += dt;
  if (ai.linger < ALERT.linger) return;
  ai.linger = 0;
  const main = ai.from && distance2d(u.mech, ai.from) > 24 ? bearing(u.mech, ai.from) : b.random() * 6.28;
  for (let i = 0; i < 6; i++) {
    const a = main + (b.random() * 2 - 1) * (0.5 + i * 0.5);
    const far = 35 + b.random() * 40;
    if (b.arena.walkable(u.mech, a, far, u.chassis.radius)) {
      ai.seen = { x: u.mech.x - Math.sin(a) * far, z: u.mech.z - Math.cos(a) * far };
      return;
    }
  }
}

/** A guard comes across the wreck of a friend. */
export function findWreck(b: Battle, u: Unit): void {
  if (!watches(u) || u.target) return;
  for (const o of b.units) {
    if (o.team !== u.team || o.deadFor === null || o.noted || o.hologram !== null || o.chassis.id === 'drone' || distance2d(o.mech, u.mech) > ALERT.wreck) continue;
    if (!b.arena.clear({ x: u.mech.x, y: u.mech.y + u.chassis.height * 0.9, z: u.mech.z }, { x: o.mech.x, y: o.mech.y + 3, z: o.mech.z })) continue;
    o.noted = true;
    startle(u, o.mech, null);
    return;
  }
}
