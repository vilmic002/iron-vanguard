import { GROUPS, defaultSets, inside, lead, place, placesOf, slotOf, tidy, type Sets } from './sets';
import { t } from '../i18n';
import { CHASSIS, type Chassis, type ChassisId, type Hardpoint } from './chassis';
import { WEAPONS, WEAPON_IDS, weapon, type WeaponId } from './weapons';
import type { Vec3 } from './vec';

export const MODULES = {
  radar: { name: 'Advanced radar', tons: 1, text: 'Radar range 900 m instead of 600 m' },
  computer: { name: 'Targeting computer', tons: 2, text: 'Guided missiles lock on twice as fast' },
  jammer: { name: 'Jammer', tons: 1.5, text: 'Enemies aim less accurately, lock on more slowly, and their radar sees half as far' },
  interceptor: { name: 'Anti-missile system', tons: 1.5, text: 'Shoots down incoming missiles' },
  coolant: { name: 'Coolant tank', tons: 1, text: 'Twice as much coolant' },
  flares: { name: 'Flare pack', tons: 1, text: 'Four flares instead of two, reloaded almost twice as fast' },
} as const;
export type ModuleId = keyof typeof MODULES;
export const MODULE_IDS = Object.keys(MODULES) as ModuleId[];

/** What the pilot uses by hand and chooses on the tool wheel */
export const GEAR = {
  strike: { name: 'Air strike', tons: 1, text: 'Eight bombs in a line. Shares its two calls with the minefield' },
  mines: { name: 'Minefield', tons: 1, text: 'Nine mines from above wait for three minutes. Shares its two calls with the air strike' },
  shield: { name: 'Energy shield', tons: 3, text: 'Absorbs 45 damage for up to 7 s, costs heat' },
  cloak: { name: 'Cloak', tons: 3, text: 'On and off. Guards see you only from 14 to 45 m, the slower the nearer. Firing ends it' },
  repair: { name: 'Repair drones', tons: 2.5, text: 'Restore up to 60 armor in 12 s, worst part first' },
  emp: { name: 'Shock pulse', tons: 2, text: 'Shuts down every enemy within 95 m and destroys missiles' },
  smoke: { name: 'Smoke launcher', tons: 1.5, text: 'A cloud that nobody sees through for 13 s' },
  decoy: { name: 'Decoy', tons: 1, text: 'Thrown where you aim, up to 160 m. Its noise calls guards within 230 m that have not seen you' },
} as const;
export type GearId = keyof typeof GEAR;
export const GEAR_IDS = Object.keys(GEAR) as GearId[];

/** Gear that works for a while: seconds it works and seconds it recharges. */
export const DEVICES = {
  shield: { time: 7, reload: 32 }, cloak: { time: 18, reload: 36 },
  repair: { time: 12, reload: 50 }, emp: { time: 0.6, reload: 38 }, smoke: { time: 13, reload: 24 }, decoy: { time: 15, reload: 35 },
} as const;
export type DeviceId = keyof typeof DEVICES;
export const isDevice = (id: string): id is DeviceId => id in DEVICES;
export const SHIELD = 45;
/** Energy the cloak needs to be switched on */
export const CLOAK_START = 0.15;

export const ENGINES = ['Economy', 'Light', 'Standard', 'High output', 'Racing'] as const;
export const BASE_SINKS = 10;
export const MAX_EXTRA_SINKS = 15;

export interface Loadout {
  chassis: ChassisId;
  /** Index into ENGINES. */
  engine: number;
  /** Tons of armor. */
  armor: number;
  /** Heat sinks on top of the ten built into the engine. */
  sinks: number;
  jets: number;
  weapons: Record<string, WeaponId | null>;
  /** What the buttons fire, up close and at long range */
  sets: Sets;
  modules: ModuleId[];
  /** In the order of the tool wheel */
  tools: GearId[];
  paint: number;
}

export const engineTons = (c: Chassis, level: number) => Math.round(c.tons * (0.1 + 0.04 * level) * 2) / 2;
export const engineSpeed = (c: Chassis, level: number) => c.speed * (0.8 + 0.1 * level);
export const jetTons = (c: Chassis) => (c.tons <= 55 ? 0.5 : c.tons <= 75 ? 1 : 2);
/** The two tons left out here are the air strike and the minefield, which every mech once had built in. */
const frameTons = (c: Chassis) => Math.round(c.tons * 0.3 * 2) / 2 - 2;

export function usedTons(l: Loadout): number {
  const c = CHASSIS[l.chassis];
  let tons = frameTons(c) + engineTons(c, l.engine) + l.armor + l.sinks + l.jets * jetTons(c);
  for (const id of Object.values(l.weapons)) if (id) tons += WEAPONS[id].tons;
  for (const id of l.modules) tons += MODULES[id].tons;
  for (const id of l.tools) tons += GEAR[id].tons;
  return tons;
}
export const freeTons = (l: Loadout) => CHASSIS[l.chassis].tons - usedTons(l);

