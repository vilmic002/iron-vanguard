import { SPECIALS, SUPPORT, SUPPORT_CHARGES, type SupportId } from './abilities';
import type { Battle } from './battle';
import { CLOAK_START, DEVICES, type DeviceId } from './loadout';
import { AMMO, loads } from './ammo';
import { HOOK } from './hook';
import type { Unit } from './unit';

/** What the player chooses on the tool wheel and uses with one button. */
export type ToolId = 'sneak' | 'lamp' | 'hook' | 'ammo' | SupportId | DeviceId;

const short = (name: string, text: string) => ({ name, text });
/** Name and a few words for the wheel */
export const TOOLS: Record<ToolId, { name: string; text: string }> = {
  sneak: short('SNEAK', 'Crouch behind cover. Slow steps are quiet anyway'),
  lamp: short('HEADLIGHT', 'On and off. Guards see you from farther away'),
  hook: short('CABLE', 'Climb, drag blocks, pull enemies and towers down'),
  ammo: short('AMMUNITION', 'Next kind for cannons, rockets and mortars'),
  strike: SUPPORT.strike, mines: SUPPORT.mines, shells: SUPPORT.shells,
  shield: short('ENERGY SHIELD', 'Absorbs 45 damage for up to 7 s'),
  cloak: short('CLOAK', 'Almost invisible, again to switch it off'),
  repair: short('REPAIR DRONES', 'Restore up to 60 armor in 12 s'),
  emp: short('SHOCK PULSE', 'Shuts down every enemy within 95 m'),
  decoy: short('DECOY', 'Thrown where you aim, its noise calls guards'),
  smoke: short('SMOKE LAUNCHER', 'A cloud that nobody sees through'),
};

export const isSupport = (id: ToolId): id is SupportId => id in SUPPORT;

/** Everything on the wheel of a mech, in the order in which it lies there. */
export const toolsOf = ({ chassis, loadout, mounts }: Unit): ToolId[] => ['sneak', 'lamp', 'hook', ...(mounts.some((m) => loads(m.spec)) ? ['ammo' as const] : []), ...(loadout?.tools ?? []), ...(chassis.id === 'kondor' ? ['shells' as const] : [])];
export const supportsOf = (u: Unit): SupportId[] => toolsOf(u).filter(isSupport);

/** What has a button of its own for good; everything else goes where the player puts it. */
export const FIXED: Partial<Record<ToolId, string>> = { hook: 'HOLD ↓', shells: 'HOLD →' };

/** The two buttons that the player gives to tools: a tap on D-pad down, and Y while it is held */
export interface Slots { down: ToolId; y: ToolId | null }
export type Slot = keyof Slots;

/** Sneaking below, and the first equipment on Y; without any the first support */
export function usualSlots(u: Unit): Slots {
  const free = toolsOf(u).filter((id) => !(id in FIXED));
  return { down: 'sneak', y: free.find((id) => id in DEVICES) ?? free.find(isSupport) ?? free.find((id) => id !== 'sneak') ?? null };
}

/** Slots from a save, as far as the mech still carries those tools */
export function slotsOf(u: Unit, saved?: Partial<Slots>): Slots {
  const usual = usualSlots(u);
  const has = (id: ToolId | null | undefined): id is ToolId => !!id && !(id in FIXED) && toolsOf(u).includes(id);
  const down = has(saved?.down) ? saved.down : usual.down;
  const y = has(saved?.y) ? saved.y : usual.y;
  return { down, y: y !== down ? y : usual.y !== down ? usual.y : usual.down };
}

/** Put a tool on a button. What was there goes to the button that it leaves, so nothing is on both. Null when the tool has a button of its own. */
export function assign(slots: Slots, id: ToolId, to: Slot): Slots | null {
  if (id in FIXED) return null;
  const other = to === 'down' ? 'y' : 'down';
  const next = { ...slots, [to]: id };
  if (slots[other] === id) Object.assign(next, { [other]: slots[to] ?? 'sneak' });
  return next;
}

export interface ToolState {
  state: 'ready' | 'on' | 'waiting';
  /** How far it is charged, or how much of its working time is left, 0..1 */
  level: number;
  /** For the display: uses or seconds left */
  text: string;
}

export function toolState(b: Battle, id: ToolId): ToolState {
  const { player: u, kit } = b;
  if (id === 'sneak' || id === 'lamp') return (id === 'sneak' ? u.silent : u.lamp) ? { state: 'on', level: 1, text: 'ON' } : { state: 'ready', level: 1, text: 'READY' };
  if (id === 'hook') {
    const { work, charge } = b.hook;
    return work ? { state: 'on', level: 1, text: 'LET GO' } : { state: charge < 1 ? 'waiting' : 'ready', level: charge, text: charge < 1 ? `${Math.ceil((1 - charge) * HOOK.reload)} s` : 'READY' };
  }
  if (id === 'ammo') return { state: 'ready', level: 1, text: AMMO[b.ammo].name };
  if (id === 'shells') {
    const { reload } = SPECIALS.kondor;
    return kit.special === 1 ? { state: 'ready', level: 1, text: '1×' } : { state: 'waiting', level: kit.special, text: `${Math.ceil((1 - kit.special) * reload)} s` };
  }
  if (isSupport(id)) {
    const { reload } = SUPPORT_CHARGES;
    return kit.support ? { state: 'ready', level: 1, text: `${kit.support}×` } : { state: 'waiting', level: kit.supportTimer / reload, text: `${Math.ceil(reload - kit.supportTimer)} s` };
  }
  const { time, reload } = DEVICES[id];
  const { active, charge } = u.devices[id] ?? { active: 0, charge: 0 };
  const on = active > 0;
  const level = on ? active / time : charge;
  const state = on ? 'on' : charge < (id === 'cloak' ? CLOAK_START : 1) ? 'waiting' : 'ready';
  if (level === 1 && !on) return { state, level, text: 'READY' };
  return { state, level, text: id === 'cloak' ? `${Math.round(level * 100)} %` : `${Math.ceil(on ? active : (1 - charge) * reload)} s` };
}
