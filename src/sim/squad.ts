import type { Battle } from './battle';
import { CHASSIS, CHASSIS_IDS, type ChassisId } from './chassis';
import { problems, type DeviceId, type GearId, type Loadout, type ModuleId } from './loadout';
import { defaultSets, tidy } from './sets';
import { variant } from './stages';
import type { MissionDef } from './missions';
import { alive, condition, type Unit } from './unit';
import { distance2d } from './vec';

/** Pilots who can go with the player */
export const SEATS = 3;

export interface Member {
  name: string;
  /** Goes along on the next mission */
  on: boolean;
  chassis: ChassisId;
  /** What each mech carries that this pilot has already had; the others get the usual loadout. */
  loadouts: Partial<Record<ChassisId, Loadout>>;
}
/** Somebody who goes with the player on a mission */
export interface Companion {
  name: string;
  loadout: Loadout;
}

const PILOTS: readonly { name: string; chassis: ChassisId }[] = [{ name: 'ANVIL', chassis: 'sakal' }, { name: 'TALON', chassis: 'kondor' }, { name: 'EMBER', chassis: 'rys' }];

/** Only what the pilots of the squad really use. Radar, flares and coolant serve the player alone, and nobody but the player calls bombs or sneaks. */
export const SQUAD_MODULES: readonly ModuleId[] = ['computer', 'jammer', 'interceptor'];
export const SQUAD_GEAR: readonly GearId[] = ['shield', 'repair', 'emp', 'smoke'];

/** What a pilot of the squad carries until the player changes it */
export function memberLoadout(chassis: ChassisId): Loadout {
  const l = variant(chassis);
  // The usual two tools would be dead weight here; armor takes their place.
  l.tools = [];
  l.armor = Math.min(CHASSIS[chassis].maxArmor, l.armor + 2);
  l.sets = defaultSets(l.weapons);
  l.paint = 1;
  return l;
}

export const newSquad = (): Member[] => PILOTS.map(({ name, chassis }, i) => ({ name, on: i === 0, chassis, loadouts: { [chassis]: memberLoadout(chassis) } }));

export const loadoutOf = (m: Member): Loadout => (m.loadouts[m.chassis] ??= memberLoadout(m.chassis));

/** A squad from a save; whatever cannot be used is replaced by the usual. */
export function parseSquad(saved: unknown): Member[] {
  const list = Array.isArray(saved) ? (saved as Partial<Member>[]) : [];
  return newSquad().map((usual, i) => {
    const s = list[i];
    if (!s || !CHASSIS_IDS.includes(s.chassis as ChassisId)) return usual;
    const loadouts: Member['loadouts'] = {};
    for (const id of CHASSIS_IDS) {
      const l = s.loadouts?.[id];
      try {
        if (l?.chassis !== id || problems(l).includes('Invalid loadout')) continue;
        l.modules = l.modules.filter((x) => SQUAD_MODULES.includes(x));
        l.tools = l.tools.filter((x) => SQUAD_GEAR.includes(x));
        if (l.sets?.length === 2 && l.sets.every(Boolean)) tidy(l.sets, l.weapons);
        else l.sets = defaultSets(l.weapons);
        loadouts[id] = l;
      } catch {
        // Unreadable: this mech gets the usual loadout.
      }
    }
    return { name: usual.name, on: s.on === true, chassis: s.chassis!, loadouts };
  });
}

/** How many can go on a mission, and how many it needs */
export const seats = (m: MissionDef): { min: number; max: number } => (m.lance ? { min: m.lance.length, max: m.lance.length } : { min: 0, max: m.squad ?? (m.wingman ? SEATS : 0) });

/** Who goes: those who were chosen, and the others too where a mission needs them. */
export function going(squad: readonly Member[], m: MissionDef): Member[] {
  const { min, max } = seats(m);
  const chosen = squad.filter((x) => x.on).slice(0, max);
  const more = squad.filter((x) => !chosen.includes(x)).slice(0, Math.max(0, min - chosen.length));
  return squad.filter((x) => chosen.includes(x) || more.includes(x));
}

/** Take exactly this many along, the first ones first. */
export function resize(squad: Member[], size: number): void {
  while (squad.filter((m) => m.on).length < size) squad.find((m) => !m.on)!.on = true;
  while (squad.filter((m) => m.on).length > size) [...squad].reverse().find((m) => m.on)!.on = false;
}

export const companions = (list: readonly Member[]): Companion[] => list.map((m) => ({ name: m.name, loadout: loadoutOf(m) }));

/** Those with whom a mission was tried out and balanced */
export function usual(m: MissionDef): Companion[] {
  if (m.lance) return m.lance.map(({ name, chassis }) => ({ name, loadout: { ...variant(chassis), paint: 1 } }));
  return m.wingman ? [{ name: 'Wingman', loadout: { ...variant(m.wingman), paint: 1 } }] : [];
}

/** The enemy hits harder the more tons go along beyond those that a mission was balanced with. */
export const PRESSURE = 0.15;
const weight = (list: readonly Companion[]) => list.reduce((sum, c) => sum + CHASSIS[c.loadout.chassis].tons, 0);
export const pressure = (m: MissionDef, list: readonly Companion[]): number => 1 + (PRESSURE * Math.max(0, weight(list) - weight(usual(m)))) / 50;

/** Beside and behind the player, in metres */
const PLACES = [[22, 14], [-26, 10], [0, 34]] as const;

export function deploy(b: Battle, m: MissionDef, list: readonly Companion[]): Unit[] {
  const { mech } = b.player;
  const [sin, cos] = [Math.sin(m.heading), Math.cos(m.heading)];
  return list.map(({ name, loadout }, i) => {
    const [x, z] = PLACES[i]!;
    const u = b.addMech(0, structuredClone(loadout), { x: mech.x + x * cos + z * sin, z: mech.z - x * sin + z * cos }, { skill: m.lance ? 0.55 : 0.5, name });
    u.ai!.leader = b.player;
    u.mech.heading = m.heading;
    return u;
  });
}

const ready = (u: Unit, id: DeviceId) => (u.devices[id]?.charge ?? 0) >= 1 && u.devices[id]!.active <= 0;

/** Pilots of the squad use their equipment by themselves, when it helps. */
export function useGear(b: Battle, u: Unit): void {
  if (!u.loadout?.tools.length) return;
  const state = condition(u);
  const fighting = u.target !== null && alive(u.target) && distance2d(u.target.mech, u.mech) < 320;
  if (ready(u, 'repair') && state < 0.72) b.activate('repair', u);
  if (!fighting) return;
  if (ready(u, 'shield') && state < 0.92 && u.heat < u.heatCap * 0.6) b.activate('shield', u);
  if (ready(u, 'smoke') && state < 0.45) b.activate('smoke', u);
  if (ready(u, 'emp') && u.heat < u.heatCap * 0.7) {
    const near = b.hostiles().filter((e) => distance2d(e.mech, u.mech) < 80);
    if (near.length > 1 || near.some((e) => e.chassis.kind === 'mech')) b.activate('emp', u);
  }
}
