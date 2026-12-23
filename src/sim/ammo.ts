import type { WeaponSpec } from './weapons';

export type AmmoId = 'standard' | 'piercing' | 'incendiary' | 'cluster' | 'breaching';
export const AMMO_IDS: readonly AmmoId[] = ['standard', 'piercing', 'incendiary', 'cluster', 'breaching'];

interface Ammo { name: string; text: string; damage: number; keen?: number; burn?: number; blast?: number; siege?: number }
/** What cannons, rockets and mortars can be loaded with */
export const AMMO: Record<AmmoId, Ammo> = {
  standard: { name: 'STANDARD', text: 'Full damage', damage: 1 },
  piercing: { name: 'PIERCING', text: 'A third of the damage goes through armor, all of it through shields', damage: 0.85, keen: 0.35 },
  incendiary: { name: 'INCENDIARY', text: 'Heats up whoever is hit', damage: 0.75, burn: 0.55 },
  cluster: { name: 'CLUSTER', text: 'Hits everybody nearby, good against drones and soldiers', damage: 0.6, blast: 12 },
  breaching: { name: 'BREACHING', text: 'Breaks bunkers and buildings', damage: 0.6, siege: 6 },
};

const LOADS: ReadonlySet<WeaponSpec['shot']> = new Set(['shell', 'rocket', 'mortar', 'scatter']);
/** Whether a weapon takes different ammunition */
export const loads = (w: WeaponSpec) => LOADS.has(w.shot);

export function loaded(w: WeaponSpec, id: AmmoId): WeaponSpec {
  const a = AMMO[id];
  if (id === 'standard' || !loads(w)) return w;
  return {
    ...w, damage: w.damage * a.damage, ammo: id, ...(a.keen && { keen: a.keen }), ...(a.burn && { burn: (w.burn ?? 0) + w.damage * a.burn }),
    ...(a.blast && { blast: Math.max(w.blast ?? 0, a.blast) }), ...(a.siege && { siege: a.siege * (w.siege ?? 1) }),
  };
}
