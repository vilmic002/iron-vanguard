import type { ChassisId } from '../sim/chassis';

export interface Screen {
  /** Place as fractions of the view */
  x: number;
  y: number;
  w: number;
  h: number;
  /** Turns of the screen towards the pilot, in radians: to the side, up and down, and in its plane */
  yaw?: number;
  pitch?: number;
  roll?: number;
}
/** Distance of the upper screens, which hang nearer to the pilot than the walls; the lower ones stand at 1. */
export const NEAR = 0.74;

export type MonitorId = 'left' | 'centre' | 'right' | 'tasks' | 'weapons';
export type Layout = Record<MonitorId, Screen>;

/** Places of the instruments over the outside view. */
export const MONITORS: Layout = {
  left: { x: 0.07, y: 0.715, w: 0.215, h: 0.26 },
  centre: { x: 0.385, y: 0.715, w: 0.23, h: 0.26 },
  right: { x: 0.715, y: 0.715, w: 0.215, h: 0.26 },
  tasks: { x: 0.07, y: 0.03, w: 0.215, h: 0.23 },
  weapons: { x: 0.715, y: 0.03, w: 0.215, h: 0.25 },
};

/** Shape of the screens, the compass and the reticle, which follows the shape of the cabin. */
export type Trim = 'facet' | 'arch' | 'block' | 'glass' | 'tube';

export interface Cabin {
  layout: Layout;
  trim: Trim;
  /** How much of the corners of each screen its frame cuts off, as a fraction of half the view's width */
  cut: number;
  /** Colour of the letters on the screens (red, green, blue), and of the glass behind them */
  ink: readonly [number, number, number];
  glass: string;
  /** Paint of the cabin: frame, panels, and the accents on them */
  frame: number;
  panel: number;
  accent: number;
  /** Light that the instruments throw into the cabin */
  glow: number;
  /** Thickness of the frames around the screens */
  rim: number;
  /** Where the hands hold the sticks: distance from the middle, and height */
  hands: readonly [number, number];
}

/** Each mech has a cabin of its own. The screens keep clear of the middle, where the reticle is. */
export const CABINS: Record<ChassisId, Cabin> = {
  // Scout: four screens in a low arc behind the slit in the armour, and the weapons on an arm at the right
  lelek: {
    layout: {
      tasks: { x: 0.075, y: 0.7, w: 0.176, h: 0.25, yaw: 0.16 }, left: { x: 0.265, y: 0.715, w: 0.142, h: 0.25 },
      centre: { x: 0.421, y: 0.725, w: 0.158, h: 0.24 },
      right: { x: 0.613, y: 0.71, w: 0.225, h: 0.25, yaw: -0.08 }, weapons: { x: 0.735, y: 0.05, w: 0.185, h: 0.21, yaw: -0.12 },
    },
    trim: 'facet', cut: 0.022,
    ink: [84, 236, 214], glass: '#02100f', frame: 0x3c4248, panel: 0x1c2024, accent: 0xb02818, glow: 0x30d8c8, rim: 0.012, hands: [0.222, -0.645],
  },
  // Racer: the three main screens close together on one console, free corners to see the ground
  rys: {
    layout: {
      left: { x: 0.194, y: 0.705, w: 0.188, h: 0.235, yaw: 0.1, roll: 0.05 }, centre: { x: 0.4, y: 0.695, w: 0.2, h: 0.265 },
      right: { x: 0.618, y: 0.705, w: 0.188, h: 0.235, yaw: -0.1, roll: -0.05 },
      tasks: { x: 0.085, y: 0.05, w: 0.195, h: 0.205, yaw: 0.14, roll: -0.04 }, weapons: { x: 0.72, y: 0.05, w: 0.195, h: 0.215, yaw: -0.14, roll: 0.04 },
    },
    trim: 'arch', cut: 0.02,
    ink: [184, 246, 84], glass: '#0a0f02', frame: 0xa8a69c, panel: 0x4a4c4c, accent: 0xe06a18, glow: 0xc8e860, rim: 0.016, hands: [0.6, -0.5],
  },
  // Soldier: the classic arrangement
  sakal: {
    layout: {
      ...MONITORS,
      left: { ...MONITORS.left, y: 0.703 }, centre: { ...MONITORS.centre, y: 0.703 }, right: { ...MONITORS.right, y: 0.703 },
    },
    trim: 'block', cut: 0.009,
    ink: [82, 255, 116], glass: '#031009', frame: 0x7a7e80, panel: 0x33363a, accent: 0x7a2a20, glow: 0x50ff90, rim: 0.022, hands: [0.29, -0.5],
  },
  // Glasshouse: tall screens at the pillars and a wide one in the middle
  kondor: {
    layout: {
      left: { x: 0.082, y: 0.53, w: 0.142, h: 0.425, yaw: 0.2 }, centre: { x: 0.352, y: 0.73, w: 0.296, h: 0.23, pitch: -0.14 },
      right: { x: 0.776, y: 0.53, w: 0.142, h: 0.425, yaw: -0.2 },
      tasks: { x: 0.073, y: 0.045, w: 0.218, h: 0.2, pitch: 0.1 }, weapons: { x: 0.709, y: 0.045, w: 0.218, h: 0.22, pitch: 0.1 },
    },
    trim: 'glass', cut: 0.012,
    ink: [150, 226, 255], glass: '#040c14', frame: 0xb4bcc0, panel: 0x4c5860, accent: 0x2a6aa0, glow: 0x80c8ff, rim: 0.012, hands: [0.35, -0.5],
  },
  // Bunker: large old tubes in thick casings that stand in the way
  kolos: {
    layout: {
      left: { x: 0.084, y: 0.665, w: 0.226, h: 0.275, yaw: 0.12, pitch: -0.05 }, centre: { x: 0.362, y: 0.68, w: 0.276, h: 0.27, pitch: -0.1 },
      right: { x: 0.69, y: 0.665, w: 0.226, h: 0.275, yaw: -0.12, pitch: -0.05 },
      tasks: { x: 0.09, y: 0.06, w: 0.195, h: 0.21, yaw: 0.1 }, weapons: { x: 0.715, y: 0.06, w: 0.195, h: 0.235, yaw: -0.1 },
    },
    trim: 'tube', cut: 0.026,
    ink: [238, 226, 196], glass: '#100c07', frame: 0x6c6250, panel: 0x38322a, accent: 0xc89020, glow: 0xffc080, rim: 0.034, hands: [0.3, -0.52],
  },
};
