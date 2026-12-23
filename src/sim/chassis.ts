import type { Vec3 } from './vec';
import type { SlotType } from './weapons';

export const SECTIONS = ['head', 'ct', 'lt', 'rt', 'la', 'ra', 'll', 'rl'] as const;
export type SectionId = (typeof SECTIONS)[number];
export const SECTION_NAMES: Record<SectionId, string> = {
  head: 'Cockpit', ct: 'Centre torso', lt: 'Left torso', rt: 'Right torso',
  la: 'Left arm', ra: 'Right arm', ll: 'Left leg', rl: 'Right leg',
};

export interface Hardpoint {
  id: string;
  section: SectionId;
  type: SlotType;
  size: 1 | 2 | 3;
  /** Where the weapon is attached, in torso space: origin at the hips, -Z forward, +X right. */
  at: Vec3;
}

export type ChassisId = 'lelek' | 'rys' | 'sakal' | 'kondor' | 'kolos';
export type VehicleId = 'tank' | 'truck' | 'scout' | 'turret' | 'flak' | 'heli' | 'apc' | 'drone' | 'sub' | 'warden' | 'mender' | 'pillbox';

export interface Chassis {
  id: ChassisId | VehicleId;
  name: string;
  role: string;
  /** `tank` stands for everything on tracks or wheels, `turret` for everything fixed, `air` for everything that flies. */
  kind: 'mech' | 'tank' | 'turret' | 'air';
  tons: number;
  price: number;
  /** Knees bend backwards on `reverse` legs. */
  legs: 'human' | 'reverse';
  hip: number;
  eye: { y: number; z: number };
  radius: number;
  /** Height that an aircraft keeps over the ground */
  cruise?: number;
  height: number;
  /** Distance covered by two steps. */
  stride: number;
  /** m/s with the standard engine. */
  speed: number;
  /** Seconds from standstill to full speed. */
  spoolUp: number;
  /** rad/s */
  turnRate: number;
  torsoRate: number;
  yawLimit: number;
  pitchUp: number;
  pitchDown: number;
  /** How easily others see it; 1 is an ordinary medium mech. */
  signature: number;
  maxArmor: number;
  maxJets: number;
  moduleSlots: number;
  /** Tools besides sneaking, the headlight and what is built in; more than six on the wheel are hard to tell apart. */
  toolSlots: number;
  hardpoints: Hardpoint[];
}

const deg = (v: number) => (v * Math.PI) / 180;
const kmh = (v: number) => v / 3.6;
const hp = (
  id: string, section: SectionId, type: SlotType, size: 1 | 2 | 3, x: number, y: number, z: number,
): Hardpoint => ({ id, section, type, size, at: { x, y, z } });

