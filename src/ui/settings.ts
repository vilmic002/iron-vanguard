import type { Language } from '../i18n';
import { PADS } from '../input/layout';

export interface Settings {
  /** Index into PADS */
  pad: number;
  /** Index into SENSITIVITIES */
  sensitivity: number;
  invert: boolean;
  /** Whether the right bumper of the controller is used */
  rightBumper: boolean;
  /** Aim assist: index into ASSISTS */
  assist: number;
  vibration: boolean;
  music: boolean;
  voice: boolean;
  /** Which of the computer voices speaks, from 0 */
  computer: number;
  language: Language;
  /** Old monitor filter */
  crt: boolean;
  /** Frames per second in the corner of the display */
  fps: boolean;
  /** What the D-pad does, at the left side of the display */
  hints: boolean;
  /** Whether each mech has a reticle of its own; otherwise all have the green wheel */
  ownReticle: boolean;
  /** Opening flight and dropship */
  intro: boolean;
  /** Index into QUALITIES */
  quality: number;
}
export const SENSITIVITIES = [0.5, 0.7, 0.85, 1, 1.2, 1.45] as const;
export const ASSISTS = ['None', 'Gentle', 'Strong'] as const;
export const QUALITIES = ['Automatic', 'Full', 'Reduced'] as const;

export const COMPUTERS = 4;

export const DEFAULTS: Settings = { pad: 0, sensitivity: 3, invert: false, rightBumper: true, assist: 1, vibration: true, music: true, voice: true, computer: 0, language: 'en', crt: false, fps: true, hints: true, ownReticle: false, intro: true, quality: 0 };

export function parseSettings(text: string | null): Settings {
  const s = { ...DEFAULTS };
  try {
    const saved = JSON.parse(text ?? '{}') as Partial<Settings>;
    for (const key of Object.keys(DEFAULTS) as (keyof Settings)[]) {
      if (typeof saved?.[key] === typeof DEFAULTS[key]) Object.assign(s, { [key]: saved[key] });
    }
  } catch {
    // Unreadable settings are replaced by the defaults.
  }
  if (SENSITIVITIES[s.sensitivity] === undefined) s.sensitivity = DEFAULTS.sensitivity;
  // Slovak is on hold and cannot be chosen; its texts stay in i18n.ts.
  s.language = 'en';
  if (PADS[s.pad] === undefined) s.pad = DEFAULTS.pad;
  if (ASSISTS[s.assist] === undefined) s.assist = DEFAULTS.assist;
  if (QUALITIES[s.quality] === undefined) s.quality = DEFAULTS.quality;
  if (!Number.isInteger(s.computer) || s.computer < 0 || s.computer >= COMPUTERS) s.computer = DEFAULTS.computer;
  return s;
}
