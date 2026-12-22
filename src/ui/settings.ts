export interface Settings {
  /** Index into SENSITIVITIES */
  sensitivity: number;
  invert: boolean;
  music: boolean;
  voice: boolean;
  /** Old monitor filter */
  crt: boolean;
  /** Opening flight and dropship */
  intro: boolean;
  /** Index into QUALITIES */
  quality: number;
}
export const SENSITIVITIES = [0.5, 0.7, 0.85, 1, 1.2, 1.45] as const;
export const QUALITIES = ['Automatická', 'Plná', 'Úsporná'] as const;

export const DEFAULTS: Settings = { sensitivity: 3, invert: false, music: true, voice: true, crt: false, intro: true, quality: 0 };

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
  if (QUALITIES[s.quality] === undefined) s.quality = DEFAULTS.quality;
  return s;
}