export const CHASSIS: Record<ChassisId, Chassis> = {
  lelek: {
    id: 'lelek', name: 'Nightjar', role: 'Stealth scout', kind: 'mech', tons: 20, price: 2_200_000, legs: 'reverse',
    hip: 3.75, eye: { y: 1.45, z: -1.6 }, radius: 1.6, height: 6, stride: 9.5, signature: 0.5,
    speed: kmh(138), spoolUp: 1.4, turnRate: deg(98), torsoRate: deg(155), yawLimit: deg(130), pitchUp: deg(38), pitchDown: deg(30),
    maxArmor: 4.5, maxJets: 6, moduleSlots: 2, toolSlots: 4,
    hardpoints: [
      hp('ra1', 'ra', 'ballistic', 2, 1.6, 0.75, -0.7), hp('la1', 'la', 'energy', 2, -1.6, 0.75, -0.7), hp('ct1', 'ct', 'energy', 1, 0, 0.35, -1.4),
    ],
  },
  rys: {
    id: 'rys', name: 'Lynx', role: 'Light scout', kind: 'mech', tons: 30, price: 2_500_000, legs: 'reverse',
    hip: 4.5, eye: { y: 1.9, z: -1.9 }, radius: 2.0, height: 7.6, stride: 11,
    speed: kmh(118), spoolUp: 2, turnRate: deg(78), torsoRate: deg(130), yawLimit: deg(120), pitchUp: deg(35), pitchDown: deg(28),
    signature: 0.75, maxArmor: 7, maxJets: 5, moduleSlots: 1, toolSlots: 3,
    hardpoints: [
      hp('ra1', 'ra', 'energy', 2, 2.0, 1.0, -0.9), hp('la1', 'la', 'energy', 2, -2.0, 1.0, -0.9),
      hp('ct1', 'ct', 'ballistic', 1, 0, 0.55, -1.7), hp('rt1', 'rt', 'missile', 1, 1.05, 2.5, -0.5),
    ],
  },
  sakal: {
    id: 'sakal', name: 'Jackal', role: 'Medium attack', kind: 'mech', tons: 50, price: 4_500_000, legs: 'human',
    hip: 5.1, eye: { y: 2.9, z: -1.5 }, radius: 2.3, height: 9.4, stride: 11.5,
    speed: kmh(90), spoolUp: 2.4, turnRate: deg(60), torsoRate: deg(105), yawLimit: deg(110), pitchUp: deg(32), pitchDown: deg(26),
    signature: 0.95, maxArmor: 11.5, maxJets: 5, moduleSlots: 2, toolSlots: 4,
    hardpoints: [
      hp('ra1', 'ra', 'ballistic', 2, 2.5, 1.0, -1.4), hp('ra2', 'ra', 'energy', 1, 2.5, 0.35, -1.4),
      hp('la1', 'la', 'energy', 2, -2.5, 1.0, -1.4), hp('la2', 'la', 'energy', 1, -2.5, 0.35, -1.4),
      hp('lt1', 'lt', 'missile', 2, -1.35, 3.5, -0.6), hp('rt1', 'rt', 'missile', 1, 1.35, 3.5, -0.6),
    ],
  },
  kondor: {
    id: 'kondor', name: 'Condor', role: 'Heavy support', kind: 'mech', tons: 70, price: 7_500_000, legs: 'reverse',
    hip: 5.6, eye: { y: 2.5, z: -3.1 }, radius: 2.7, height: 10.4, stride: 12.5,
    speed: kmh(74), spoolUp: 2.9, turnRate: deg(47), torsoRate: deg(84), yawLimit: deg(105), pitchUp: deg(30), pitchDown: deg(24),
    signature: 1.1, maxArmor: 15.5, maxJets: 4, moduleSlots: 2, toolSlots: 3,
    hardpoints: [
      hp('ra1', 'ra', 'energy', 3, 3.1, 1.3, -1.6), hp('ra2', 'ra', 'ballistic', 2, 3.1, 0.55, -1.6),
      hp('la1', 'la', 'energy', 3, -3.1, 1.3, -1.6), hp('la2', 'la', 'ballistic', 2, -3.1, 0.55, -1.6),
      hp('rt1', 'rt', 'missile', 3, 2.0, 4.0, -0.6), hp('lt1', 'lt', 'missile', 3, -2.0, 4.0, -0.6),
      hp('ct1', 'ct', 'energy', 1, 0, 0.9, -3.0),
    ],
  },
  kolos: {
    id: 'kolos', name: 'Colossus', role: 'Assault', kind: 'mech', tons: 95, price: 11_000_000, legs: 'human',
    hip: 6.1, eye: { y: 4.3, z: -1.7 }, radius: 3.0, height: 12, stride: 12.5,
    speed: kmh(58), spoolUp: 3.4, turnRate: deg(37), torsoRate: deg(66), yawLimit: deg(95), pitchUp: deg(28), pitchDown: deg(24),
    signature: 1.25, maxArmor: 21, maxJets: 3, moduleSlots: 3, toolSlots: 3,
    hardpoints: [
      hp('ra1', 'ra', 'ballistic', 3, 3.6, 1.0, -1.7), hp('ra2', 'ra', 'energy', 1, 3.6, 0.2, -1.7),
      hp('la1', 'la', 'energy', 3, -3.6, 1.0, -1.7), hp('la2', 'la', 'energy', 1, -3.6, 0.2, -1.7),
      hp('rt1', 'rt', 'ballistic', 3, 1.7, 3.2, -1.7), hp('lt1', 'lt', 'missile', 3, -1.9, 4.7, -0.8),
      hp('rt2', 'rt', 'missile', 2, 1.9, 4.7, -0.8), hp('ct1', 'ct', 'energy', 2, 0, 1.5, -1.9),
    ],
  },
};
export const CHASSIS_IDS = Object.keys(CHASSIS) as ChassisId[];

