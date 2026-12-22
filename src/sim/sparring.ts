import type { Battle } from './battle';
import { HUNTER } from './stealth';
import { alive, type Unit } from './unit';

/** Who attacks on the test range: nobody, the missile carrier once it notices the player, or everybody. Single targets can be woken besides. */
export const SPARRING = ['nobody', 'missile carrier, if it notices you', 'everybody'] as const;
export const CARRIER = 'carrier';

/** Whether this target fights the player of its own accord. */
export const awake = (u: Unit): boolean => u.team === 1 && (u.ai?.sight ?? 0) >= HUNTER;

function rouse(u: Unit, sight: number): void {
  const ai = u.ai!;
  ai.sight = sight;
  ai.think = 0;
  if (sight > 0) return;
  // It forgets the player, also what it was hit by, and walks back to its place.
  u.target = null;
  Object.assign(ai, { alerted: false, notice: 0, seen: null, search: 0, canSee: false, retreat: 0, reverse: 0, contact: 0 });
}

/** Bring one target in line with the choice for the whole range. */
export function settleIn(b: Battle, u: Unit): void {
  rouse(u, b.sparring === 2 ? HUNTER : b.sparring === 1 && u.tag === CARRIER ? 330 : 0);
}

export function setSparring(b: Battle, mode: number): void {
  b.sparring = mode;
  for (const u of b.units) if (u.team === 1 && u.ai && alive(u)) settleIn(b, u);
}

/** Wake the selected target for a fight, or calm it down. Null when nothing is selected. */
export function challenge(b: Battle): boolean | null {
  const { target } = b.player;
  if (b.sparring === null || !target || target.team !== 1 || !target.ai || !alive(target)) return null;
  const on = !awake(target);
  rouse(target, on ? HUNTER : 0);
  return on;
}
