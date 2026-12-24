export type SlotType = 'energy' | 'ballistic' | 'missile';
export type ShotKind = 'laser' | 'pulse' | 'bullet' | 'shell' | 'slug' | 'plasma' | 'rocket' | 'guided' | 'scatter' | 'arc' | 'mortar'
  | 'beam' | 'prism' | 'flame' | 'swarm' | 'lance' | 'blade' | 'saw' | 'hammer' | 'buster' | 'torpedo' | 'cryo' | 'vortex' | 'disc' | 'thermite' | 'pulsar' | 'rotary';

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
  /** Length of the barrel compared with others of its size */
  barrel?: number;
  shot: ShotKind;
  /** Heat put into the target by each hit. */
  burn?: number;
  /** Hard to hear from afar. */
  quiet?: boolean;
  /** Radius in which enemies around the hit are damaged too. */
  blast?: number;
  /** Swung by an arm at whoever stands in front; `range` is measured from the surface of the target. */
  melee?: boolean;
  /** Works as long as the trigger is held, the stronger the deeper it is pulled. */
  flow?: boolean;
  /** Has to run up: it starts at less than half of its rate and gets faster as long as it fires. */
  spin?: boolean;
  /** How deep the trigger is pulled when it fires decides how strong the shot or the blow is. */
  variable?: boolean;
  /** Goes through its target and hits whoever stands behind it. */
  pierce?: boolean;
  /** Damage to bunkers and buildings is this many times higher. */
  siege?: number;
  /** Share of the damage that goes past the armor */
  keen?: number;
  /** Works under water as well as others do above it, and poorly on land. */
  wet?: boolean;
  /** Times that it flies back from walls */
  bounce?: number;
  /** What it was loaded with, for the picture */
  ammo?: string;
  /** Set on a single shot: its strength, 0..1, and which ray of a fan it is. */
  level?: number;
  ray?: number;
  /** Help from above that dropped it, which the report counts by itself */
  source?: 'strike' | 'mines' | 'shells';
}

/** Strength of a shot or a blow for the depth of the trigger, 0..1. Buttons that are not analogue give full strength. */
export const strength = (depth: number) => (depth >= 0.85 ? 1 : 0.4 + 0.6 * (depth / 0.85));

const define = <T extends Record<string, WeaponSpec>>(t: T) => t;

