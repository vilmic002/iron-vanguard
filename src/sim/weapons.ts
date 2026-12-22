export type SlotType = 'energy' | 'ballistic' | 'missile';
export type ShotKind = 'laser' | 'pulse' | 'bullet' | 'shell' | 'slug' | 'plasma' | 'rocket' | 'guided' | 'scatter' | 'arc' | 'mortar';

export interface WeaponSpec {
  name: string;
  /** Short name for the HUD. */
  short: string;
  type: SlotType;
  /** Fits hardpoints of this size or larger. */
  size: 1 | 2 | 3;
  tons: number;
  /** Damage of one shot of the salvo. */
  damage: number;
  /** Heat of the whole salvo. */
  heat: number;
  cooldown: number;
  range: number;
  /** Projectile speed in m/s; zero hits instantly. */
  speed: number;
  salvo: number;
  /** Seconds between the shots of a salvo. */
  interval: number;
  spread: number;
  shot: ShotKind;
  /** Heat put into the target by each hit. */
  burn?: number;
  /** Hard to hear from afar. */
  quiet?: boolean;
  /** Radius in which enemies around the hit are damaged too. */
  blast?: number;
}

const define = <T extends Record<string, WeaponSpec>>(t: T) => t;

export const WEAPONS = define({
  laserS: { name: 'Small laser', short: 'LASER S', type: 'energy', size: 1, tons: 1, damage: 4, heat: 2.5, cooldown: 1.6, range: 220, speed: 0, salvo: 1, interval: 0, spread: 0, shot: 'laser' },
  laserM: { name: 'Medium laser', short: 'LASER M', type: 'energy', size: 1, tons: 2, damage: 7.5, heat: 5.5, cooldown: 2.6, range: 380, speed: 0, salvo: 1, interval: 0, spread: 0, shot: 'laser' },
  pulse: { name: 'Pulse laser', short: 'PULSE', type: 'energy', size: 2, tons: 4, damage: 4, heat: 8, cooldown: 2.6, range: 320, speed: 0, salvo: 3, interval: 0.12, spread: 0, shot: 'pulse' },
  laserL: { name: 'Large laser', short: 'LASER L', type: 'energy', size: 2, tons: 5, damage: 14, heat: 11, cooldown: 3.8, range: 650, speed: 0, salvo: 1, interval: 0, spread: 0, shot: 'laser' },
  plasma: { name: 'Particle cannon', short: 'PARTICLE', type: 'energy', size: 3, tons: 7, damage: 22, heat: 16, cooldown: 5, range: 750, speed: 420, salvo: 1, interval: 0, spread: 0, shot: 'plasma' },
  arc: { name: 'Arc projector', short: 'ARC', type: 'energy', size: 2, tons: 4, damage: 5, heat: 6, cooldown: 2.2, range: 170, speed: 0, salvo: 1, interval: 0, spread: 0, shot: 'arc', burn: 13 },
  gun: { name: 'Rotary machine gun', short: 'MACH. GUN', type: 'ballistic', size: 1, tons: 1.5, damage: 0.65, heat: 0.12, cooldown: 0.09, range: 220, speed: 0, salvo: 1, interval: 0, spread: 0.012, shot: 'bullet' },
  gunH: { name: 'Heavy machine gun', short: 'HEAVY MG', type: 'ballistic', size: 2, tons: 3.5, damage: 1.55, heat: 0.3, cooldown: 0.14, range: 330, speed: 0, salvo: 1, interval: 0, spread: 0.008, shot: 'bullet' },
  cannonL: { name: 'Light autocannon', short: 'CANNON L', type: 'ballistic', size: 2, tons: 6, damage: 3.2, heat: 2.4, cooldown: 1.5, range: 700, speed: 520, salvo: 2, interval: 0.12, spread: 0.002, shot: 'shell' },
  cannonH: { name: 'Heavy autocannon', short: 'CANNON H', type: 'ballistic', size: 3, tons: 11, damage: 21, heat: 5, cooldown: 3.6, range: 480, speed: 330, salvo: 1, interval: 0, spread: 0.002, shot: 'shell' },
  scatter: { name: 'Scatter cannon', short: 'SCATTER', type: 'ballistic', size: 2, tons: 5, damage: 2, heat: 3.5, cooldown: 2.4, range: 200, speed: 0, salvo: 9, interval: 0.0001, spread: 0.032, shot: 'scatter' },
  gauss: { name: 'Gauss cannon', short: 'GAUSS', type: 'ballistic', size: 3, tons: 13, damage: 27, heat: 1.5, cooldown: 6, range: 900, speed: 900, salvo: 1, interval: 0, spread: 0, shot: 'slug' },
  rifle: { name: 'Silenced rifle', short: 'SILENCED', type: 'ballistic', size: 2, tons: 5, damage: 17, heat: 4, cooldown: 6, range: 1000, speed: 1200, salvo: 1, interval: 0, spread: 0, shot: 'slug', quiet: true },
  sniper: { name: 'Sniper cannon', short: 'SNIPER', type: 'ballistic', size: 3, tons: 15, damage: 42, heat: 9, cooldown: 9, range: 1400, speed: 1500, salvo: 1, interval: 0, spread: 0, shot: 'slug' },
  rockets6: { name: 'Short-range rockets 6', short: 'ROCKETS 6', type: 'missile', size: 1, tons: 3, damage: 3.2, heat: 5, cooldown: 3.8, range: 330, speed: 235, salvo: 6, interval: 0.05, spread: 0.012, shot: 'rocket' },
  mortar: { name: 'Siege mortar', short: 'MORTAR', type: 'missile', size: 2, tons: 6, damage: 7, heat: 6, cooldown: 6, range: 600, speed: 105, salvo: 3, interval: 0.25, spread: 0.02, shot: 'mortar', blast: 13 },
  guided10: { name: 'Guided missiles 10', short: 'GUIDED 10', type: 'missile', size: 2, tons: 5, damage: 2, heat: 6, cooldown: 5, range: 850, speed: 150, salvo: 10, interval: 0.07, spread: 0.08, shot: 'guided' },
  guided20: { name: 'Guided missiles 20', short: 'GUIDED 20', type: 'missile', size: 3, tons: 10, damage: 2, heat: 11, cooldown: 6.4, range: 850, speed: 150, salvo: 20, interval: 0.05, spread: 0.1, shot: 'guided' },
});
export type WeaponId = keyof typeof WEAPONS;
export const WEAPON_IDS = Object.keys(WEAPONS) as WeaponId[];
export const weapon = (id: WeaponId): WeaponSpec => WEAPONS[id];
