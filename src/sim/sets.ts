import { WEAPONS, type WeaponId, type WeaponSpec } from './weapons';

/** Buttons that fire: 1 right trigger, 2 left trigger, 3 left bumper, 4 B. */
export type Group = 1 | 2 | 3 | 4;
export const GROUPS: readonly Group[] = [1, 2, 3, 4];
/** One weapon on each button, named by its place in the mech */
export type WeaponSet = Record<Group, string | null>;
/** The player switches between two sets in battle. A weapon may be in both. */
export type Sets = [near: WeaponSet, far: WeaponSet];
export const SET_NAMES = ['CLOSE', 'LONG RANGE'] as const;

type Weapons = Record<string, WeaponId | null>;

/** A hardpoint holds as many weapons as fit into its cells. Their places are `ra1`, `ra1.2` and `ra1.3`, filled from the first. */
export const placesOf = (slot: string): string[] => [slot, `${slot}.2`, `${slot}.3`];
export const slotOf = (place: string): string => place.split('.')[0]!;
/** Weapons in a hardpoint */
export const inside = (weapons: Weapons, slot: string): WeaponId[] => placesOf(slot).flatMap((p) => weapons[p] ?? []);
/** Weapons of the same kind in one hardpoint fire together. The first of them stands for all of them on the buttons. */
export const lead = (weapons: Weapons, place: string): string => (weapons[place] ? placesOf(slotOf(place)).find((p) => weapons[p] === weapons[place])! : place);
export const together = (weapons: Weapons, place: string): number => inside(weapons, slotOf(place)).filter((id) => id === weapons[place]).length;
/** Places of all weapons that need a button */
const leads = (weapons: Weapons): string[] => Object.keys(weapons).filter((p) => weapons[p] && lead(weapons, p) === p);

/** From here on a weapon belongs to the set for long range. */
const FAR = 450;
/** Below this it is also good up close. */
const NEAR = 500;
const spec = (id: WeaponId): WeaponSpec => WEAPONS[id];
const homing = (id: WeaponId) => spec(id).shot === 'guided' || spec(id).shot === 'swarm';
const punch = (id: WeaponId) => spec(id).damage * spec(id).salvo;
const steady = (id: WeaponId) => !!(spec(id).variable || spec(id).flow || spec(id).spin || spec(id).melee || spec(id).shot === 'bullet');
const empty = (): WeaponSet => ({ 1: null, 2: null, 3: null, 4: null });

export const buttonOf = (set: WeaponSet, slot: string): Group | null => GROUPS.find((g) => set[g] === slot) ?? null;
/** Weapons that no button fires in either set */
export const unused = (sets: Sets, weapons: Weapons): string[] =>
  leads(weapons).filter((slot) => !sets.some((s) => buttonOf(s, slot)));

/** Put a weapon on a button. What was there goes to the button that the weapon leaves, if it had one. */
export function assign(set: WeaponSet, slot: string, to: Group): void {
  const from = buttonOf(set, slot);
  if (from === to) return;
  if (from) set[from] = set[to];
  set[to] = slot;
}

/** Give a weapon that has no button yet a free one. Without any it stays unused until the player finds it a place. */
export function place(sets: Sets, slot: string, id: WeaponId): void {
  if (homing(id) && sets.every((s) => !s[4])) {
    for (const s of sets) s[4] = slot;
    return;
  }
  for (const s of spec(id).range >= FAR ? [sets[1], sets[0]] : sets) {
    // B is kept for guided missiles as long as another button is free.
    const free = GROUPS.find((g) => !s[g]);
    if (!free) continue;
    s[free] = slot;
    return;
  }
}

/** Weapons left out of a set, or put into it twice, do not stay in it. */
export function tidy(sets: Sets, weapons: Weapons): void {
  for (const s of sets) {
    const seen = new Set<string>();
    for (const g of GROUPS) {
      const slot = s[g] && lead(weapons, s[g]);
      if (!slot || !weapons[slot] || seen.has(slot)) s[g] = null;
      else {
        s[g] = slot;
        seen.add(slot);
      }
    }
  }
}

/** The gun with the longest reach on RT and guided missiles on B in both sets; the rest by distance. */
export function defaultSets(weapons: Weapons): Sets {
  const sets: Sets = [empty(), empty()];
  const all = leads(weapons).map((p): [string, WeaponId] => [p, weapons[p]!]);
  const [first, ...spare] = all.filter(([, id]) => homing(id));
  if (first) sets[0][4] = sets[1][4] = first[0];
  const guns = all.filter(([, id]) => !homing(id)).sort(([, a], [, b]) => spec(b).range - spec(a).range || punch(b) - punch(a));
  const fill = (set: WeaponSet, list: [string, WeaponId][]) => list.slice(0, first ? 3 : 4).forEach(([slot], i) => (set[(i + 1) as Group] = slot));

  const far = guns.filter(([, id], i) => i < 2 || spec(id).range >= FAR);
  fill(sets[1], far);
  // Up close: what does not reach far, first whatever fires as long as the trigger is held.
  const [lead, ...others] = guns;
  const near = others.sort(([, a], [, b]) => Number(spec(a).range >= NEAR) - Number(spec(b).range >= NEAR) || Number(steady(b)) - Number(steady(a)) || punch(b) - punch(a));
  if (lead) fill(sets[0], [lead, ...near.filter(([, id], i) => i < 2 || spec(id).range < NEAR)]);
  for (const [slot, id] of [...guns, ...spare]) if (!sets.some((s) => buttonOf(s, slot))) place(sets, slot, id);
  return sets;
}
