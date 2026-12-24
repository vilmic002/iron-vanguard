import type { AiState } from './ai';
import type { Arena, Building } from './arena';
import { cloakReach, centre, cloaked, type Unit } from './unit';
import { bearing, clamp, distance2d, wrapAngle, type Vec2, type Vec3 } from './vec';
import { CLIMB } from './climb';
import type { WeaponSpec } from './weapons';

/** Whoever has a longer sight than this was sent after the player and always knows where to go. */
export const HUNTER = 1500;
/** Suspicion from which a guard goes and looks. */
export const CURIOUS = 0.35;
/** Half of the angle in which a guard sees well. */
const FIELD = 1.15;
const BEHIND = 0.4;
/** How much farther a mech with its headlight on is seen */
const LAMP = 1.6;

/** How far others see a unit, as a share of their sight. Small, slow, cool and quiet is hard to see. */
export function signature(u: Unit): number {
  const pace = Math.min(1, Math.abs(u.mech.speed) / 20);
  return u.chassis.signature * (0.45 + 0.55 * pace) * (0.85 + 0.4 * (u.heat / u.heatCap)) * (u.silent ? 0.6 : 1) * (u.lamp ? LAMP : 1) * (u.mech.thrusting ? 1.5 : 1) * (1 + u.flare * 0.8) * (u.mech.cling || u.mech.claws ? CLIMB.quiet : 1);
}

/** How far the steps can be heard, in metres. It is the speed that counts: whoever walks slowly is as quiet as one who sneaks. */
export const footfall = (u: Unit) => u.chassis.tons * 1.25 * Math.min(1, Math.abs(u.mech.speed) / 16) ** 1.6 * (u.silent ? 0.6 : 1);

/** How far a shot can be heard, in metres. */
export const loudness = (w: WeaponSpec) => (w.quiet ? 70 : w.type === 'energy' ? 170 : w.shot === 'bullet' ? 260 : 380);

/**
 * Whoever has watched somebody put on a cloak does not forget him at once. He knows about where the other one stands until
 * something comes between them, until the other one has got so many metres away, or until so many seconds have passed.
 */
export const TRACE = { far: 35, time: 14 } as const;
export const traced = (eye: Vec3, other: Unit, arena: Arena): boolean =>
  other.vanished !== null && other.vanished.age < TRACE.time && distance2d(other.vanished, other.mech) < TRACE.far && arena.clear(eye, centre(other));

/** How well a guard sees somebody: 0 not at all, 1 right in front of it. */
export function visibility(u: Unit, other: Unit, sight: number, arena: Arena): number {
  const d = distance2d(u.mech, other.mech);
  if (cloaked(other) && d > cloakReach(other)) return 0;
  const off = Math.abs(wrapAngle(bearing(u.mech, other.mech) - u.mech.heading - u.mech.torsoYaw));
  const range = sight * signature(other) * (off < FIELD ? 1 : BEHIND);
  // Hardly anybody looks up.
  if (d > range * (other.player && !other.mech.airborne && other.mech.y - u.mech.y > 14 && !u.target ? 0.65 : 1)) return 0;
  const eye = { x: u.mech.x, y: u.mech.y + u.chassis.height * 0.9, z: u.mech.z };
  return arena.clear(eye, centre(other)) ? 1 - 0.75 * (d / range) : 0;
}

/** Make a guard suspicious of a place. */
export function suspect(ai: AiState, at: Vec2, amount: number, most: number): void {
  if (ai.sight <= 0 || ai.sight >= HUNTER) return;
  ai.notice = Math.max(ai.notice, Math.min(most, ai.notice + amount));
  if (ai.notice < CURIOUS) return;
  ai.seen = { x: at.x, z: at.z };
  ai.search = Math.max(ai.search, 16);
}

/** A tower that sees much farther than a guard, but not through hills. */
export interface Radar {
  building: Building;
  range: number;
  /** How certain it is of its contact, 0..1. */
  notice: number;
}

export function radarContact(r: Radar, u: Unit, arena: Arena): boolean {
  const { building: b } = r;
  if (b.dead || cloaked(u)) return false;
  const reach = r.range * Math.min(1, signature(u) * 1.25) * (u.modules.includes('jammer') ? 0.5 : 1);
  if (distance2d(b, u.mech) > reach) return false;
  // From above the roof, so that the tower does not hide its own view.
  return arena.clear({ x: b.x, y: b.y + b.h + 2, z: b.z }, centre(u));
}

export type WatchState = 'hidden' | 'noticed' | 'searching' | 'spotted' | 'alarm';
export const stateOf = (notice: number, target: boolean, search: number): WatchState =>
  target ? 'spotted' : notice >= CURIOUS || search > 0 ? 'searching' : notice > 0.05 ? 'noticed' : 'hidden';
export const share = (v: number) => clamp(v, 0, 1);
