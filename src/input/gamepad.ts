/** Pure helpers for reading a controller in the W3C "standard" layout. */

export const BUTTON_NAMES = [
  'A / ✕', 'B / ○', 'X / □', 'Y / △',
  'LB / L1', 'RB / R1', 'LT / L2', 'RT / R2',
  'View / Create', 'Menu / Options', 'L3', 'R3',
  'D-pad ↑', 'D-pad ↓', 'D-pad ←', 'D-pad →', 'Home',
] as const;

export const Btn = {
  A: 0, B: 1, X: 2, Y: 3, LB: 4, RB: 5, LT: 6, RT: 7,
  View: 8, Menu: 9, L3: 10, R3: 11, Up: 12, Down: 13, Left: 14, Right: 15, Home: 16,
  /** Pressing the touchpad of a PlayStation controller; not every browser passes it on. */
  Pad: 17,
} as const;

export interface PadLike {
  readonly axes: readonly number[];
  readonly buttons: readonly { readonly pressed: boolean; readonly value: number }[];
}

/** Radial dead zone, rescaled so that output starts at 0 on its edge and reaches 1. */
export function applyDeadzone(x: number, y: number, inner = 0.15, outer = 0.95): [number, number] {
  const length = Math.hypot(x, y);
  if (!(length > inner)) return [0, 0];
  const scaled = Math.min(1, (length - inner) / (outer - inner));
  return [(x / length) * scaled, (y / length) * scaled];
}

/** Softer response near the centre for precise aiming. */
export function aimCurve(v: number): number {
  return Math.sign(v) * Math.abs(v) ** 1.7;
}

export function isDown(pad: PadLike, index: number): boolean {
  const b = pad.buttons[index];
  return b !== undefined && (b.pressed || b.value > 0.3);
}

/** How deep a trigger is pulled, 0..1. Buttons that only know on and off give 1. */
export function depth(pad: PadLike, index: number): number {
  const b = pad.buttons[index];
  if (!b) return 0;
  return b.value > 0.12 ? Math.min(1, b.value) : b.pressed ? 1 : 0;
}
