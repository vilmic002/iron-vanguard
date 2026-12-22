import type { Battle } from './battle';
import { CHASSIS, CHASSIS_IDS, SECTIONS, type ChassisId } from './chassis';
import { defaultLoadout, problems, type Loadout } from './loadout';
import { MISSION_IDS, type MissionDef, type MissionId } from './missions';

export const DIFFICULTIES = [
  { name: 'Ľahká', power: 0.28, pay: 0.8 },
  { name: 'Normálna', power: 0.45, pay: 1 },
  { name: 'Ťažká', power: 0.75, pay: 1.35 },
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
    for (const id of CHASSIS_IDS) if (s.loadouts[id]?.chassis !== id || problems(s.loadouts[id]).includes('Neplatná výbava')) s.loadouts[id] = defaultLoadout(id);
    if (!DIFFICULTIES[s.difficulty]) s.difficulty = 1;
    for (const id of Object.keys(s.completed)) if (!MISSION_IDS.includes(id as MissionId)) delete s.completed[id as MissionId];
    return s;
  } catch {
    return newSave();
  }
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
