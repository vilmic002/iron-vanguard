import { CHASSIS, CHASSIS_IDS, type ChassisId } from './chassis';
import { problems, type Loadout } from './loadout';
import { defaultSets, tidy } from './sets';
import { SQUAD_GEAR, SQUAD_MODULES } from './squad';

/** A loadout that the player stored under a name. It fits only the mech that it was made for. */
export interface Preset {
  name: string;
  loadout: Loadout;
}
/** For each mech; as many as the menu shows without scrolling */
export const MAX_PRESETS = 8;
export const NAME_LENGTH = 20;

export const cleanName = (name: string): string => name.replace(/\s+/g, ' ').trim().slice(0, NAME_LENGTH).trim();
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
export const presetsOf = (list: readonly Preset[], chassis: ChassisId): Preset[] => list.filter((p) => p.loadout.chassis === chassis);
export const presetNamed = (list: readonly Preset[], chassis: ChassisId, name: string): Preset | undefined => presetsOf(list, chassis).find((p) => same(p.name, cleanName(name)));

/** A name that is still free, for whoever does not want to type */
export function freeName(list: readonly Preset[], chassis: ChassisId): string {
  let n = 1;
  while (presetNamed(list, chassis, `${CHASSIS[chassis].name} ${n}`)) n++;
  return `${CHASSIS[chassis].name} ${n}`;
}

/** Store a copy of a loadout. One of the same name is replaced; false if there is no name or no room. */
export function storePreset(list: Preset[], name: string, l: Loadout): boolean {
  const clean = cleanName(name);
  if (!clean) return false;
  const known = presetNamed(list, l.chassis, clean);
  if (known) Object.assign(known, { name: clean, loadout: structuredClone(l) });
  else if (presetsOf(list, l.chassis).length >= MAX_PRESETS) return false;
  else list.push({ name: clean, loadout: structuredClone(l) });
  return true;
}

/** The stored loadout in the paint that the mech has now. Pilots of the squad leave out what only the player can use. */
export function fromPreset(p: Preset, now: Loadout, squad: boolean): Loadout {
  const l = { ...structuredClone(p.loadout), paint: now.paint };
  if (squad) {
    l.modules = l.modules.filter((x) => SQUAD_MODULES.includes(x));
    l.tools = l.tools.filter((x) => SQUAD_GEAR.includes(x));
  }
  return l;
}

/** Presets from a save; whatever cannot be used is left out. */
export function parsePresets(saved: unknown): Preset[] {
  const list: Preset[] = [];
  for (const p of Array.isArray(saved) ? (saved as Partial<Preset>[]) : []) {
    try {
      const l = p.loadout!;
      if (typeof p.name !== 'string' || !CHASSIS_IDS.includes(l.chassis) || problems(l).includes('Invalid loadout')) continue;
      if (l.sets?.length === 2 && l.sets.every(Boolean)) tidy(l.sets, l.weapons);
      else l.sets = defaultSets(l.weapons);
      storePreset(list, p.name, l);
    } catch {
      // Unreadable
    }
  }
  return list;
}