const vehicle = {
  price: 0, legs: 'human', signature: 0.8, maxArmor: 0, maxJets: 0, moduleSlots: 0, toolSlots: 0, stride: 6, spoolUp: 2, yawLimit: Math.PI * 1000,
} as const;

export const VEHICLES: Record<VehicleId, Chassis> = {
  tank: {
    ...vehicle, id: 'tank', name: 'Tank', role: 'Vehicle', kind: 'tank', tons: 40,
    hip: 1.6, eye: { y: 0.8, z: 0 }, radius: 2.8, height: 3.6, speed: kmh(60), turnRate: deg(60), torsoRate: deg(60),
    pitchUp: deg(35), pitchDown: deg(12),
    hardpoints: [hp('t1', 'ct', 'ballistic', 3, 0, 0.75, -1.4), hp('t2', 'ct', 'missile', 1, 1.1, 1.35, -0.3)],
  },
  truck: {
    ...vehicle, id: 'truck', name: 'Missile carrier', role: 'Vehicle', kind: 'tank', tons: 35,
    hip: 2.1, eye: { y: 1, z: 0 }, radius: 2.8, height: 4, speed: kmh(50), turnRate: deg(45), torsoRate: deg(45),
    pitchUp: deg(50), pitchDown: deg(5),
    hardpoints: [hp('t1', 'ct', 'missile', 2, 0, 1.0, -1.2)],
  },
  scout: {
    ...vehicle, id: 'scout', name: 'Scout car', role: 'Vehicle', kind: 'tank', tons: 10,
    hip: 1.7, eye: { y: 0.6, z: 0 }, radius: 1.9, height: 2.8, speed: kmh(105), spoolUp: 1.2, turnRate: deg(95), torsoRate: deg(120),
    pitchUp: deg(45), pitchDown: deg(12),
    hardpoints: [hp('t1', 'ct', 'ballistic', 1, 0, 0.45, -0.5)],
  },
  apc: {
    ...vehicle, id: 'apc', name: 'Troop carrier', role: 'Vehicle', kind: 'tank', tons: 18,
    hip: 2.2, eye: { y: 0.6, z: 0 }, radius: 2.5, height: 3.2, speed: kmh(75), spoolUp: 1.6, turnRate: deg(75), torsoRate: deg(100),
    pitchUp: deg(40), pitchDown: deg(12),
    hardpoints: [hp('t1', 'ct', 'ballistic', 1, 0, 0.45, -0.5)],
  },
  heli: {
    ...vehicle, id: 'heli', name: 'Gunship', role: 'Aircraft', kind: 'air', tons: 12,
    hip: 1.6, eye: { y: 0, z: 0 }, radius: 2.9, height: 3.6, speed: kmh(125), spoolUp: 1.6, turnRate: deg(80), torsoRate: deg(120), yawLimit: deg(35),
    pitchUp: deg(15), pitchDown: deg(60),
    hardpoints: [hp('t1', 'ct', 'ballistic', 1, 0, -0.75, -2.3), hp('t2', 'ct', 'missile', 1, 1.75, -0.2, -0.4)],
  },
  flak: {
    ...vehicle, id: 'flak', name: 'AA tower', role: 'Air defence', kind: 'turret', tons: 30,
    hip: 4.4, eye: { y: 1, z: 0 }, radius: 2.8, height: 7.4, speed: 0, turnRate: 0, torsoRate: deg(110),
    pitchUp: deg(75), pitchDown: deg(15),
    hardpoints: [hp('t1', 'head', 'ballistic', 2, 1.15, 1.2, -1), hp('t2', 'head', 'ballistic', 2, -1.15, 1.2, -1), hp('t3', 'head', 'missile', 2, 0, 2.6, -0.3)],
  },
  turret: {
    ...vehicle, id: 'turret', name: 'Turret', role: 'Defence', kind: 'turret', tons: 30,
    hip: 6, eye: { y: 1, z: 0 }, radius: 2.6, height: 8.6, speed: 0, turnRate: 0, torsoRate: deg(70),
    pitchUp: deg(50), pitchDown: deg(30),
    hardpoints: [hp('t1', 'head', 'energy', 3, 0.8, 1.2, -1.2), hp('t2', 'head', 'missile', 2, -0.9, 1.3, -0.8)],
  },
  drone: {
    ...vehicle, id: 'drone', name: 'Attack drone', role: 'Aircraft', kind: 'air', tons: 2, cruise: 13,
    hip: 0.5, eye: { y: 0, z: 0 }, radius: 1.5, height: 1.4, speed: kmh(95), spoolUp: 0.8, turnRate: deg(150), torsoRate: deg(150), yawLimit: deg(40),
    pitchUp: deg(40), pitchDown: deg(60), hardpoints: [],
  },
  sub: {
    ...vehicle, id: 'sub', name: 'Torpedo boat', role: 'Submarine', kind: 'air', tons: 30, cruise: 12,
    hip: 1.6, eye: { y: 0, z: 0 }, radius: 3.2, height: 4.2, speed: kmh(48), spoolUp: 2.4, turnRate: deg(45), torsoRate: deg(60), yawLimit: deg(30),
    pitchUp: deg(35), pitchDown: deg(45), hardpoints: [hp('t1', 'ct', 'missile', 2, 0, -0.5, -3.4)],
  },
  warden: {
    ...vehicle, id: 'warden', name: 'Shield carrier', role: 'Vehicle', kind: 'tank', tons: 45,
    hip: 2.4, eye: { y: 1, z: 0 }, radius: 3.2, height: 5.6, speed: kmh(42), turnRate: deg(45), torsoRate: deg(60),
    pitchUp: deg(30), pitchDown: deg(12), hardpoints: [hp('t1', 'ct', 'ballistic', 1, 0, 0.45, -1.4)],
  },
  mender: {
    ...vehicle, id: 'mender', name: 'Repair carrier', role: 'Vehicle', kind: 'tank', tons: 25,
    hip: 2.2, eye: { y: 1, z: 0 }, radius: 2.8, height: 4.4, speed: kmh(52), turnRate: deg(55), torsoRate: deg(60),
    pitchUp: deg(30), pitchDown: deg(12), hardpoints: [hp('t1', 'ct', 'ballistic', 1, 0, 0.45, -1.2)],
  },
  pillbox: {
    ...vehicle, id: 'pillbox', name: 'Bunker', role: 'Defence', kind: 'turret', tons: 90,
    hip: 3.4, eye: { y: 0.8, z: 0 }, radius: 5.2, height: 6.4, speed: 0, turnRate: 0, torsoRate: deg(45),
    pitchUp: deg(35), pitchDown: deg(25), hardpoints: [hp('t1', 'ct', 'ballistic', 2, 1.4, 0.4, -3.6), hp('t2', 'ct', 'ballistic', 2, -1.4, 0.4, -3.6)],
  },
};
