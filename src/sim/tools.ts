import { SPECIALS, SUPPORT, SUPPORT_CHARGES, type SupportId } from './abilities';
import type { Battle } from './battle';
import { CLOAK_START, DEVICES, MODULES, isDevice, type DeviceId } from './loadout';
import type { Unit } from './unit';

/** What the player chooses on the tool wheel and uses with one button. */
export type ToolId = 'sneak' | SupportId | DeviceId;

export const TOOLS: Record<ToolId, { name: string; text: string }> = {
  sneak: { name: 'SNEAK', text: 'Crouch and walk quietly, again to stand up' },
  strike: SUPPORT.strike, mines: SUPPORT.mines, shells: SUPPORT.shells,
  shield: { name: MODULES.shield.name, text: 'Absorbs 45 damage for up to 7 s' },
  cloak: { name: MODULES.cloak.name, text: 'Almost invisible, again to switch it off' },
  repair: { name: MODULES.repair.name, text: 'Restore up to 60 armor in 12 s' },
  emp: { name: MODULES.emp.name, text: 'Shuts down every enemy within 95 m' },
  smoke: { name: MODULES.smoke.name, text: 'A cloud that nobody sees through' },
};

export const isSupport = (id: ToolId): id is SupportId => id in SUPPORT;

/** Everything on the wheel of a mech, in the order in which it lies there. */
export function toolsOf(u: Unit): ToolId[] {
  return ['sneak', 'strike', 'mines', ...(u.chassis.id === 'kondor' ? ['shells' as const] : []), ...u.modules.filter(isDevice)];
}
export const supportsOf = (u: Unit): SupportId[] => toolsOf(u).filter(isSupport);

export interface ToolState {
  state: 'ready' | 'on' | 'waiting';
  /** How far it is charged, or how much of its working time is left, 0..1 */
  level: number;
  /** For the display: uses or seconds left */
  text: string;
}

export function toolState(b: Battle, id: ToolId): ToolState {
  const { player: u, kit } = b;
  if (id === 'sneak') return u.silent ? { state: 'on', level: 1, text: 'ON' } : { state: 'ready', level: 1, text: 'READY' };
  if (id === 'shells') {
    const { reload } = SPECIALS.kondor;
    return kit.special === 1 ? { state: 'ready', level: 1, text: '1×' } : { state: 'waiting', level: kit.special, text: `${Math.ceil((1 - kit.special) * reload)} s` };
  }
  if (isSupport(id)) {
    const { reload } = SUPPORT_CHARGES;
    return kit.support ? { state: 'ready', level: 1, text: `${kit.support}×` } : { state: 'waiting', level: kit.supportTimer / reload, text: `${Math.ceil(reload - kit.supportTimer)} s` };
  }
  const { time, reload } = DEVICES[id];
  const on = u.active > 0;
  const level = on ? u.active / time : u.charge;
  const state = on ? 'on' : u.charge < (id === 'cloak' ? CLOAK_START : 1) ? 'waiting' : 'ready';
  if (level === 1 && !on) return { state, level, text: 'READY' };
  return { state, level, text: id === 'cloak' ? `${Math.round(level * 100)} %` : `${Math.ceil(on ? u.active : (1 - u.charge) * reload)} s` };
}