export const fits = (h: Hardpoint, id: WeaponId) => WEAPONS[id].type === h.type && WEAPONS[id].size <= h.size && (!weapon(id).melee || h.section === 'la' || h.section === 'ra');
export const weaponsFor = (h: Hardpoint, room: number = h.size) => WEAPON_IDS.filter((id) => fits(h, id) && WEAPONS[id].size <= room);

const cells = (list: readonly WeaponId[]) => list.reduce((n, id) => n + WEAPONS[id].size, 0);
/** Cells that a weapon at this place may take: its own and the free ones */
export const roomAt = (h: Hardpoint, weapons: Loadout['weapons'], at: string): number => h.size - cells(inside(weapons, h.id)) + (weapons[at] ? WEAPONS[weapons[at]].size : 0);

/** The loadout with another weapon at a place of a hardpoint, or without the one that is there. The buttons follow. */
export function install(l: Loadout, at: string, id: WeaponId | null): Loadout {
  const slot = slotOf(at);
  const places = placesOf(slot);
  const old = l.weapons[at] ?? null;
  const list = inside(l.weapons, slot);
  const i = places.filter((p) => l.weapons[p]).indexOf(at);
  if (i < 0) list.push(...(id ? [id] : []));
  else list.splice(i, 1, ...(id ? [id] : []));
  const weapons = { ...l.weapons, [slot]: null };
  for (const p of places.slice(1)) delete weapons[p];
  list.forEach((x, n) => (weapons[places[n]!] = x));
  const first = (x: WeaponId | null) => (x ? (places.find((p) => weapons[p] === x) ?? null) : null);
  const sets = structuredClone(l.sets);
  for (const s of sets) {
    for (const g of GROUPS) {
      if (!s[g] || slotOf(s[g]) !== slot) continue;
      const was = l.weapons[s[g]] ?? null;
      // A changed weapon hands its button on to the new one.
      s[g] = first(was) ?? (was === old ? first(id) : null);
    }
  }
  tidy(sets, weapons);
  const gun = first(id);
  if (id && gun && !sets.some((s) => GROUPS.some((g) => s[g] === gun))) place(sets, gun, id);
  return { ...l, weapons, sets };
}

/** Width of a gun for each of its cells when several of them share a hardpoint, and height of a launcher */
export const LANE = 0.36;
export const BAND = 0.42;
/** Launchers stand on the shoulder: the more of them, the taller their box. */
export const floorOf = (h: Hardpoint): number => h.at.y - h.size * 0.25;

/** Every weapon in a hardpoint and where it is attached: guns side by side, launchers on top of each other. Guns together are in its middle. */
export function fitted(h: Hardpoint, weapons: Loadout['weapons']): { place: string; id: WeaponId; at: Vec3 }[] {
  const list = placesOf(h.id).flatMap((p) => (weapons[p] ? [{ place: p, id: weapons[p] }] : []));
  if (list.length === 1 && h.type !== 'missile') return [{ ...list[0]!, at: h.at }];
  // From the upper end or from the left, in cells
  let from = -cells(list.map((w) => w.id)) / 2;
  return list.map((w) => {
    const middle = from + WEAPONS[w.id].size / 2;
    from += WEAPONS[w.id].size;
    return { ...w, at: h.type === 'missile' ? { ...h.at, y: floorOf(h) + (cells(list.map((o) => o.id)) / 2 - middle) * BAND } : { ...h.at, x: h.at.x + middle * LANE } };
  });
}

/** What fires as one: a weapon, or all of the same kind in one hardpoint */
export function batteries(h: Hardpoint, weapons: Loadout['weapons']): { place: string; id: WeaponId; barrels: Vec3[] }[] {
  const all = fitted(h, weapons);
  return all.filter((w) => lead(weapons, w.place) === w.place).map(({ place: p, id }) => ({ place: p, id, barrels: all.filter((w) => w.id === id).map((w) => w.at) }));
}

type Preset = Omit<Loadout, 'sets' | 'paint'>;
const PRESETS: Record<ChassisId, Preset> = {
  lelek: { chassis: 'lelek', engine: 1, armor: 2, sinks: 0, jets: 0, modules: [], tools: ['strike', 'mines', 'cloak'], weapons: { ra1: 'rifle', la1: null, ct1: 'laserS' } },
  rys: { chassis: 'rys', engine: 2, armor: 5.5, sinks: 1, jets: 3, modules: [], tools: ['strike', 'mines'], weapons: { ra1: 'laserM', la1: 'laserM', ct1: null, rt1: 'rockets6' } },
  sakal: { chassis: 'sakal', engine: 2, armor: 9, sinks: 2, jets: 3, modules: [], tools: ['strike', 'mines'], weapons: { ra1: 'gunH', ra2: 'laserM', la1: 'laserL', la2: null, lt1: null, rt1: 'rockets6' } },
  kondor: { chassis: 'kondor', engine: 2, armor: 12.5, sinks: 2, jets: 2, modules: [], tools: ['strike', 'mines'], weapons: { ra1: 'laserL', ra2: null, la1: 'laserL', la2: null, rt1: 'guided10', lt1: 'rockets6', ct1: 'laserM' } },
  kolos: { chassis: 'kolos', engine: 2, armor: 17.5, sinks: 4, jets: 0, modules: [], tools: ['strike', 'mines'], weapons: { ra1: 'cannonH', ra2: 'laserM', la1: 'plasma', la2: 'laserM', rt1: null, lt1: 'guided10', rt2: null, ct1: null } },
};

