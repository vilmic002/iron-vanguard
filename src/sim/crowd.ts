import type { Battle } from './battle';
import type { ChassisId, VehicleId } from './chassis';
import { SQUAD_SIZE } from './infantry';
import { defaultLoadout } from './loadout';
import type { Vec2 } from './vec';

/** A mixed force, about two mechs in five machines */
const MIX: readonly (ChassisId | VehicleId)[] = ['sakal', 'tank', 'rys', 'apc', 'tank', 'kondor', 'heli', 'scout', 'kolos', 'truck'];
const MECHS: readonly string[] = ['lelek', 'rys', 'sakal', 'kondor', 'kolos'];

/** So tough that hardly anybody falls between two repairs */
const TOUGH = 1e5;

/** For the performance test: replace everybody but the player with machines and soldiers of both sides that fight around a place. */
export function populate(b: Battle, at: Vec2, count: number, soldiers: number): void {
  b.units = b.units.filter((u) => u.player);
  b.infantry.squads = [];
  b.projectiles = [];
  // A larger crowd needs more room.
  const wide = 135 * Math.sqrt(Math.max(1, count / 80));
  const spot = (i: number, n: number): Vec2 => {
    const far = 45 + wide * Math.sqrt((i + 0.5) / n);
    return { x: at.x + Math.cos(i * 2.4) * far, z: at.z + Math.sin(i * 2.4) * far };
  };
  for (let i = 0; i < count; i++) {
    const kind = MIX[(i >> 1) % MIX.length]!;
    const team = (i % 2) as 0 | 1;
    if (MECHS.includes(kind)) b.addMech(team, defaultLoadout(kind as ChassisId), spot(i, count), { sight: 2000 });
    else b.addVehicle(team, kind as VehicleId, spot(i, count), { sight: 2000 });
  }
  for (const u of b.units) for (const s of Object.values(u.sections)) s.core = s.maxCore = TOUGH;
  const squads = Math.round(soldiers / SQUAD_SIZE);
  for (let i = 0; i < squads; i++) b.addSquad((i % 2) as 0 | 1, spot(i + 0.5, squads));
}

/** Repair everybody, so that the load stays the same however long they fight. */
export function sustain(b: Battle): void {
  for (const u of b.units) {
    for (const s of Object.values(u.sections)) {
      s.armor = s.maxArmor;
      s.core = s.maxCore;
    }
    u.heat = Math.min(u.heat, u.heatCap * 0.6);
  }
  for (const squad of b.infantry.squads) for (const p of squad.soldiers) if (p.down !== null && p.down > 3) p.down = null;
}