export const WEAPONS = define({
  laserS: { name: 'Small laser', short: 'LASER S', type: 'energy', size: 1, tons: 1, damage: 4, heat: 2.5, cooldown: 1.6, range: 220, speed: 0, salvo: 1, interval: 0, spread: 0, barrel: 0.75, shot: 'laser' },
  laserM: { name: 'Medium laser', short: 'LASER M', type: 'energy', size: 1, tons: 2, damage: 7.5, heat: 5.5, cooldown: 2.6, range: 380, speed: 0, salvo: 1, interval: 0, spread: 0, shot: 'laser' },
  pulse: { name: 'Pulse laser', short: 'PULSE', type: 'energy', size: 2, tons: 4, damage: 4, heat: 8, cooldown: 2.6, range: 320, speed: 0, salvo: 3, interval: 0.12, spread: 0, shot: 'pulse' },
  laserL: { name: 'Large laser', short: 'LASER L', type: 'energy', size: 2, tons: 5, damage: 14, heat: 11, cooldown: 3.8, range: 650, speed: 0, salvo: 1, interval: 0, spread: 0, barrel: 1.15, shot: 'laser' },
  flame: { name: 'Flamethrower', short: 'FLAME', type: 'energy', size: 1, tons: 1.5, damage: 0.75, heat: 0.75, cooldown: 0.1, range: 75, speed: 0, salvo: 1, interval: 0, spread: 0.07, shot: 'flame', burn: 1.6, flow: true },
  beam: { name: 'Cutting beam', short: 'CUTTER', type: 'energy', size: 2, tons: 5, damage: 0.85, heat: 0.95, cooldown: 0.1, range: 420, speed: 0, salvo: 1, interval: 0, spread: 0, shot: 'beam', flow: true },
  prism: { name: 'Prism laser', short: 'PRISM', type: 'energy', size: 3, tons: 6, damage: 4.2, heat: 13, cooldown: 3.6, range: 340, speed: 0, salvo: 7, interval: 0.0001, spread: 0, shot: 'prism' },
  laserR: { name: 'Rotary laser', short: 'ROTARY', type: 'energy', size: 3, tons: 7, damage: 1.8, heat: 1.5, cooldown: 0.08, range: 360, speed: 700, salvo: 1, interval: 0, spread: 0.004, barrel: 1.1, shot: 'rotary', spin: true },
  saber: { name: 'Energy blade', short: 'BLADE', type: 'energy', size: 2, tons: 3, damage: 24, heat: 5, cooldown: 2.1, range: 12, speed: 0, salvo: 1, interval: 0, spread: 0, shot: 'blade', melee: true, variable: true, quiet: true },
  plasma: { name: 'Particle cannon', short: 'PARTICLE', type: 'energy', size: 3, tons: 7, damage: 22, heat: 16, cooldown: 5, range: 750, speed: 420, salvo: 1, interval: 0, spread: 0, shot: 'plasma', variable: true },
  arc: { name: 'Arc projector', short: 'ARC', type: 'energy', size: 2, tons: 4, damage: 5, heat: 6, cooldown: 2.2, range: 170, speed: 0, salvo: 1, interval: 0, spread: 0, shot: 'arc', burn: 13 },
  gun: { name: 'Rotary machine gun', short: 'MACH. GUN', type: 'ballistic', size: 1, tons: 1.5, damage: 0.65, heat: 0.12, cooldown: 0.09, range: 220, speed: 0, salvo: 1, interval: 0, spread: 0.012, shot: 'bullet' },
  gunH: { name: 'Heavy machine gun', short: 'HEAVY MG', type: 'ballistic', size: 2, tons: 3.5, damage: 1.55, heat: 0.3, cooldown: 0.14, range: 330, speed: 0, salvo: 1, interval: 0, spread: 0.008, shot: 'bullet' },
  cannonL: { name: 'Light autocannon', short: 'CANNON L', type: 'ballistic', size: 2, tons: 6, damage: 3.2, heat: 2.4, cooldown: 1.5, range: 700, speed: 520, salvo: 2, interval: 0.12, spread: 0.002, shot: 'shell' },
  cannonH: { name: 'Heavy autocannon', short: 'CANNON H', type: 'ballistic', size: 3, tons: 11, damage: 21, heat: 5, cooldown: 3.6, range: 480, speed: 330, salvo: 1, interval: 0, spread: 0.002, shot: 'shell' },
  scatter: { name: 'Scatter cannon', short: 'SCATTER', type: 'ballistic', size: 2, tons: 5, damage: 2, heat: 3.5, cooldown: 2.4, range: 200, speed: 0, salvo: 9, interval: 0.0001, spread: 0.032, shot: 'scatter' },
  gauss: { name: 'Gauss cannon', short: 'GAUSS', type: 'ballistic', size: 3, tons: 13, damage: 27, heat: 1.5, cooldown: 6, range: 900, speed: 900, salvo: 1, interval: 0, spread: 0, shot: 'slug' },
  rifle: { name: 'Silenced rifle', short: 'SILENCED', type: 'ballistic', size: 2, tons: 5, damage: 17, heat: 4, cooldown: 6, range: 1000, speed: 1200, salvo: 1, interval: 0, spread: 0, shot: 'slug', quiet: true },
  sniper: { name: 'Sniper cannon', short: 'SNIPER', type: 'ballistic', size: 3, tons: 15, damage: 42, heat: 9, cooldown: 9, range: 1400, speed: 1500, salvo: 1, interval: 0, spread: 0, shot: 'slug' },
  lance: { name: 'Rail lance', short: 'LANCE', type: 'ballistic', size: 3, tons: 12, damage: 25, heat: 7, cooldown: 5, range: 1000, speed: 0, salvo: 1, interval: 0, spread: 0, shot: 'lance', pierce: true, variable: true },
  saw: { name: 'Chainsaw', short: 'CHAINSAW', type: 'ballistic', size: 2, tons: 4, damage: 2.1, heat: 0.35, cooldown: 0.1, range: 10, speed: 0, salvo: 1, interval: 0, spread: 0, shot: 'saw', melee: true, flow: true },
  hammer: { name: 'Power hammer', short: 'HAMMER', type: 'ballistic', size: 3, tons: 7, damage: 38, heat: 4, cooldown: 3.6, range: 11, speed: 0, salvo: 1, interval: 0, spread: 0, shot: 'hammer', melee: true, variable: true },
  rockets6: { name: 'Short-range rockets 6', short: 'ROCKETS 6', type: 'missile', size: 1, tons: 3, damage: 3.2, heat: 5, cooldown: 3.8, range: 330, speed: 235, salvo: 6, interval: 0.05, spread: 0.012, shot: 'rocket' },
  mortar: { name: 'Siege mortar', short: 'MORTAR', type: 'missile', size: 2, tons: 6, damage: 7, heat: 6, cooldown: 6, range: 600, speed: 105, salvo: 3, interval: 0.25, spread: 0.02, shot: 'mortar', blast: 13 },
  swarm: { name: 'Swarm missiles', short: 'SWARM', type: 'missile', size: 2, tons: 5, damage: 2.3, heat: 7, cooldown: 5.5, range: 620, speed: 120, salvo: 12, interval: 0.06, spread: 0.3, shot: 'swarm' },
  guided10: { name: 'Guided missiles 10', short: 'GUIDED 10', type: 'missile', size: 2, tons: 5, damage: 2, heat: 6, cooldown: 5, range: 850, speed: 150, salvo: 10, interval: 0.07, spread: 0.08, shot: 'guided' },
  buster: { name: 'Bunker buster', short: 'BUSTER', type: 'missile', size: 3, tons: 8, damage: 20, heat: 8, cooldown: 7, range: 620, speed: 160, salvo: 1, interval: 0, spread: 0.002, shot: 'buster', siege: 9, blast: 9 },
  torpedo: { name: 'Torpedo tube', short: 'TORPEDO', type: 'missile', size: 2, tons: 5, damage: 11, heat: 4, cooldown: 4.5, range: 520, speed: 62, salvo: 2, interval: 0.35, spread: 0.02, shot: 'torpedo', wet: true, blast: 8 },
  cryo: { name: 'Cryo projector', short: 'CRYO', type: 'energy', size: 2, tons: 4, damage: 0.3, heat: 0.2, cooldown: 0.1, range: 90, speed: 0, salvo: 1, interval: 0, spread: 0.03, shot: 'cryo', flow: true, wet: true },
  vortex: { name: 'Vortex launcher', short: 'VORTEX', type: 'energy', size: 3, tons: 8, damage: 6, heat: 13, cooldown: 11, range: 420, speed: 115, salvo: 1, interval: 0, spread: 0, shot: 'vortex' },
  pulsar: { name: 'Resonance cannon', short: 'RESONANCE', type: 'energy', size: 2, tons: 5, damage: 9, heat: 8, cooldown: 3.6, range: 260, speed: 0, salvo: 1, interval: 0, spread: 0, shot: 'pulsar', wet: true },
  disc: { name: 'Disc launcher', short: 'DISCS', type: 'ballistic', size: 2, tons: 5, damage: 7, heat: 3, cooldown: 2.2, range: 480, speed: 150, salvo: 2, interval: 0.18, spread: 0.01, shot: 'disc', bounce: 4 },
  thermite: { name: 'Thermite launcher', short: 'THERMITE', type: 'ballistic', size: 2, tons: 5, damage: 3, heat: 4, cooldown: 4.5, range: 340, speed: 170, salvo: 3, interval: 0.2, spread: 0.02, shot: 'thermite', burn: 2 },
  guided20: { name: 'Guided missiles 20', short: 'GUIDED 20', type: 'missile', size: 3, tons: 10, damage: 2, heat: 11, cooldown: 6.4, range: 850, speed: 150, salvo: 20, interval: 0.05, spread: 0.1, shot: 'guided' },
});
export type WeaponId = keyof typeof WEAPONS;
export const WEAPON_IDS = Object.keys(WEAPONS) as WeaponId[];
export const weapon = (id: WeaponId): WeaponSpec => WEAPONS[id];