export function defaultLoadout(chassis: ChassisId): Loadout {
  const preset = structuredClone(PRESETS[chassis]);
  return { ...preset, sets: defaultSets(preset.weapons), paint: 0 };
}

/** Viliam's Condor, which the player starts with. The preset stays as it is, because enemies and the performance test use it. */
const PLAYER_CONDOR: Omit<Loadout, 'paint'> = {
  chassis: 'kondor', engine: 2, armor: 12.5, sinks: 2, jets: 2, modules: [], tools: ['strike', 'mines'],
  weapons: { ra1: 'pulse', ra2: 'gun', la1: 'laserL', la2: 'gun', rt1: 'rockets6', lt1: 'rockets6', ct1: 'flame' },
  sets: [{ 1: 'ra2', 2: 'la2', 3: 'ct1', 4: 'lt1' }, { 1: 'la1', 2: 'lt1', 3: 'rt1', 4: 'ra1' }],
};

/** What a mech of the player carries until they change it */
export const playerLoadout = (chassis: ChassisId): Loadout =>
  chassis === 'kondor' ? { ...structuredClone(PLAYER_CONDOR), paint: 0 } : defaultLoadout(chassis);

/** Whether two loadouts of the same mech carry the same, whatever their paint */
export function sameKit(a: Loadout, b: Loadout): boolean {
  const kit = (l: Loadout) => JSON.stringify([
    l.engine, l.armor, l.sinks, l.jets, l.modules, l.tools, l.sets.map((s) => GROUPS.map((g) => s[g])), CHASSIS[l.chassis].hardpoints.map((h) => inside(l.weapons, h.id)),
  ]);
  return a.chassis === b.chassis && kit(a) === kit(b);
}

/** Loadouts from before the tool wheel: devices were modules, and every mech had an air strike and mines. */
export function modernize(l: Loadout): void {
  if (Array.isArray(l.tools)) return;
  const devices = (l.modules as string[]).filter(isDevice);
  l.modules = l.modules.filter((m) => !isDevice(m));
  l.tools = ['strike', 'mines', ...devices.slice(0, 1)];
}

/** Problems that keep a mech in the hangar. */
export function problems(l: Loadout): string[] {
  const c = CHASSIS[l.chassis];
  const list: string[] = [];
  if (freeTons(l) < 0) list.push(t('Overweight by {0} t', -freeTons(l)));
  if (!Object.values(l.weapons).some(Boolean)) list.push('No weapons');
  if (l.armor > c.maxArmor || l.jets > c.maxJets || l.modules.length > c.moduleSlots || l.modules.some((m) => !(m in MODULES)) 
    || l.tools.length > c.toolSlots || l.tools.some((x, i) => !(x in GEAR) || l.tools.indexOf(x) !== i)) list.push('Invalid loadout');
  for (const h of c.hardpoints) {
    const here = inside(l.weapons, h.id);
    if (here.some((id) => !fits(h, id)) || cells(here) > h.size) list.push('Invalid loadout');
  }
  return list;
}

export interface MechStats {
  speed: number;
  heatCap: number;
  cooling: number;
  /** Seconds of jump jet thrust. */
  jetTime: number;
  jetThrust: number;
  /** Damage and heat per second when every weapon fires without pause. */
  dps: number;
  hps: number;
}

export function mechStats(l: Loadout): MechStats {
  const c = CHASSIS[l.chassis];
  const sinks = BASE_SINKS + l.sinks;
  let dps = 0;
  let hps = 0;
  for (const id of Object.values(l.weapons)) {
    if (!id) continue;
    const w = WEAPONS[id];
    const cycle = w.cooldown + (w.salvo - 1) * w.interval;
    dps += (w.damage * w.salvo) / cycle;
    hps += w.heat / cycle;
  }
  return {
    speed: engineSpeed(c, l.engine), heatCap: 34 + sinks * 1.6, cooling: sinks * 0.42,
    jetTime: l.jets > 0 ? 1.6 + l.jets * 0.7 : 0, jetThrust: l.jets > 0 ? 19 + l.jets * 1.2 : 0, dps, hps,
  };
}
