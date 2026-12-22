import type { Battle } from './battle';
import { HUNTER } from './stealth';
import { alive, type Unit } from './unit';

/** Targets of the test range stand still until the player calls one to a fight. */
export const awake = (u: Unit): boolean => u.team === 1 && (u.ai?.sight ?? 0) >= HUNTER;

export function rouse(u: Unit, on: boolean): void {
  const ai = u.ai!;
  ai.sight = on ? HUNTER : 0;
  ai.think = 0;
  if (on) return;
  // It forgets the player and walks back to its place.
  u.target = null;
  Object.assign(ai, { alerted: false, notice: 0, seen: null, search: 0, canSee: false, retreat: 0, reverse: 0, contact: 0, plan: null });
}

/** Wake the selected target for a fight, or calm it down. Null when nothing is selected. */
export function challenge(b: Battle): boolean | null {
  const { target } = b.player;
  if (!b.sparring || !target || target.team !== 1 || !target.ai || !alive(target)) return null;
  const on = !awake(target);
  rouse(target, on);
  return on;
}
