import type { Battle } from './battle';
import { CHASSIS, CHASSIS_IDS, SECTIONS, type ChassisId } from './chassis';
import { defaultLoadout, modernize, problems, type Loadout } from './loadout';
import { defaultSets, tidy } from './sets';
import { MISSIONS, type MissionDef, type MissionId } from './missions';

export const DIFFICULTIES = [
  { name: 'Easy', power: 0.26, pay: 0.8 },
  { name: 'Normal', power: 0.4, pay: 1 },
  { name: 'Hard', power: 0.75, pay: 1.35 },
] as const;

export interface Save {
  version: 2;
  credits: number;
  owned: ChassisId[];
  current: ChassisId;
  loadouts: Record<ChassisId, Loadout>;
  completed: Partial<Record<MissionId, number>>;
  difficulty: number;
}

/** The first default sets of the Colossus had its cannon only at long range. */
const OLD_KOLOS = '[{"1":"la1","2":"ra2","3":"la2","4":"lt1"},{"1":"la1","2":"ra1","3":null,"4":"lt1"}]';

export function newSave(): Save {
  return {
    version: 2, credits: 6_000_000, owned: ['rys', 'sakal'], current: 'sakal',
    loadouts: Object.fromEntries(CHASSIS_IDS.map((id) => [id, defaultLoadout(id)])) as Record<ChassisId, Loadout>,
    completed: {}, difficulty: 1,
  };
}

/** Accepts only a save this version can use; anything else starts a new game. */
export function parseSave(text: string | null): Save {
  if (!text) return newSave();
  try {
    const s = JSON.parse(text) as Save;
    if (s.version !== 2 || !Number.isFinite(s.credits) || !s.owned.includes(s.current)) return newSave();
    for (const l of Object.values(s.loadouts)) {
      modernize(l);
      // Test versions once had more places on the Condor.
      l.tools.length = Math.min(l.tools.length, CHASSIS[l.chassis].toolSlots);
    }
    for (const id of CHASSIS_IDS) if (s.loadouts[id]?.chassis !== id || problems(s.loadouts[id]).includes('Invalid loadout')) s.loadouts[id] = defaultLoadout(id);
    for (const l of Object.values(s.loadouts)) {
      // Saves from before the weapon sets had groups of weapons instead.
      for (const old of ['groups', 'chain']) delete (l as unknown as Record<string, unknown>)[old];
      const outdated = l.chassis === 'kolos' && l.weapons.ra1 === 'cannonH' && JSON.stringify(l.sets) === OLD_KOLOS;
      if (!outdated && l.sets?.length === 2 && l.sets.every(Boolean)) tidy(l.sets, l.weapons);
      else l.sets = defaultSets(l.weapons);
    }
    if (!DIFFICULTIES[s.difficulty]) s.difficulty = 1;
    for (const id of Object.keys(s.completed)) if (!(id in MISSIONS)) delete s.completed[id as MissionId];
    return s;
  } catch {
    return newSave();
  }
}

/** Every mech without paying, the ones already owned included. */
export function ownAll(s: Save): void {
  s.owned = [...CHASSIS_IDS];
}

export function buy(s: Save, id: ChassisId): boolean {
  if (s.owned.includes(id) || s.credits < CHASSIS[id].price) return false;
  s.credits -= CHASSIS[id].price;
  s.owned.push(id);
  return true;
}

export interface Settlement {
  won: boolean;
  pay: number;
  bonus: number;
  kills: number;
  repair: number;
  total: number;
}

/** Work out the pay after a battle and add it to the save. */
export function settle(s: Save, mission: MissionDef, b: Battle): Settlement {
  const { pay: factor } = DIFFICULTIES[s.difficulty]!;
  const endless = mission.id === 'arena';
  const won = b.phase === 'won';
  const pay = won ? Math.round(mission.pay * factor) : 0;
  const bonus = won ? Math.round(b.objectives.filter((o) => o.bonus && o.state === 'done').length * mission.pay * 0.25 * factor) : 0;
  const kills = Math.round(b.record.kills * (endless ? mission.pay : 150_000) * factor);
  let lost = 0;
  let full = 0;
  for (const id of SECTIONS) {
    const x = b.player.sections[id]!;
    lost += x.maxArmor + x.maxCore * 2 - x.armor - x.core * 2;
    full += x.maxArmor + x.maxCore * 2;
  }
  const income = pay + bonus + kills;
  // Repairs never cost more than the battle earned, so nobody gets stuck without money.
  const repair = Math.min(income, Math.round((lost / full) * b.player.chassis.price * 0.18));
  const total = income - repair;
  s.credits += total;
  if (won) s.completed[mission.id] = (s.completed[mission.id] ?? 0) + 1;
  return { won, pay, bonus, kills, repair, total };
}
