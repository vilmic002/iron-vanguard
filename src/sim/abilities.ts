import type { ChassisId } from './chassis';

/** What each mech can do besides shooting. It is built in, unlike equipment. */
export interface Special {
  name: string;
  /** For the display */
  short: string;
  text: string;
  /** Seconds it works and seconds it recharges */
  time: number;
  reload: number;
}

export const SPECIALS: Record<ChassisId, Special> = {
  lelek: { name: 'Hologram', short: 'HOLOGRAM', text: 'A picture of the mech walks ahead for 14 s and draws the enemy', time: 14, reload: 30 },
  rys: { name: 'Sprint', short: 'SPRINT', text: 'Runs half as fast again for 6 s', time: 6, reload: 22 },
  sakal: { name: 'Overcharge', short: 'OVERCHARGE', text: 'All weapons reload twice as fast for 7 s', time: 7, reload: 34 },
  kondor: { name: 'Barrage', short: 'BARRAGE', text: 'Artillery hits the selected target, or the place you aim at', time: 5, reload: 45 },
  kolos: { name: 'Bulwark', short: 'BULWARK', text: 'Takes less than half of the damage for 8 s, but walks slowly', time: 8, reload: 36 },
};

export const SPRINT = 1.5;
export const BULWARK = { damage: 0.45, speed: 0.4 } as const;
/** Flares are built in as well; the flare pack adds more. */
export const FLARES = { count: 2, reload: 20, pack: 4, packReload: 11, time: 1.5 } as const;
/** Help from above, aimed in a view from the sky. */
export type SupportId = 'strike' | 'mines' | 'shells';
export const SUPPORT = {
  strike: { name: 'AIR STRIKE', label: 'Air strike', text: 'Eight bombs in a line, at once', delay: 2.4 },
  mines: { name: 'MINEFIELD', label: 'Mines', text: 'Nine mines wait until somebody steps on them', delay: 1 },
  shells: { name: 'BARRAGE', label: 'Barrage', text: 'Nine shells on one place', delay: 0 },
} as const;
export const SUPPORT_CHARGES = { count: 2, reload: 50, range: 520 } as const;
/** Bombs of a strike fall along a line of this length. */
export const BOMBS = { count: 8, spacing: 13, gap: 0.11, damage: 22, blast: 17 } as const;
export const MINES = { count: 9, radius: 17, time: 180, trigger: 5.5, damage: 30, blast: 11 } as const;
export const BARRAGE = { delay: 1.8, shells: 9, gap: 0.3, damage: 9, blast: 15, spread: 15, height: 170, range: 1100 } as const;
export const SMOKE = { radius: 26, time: 13 } as const;
/** A box thrown up to `range` metres that calls guards within `reach` to it, every `gap` seconds. */
export const DECOY = { range: 160, flight: 1.1, gap: 1.4, reach: 230, noise: 0.3 } as const;
export const EMP_RANGE = 95;
export const REPAIR = { perSecond: 5, most: 0.8 } as const;
