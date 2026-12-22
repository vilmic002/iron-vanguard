import type { Vec3 } from './geometry';

export const WEAPON_IDS = ['laser', 'cannon', 'missiles'] as const;
export type WeaponId = (typeof WEAPON_IDS)[number];

export interface WeaponSpec {
  damage: number;
  heat: number;
  cooldown: number;
  /** Projectile speed in m/s; zero hits instantly. */
  speed: number;
  range: number;
  /** Projectiles per shot. */
  salvo: number;
  /** Largest random deviation in radians. */
  spread: number;
  /** Position in torso space. */
  muzzle: Vec3;
}

export const WEAPONS: Record<WeaponId, WeaponSpec> = {
  laser: {
    damage: 10, heat: 18, cooldown: 1.6, speed: 0, range: 320, salvo: 1, spread: 0,
    muzzle: { x: 2.35, y: 1.2, z: -3.5 },
  },
  cannon: {
    damage: 22, heat: 8, cooldown: 2.8, speed: 150, range: 420, salvo: 1, spread: 0.002,
    muzzle: { x: -2.35, y: 1.2, z: -3.9 },
  },
  missiles: {
    damage: 4.5, heat: 16, cooldown: 5, speed: 95, range: 260, salvo: 8, spread: 0.02,
    muzzle: { x: -1.6, y: 3.6, z: -0.8 },
  },
};

export const HEAT = {
  max: 100,
  cooling: 9,
  /** A shut down reactor cools faster and restarts below this level. */
  shutdownCooling: 14,
  restart: 40,
} as const;
