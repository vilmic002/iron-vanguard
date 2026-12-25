import type { Battle } from './battle';
import type { Vec2 } from './vec';
import { SECTIONS } from './chassis';
import { alive } from './unit';

/**
 * Where a lost mission can go on. The mission is set up anew, and then everything that had been destroyed, killed or finished is gone again:
 * units, squads and buildings of a mission are always created in the same order, so their numbers are enough.
 */
export interface Checkpoint extends Vec2 {
  /** Stage in which it was taken, from 0 */
  stage: number;
  y: number;
  heading: number;
  time: number;
  alarms: number;
  /** Armor and core of each part of the mech, as shares */
  parts: Record<string, readonly [armor: number, core: number]>;
  /** What lives, and what lies in ruins */
  units: number[];
  squads: boolean[][];
  ruins: number[];
  sites: string[];
  /** Consoles of repair bays that have not been used */
  bays: number[];
  bonus: Record<string, 'active' | 'done' | 'failed'>;
  support: number;
  flares: number;
  plates: number;
}
/** Nobody starts again with less armor than this on the parts that are left. */
const LEAST = 0.6;

export function takeCheckpoint(b: Battle, stage: number): Checkpoint {
  const { mech, sections } = b.player;
  return {
    stage, x: mech.x, y: mech.y, z: mech.z, heading: mech.heading, time: b.time, alarms: b.alarms,
    parts: Object.fromEntries(SECTIONS.map((id) => [id, [sections[id]!.armor / sections[id]!.maxArmor, sections[id]!.core / sections[id]!.maxCore]] as const)),
    units: b.units.filter((u) => alive(u)).map((u) => u.id), squads: b.infantry.squads.map((s) => s.soldiers.map((p) => p.down !== null)),
    ruins: b.arena.buildings.filter((x) => x.dead).map((x) => x.id), sites: b.sites.filter((s) => s.done).map((s) => s.id),
    bays: b.panels.filter((p) => p.door === 'service').map((p) => p.console.id),
    bonus: Object.fromEntries(b.objectives.filter((o) => o.bonus).map((o) => [o.id, o.state])),
    support: b.kit.support, flares: b.kit.flares, plates: b.crew?.plates ?? 0,
  };
}

/** Bring a battle that has just been set up to that point. The script of the mission does the rest. */
export function applyCheckpoint(b: Battle, c: Checkpoint): void {
  const living = new Set(c.units);
  for (const u of b.units) if (!u.player && u.team === 1 && !living.has(u.id)) u.deadFor = 999;
  b.units = b.units.filter((u) => alive(u));
  b.infantry.squads.forEach((s, i) => s.soldiers.forEach((p, k) => {
    if (s.team === 1 && (c.squads[i]?.[k] ?? true)) p.down = 999;
  }));
  for (const x of b.arena.buildings) if (c.ruins.includes(x.id)) Object.assign(x, { dead: true, hp: 0 });
  b.arena.invalidatePaths();
  for (const s of b.sites) if (c.sites.includes(s.id)) Object.assign(s, { done: true, worked: s.time });
  for (const id of SECTIONS) {
    const [s, [armor, core]] = [b.player.sections[id]!, c.parts[id]!];
    s.core = s.maxCore * core;
    s.armor = core > 0 ? s.maxArmor * Math.max(LEAST, armor) : 0;
  }
  b.player.mech.y = b.arena.ground(c.x, c.z, c.y + 1);
  b.time = c.time;
  b.alarms = c.alarms;
  Object.assign(b.kit, { support: c.support, flares: c.flares });
  if (b.crew) b.crew.plates = c.plates;
}
