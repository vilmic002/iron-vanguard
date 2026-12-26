import type { Group } from '../sim/sets';
import { Btn } from './gamepad';

/** Buttons that fire, in the order of the groups 1 to 4 */
export const TRIGGERS = [Btn.RT, Btn.LT, Btn.LB, Btn.B] as const;
const NAMES = ['RT', 'LT', 'LB', 'B'] as const;

let rightBumper = false;
export function setRightBumper(works: boolean): void {
  rightBumper = works;
}
export const usesRightBumper = () => rightBumper;
/** Switches the weapon set on a tap and opens the tool wheel while held. Without the right bumper Y does it. */
export const setButton = (): number => (rightBumper ? Btn.RB : Btn.Y);
export const setLabel = (): string => (rightBumper ? 'RB' : 'Y');

/** Controllers that can be chosen in Settings. Both send the same button numbers; names, picture and touchpad differ. */
export const PADS = ['Xbox', 'PS5 Edge'] as const;
let edge = false;
export function setPad(index: number): void {
  edge = index === 1;
}
export const usesEdge = () => edge;

const SONY: Record<string, string> = { LB: 'L1', RB: 'R1', LT: 'L2', RT: 'R2', A: '✕', B: '○', X: '□', Y: '△', View: 'Create', VIEW: 'CREATE', Menu: 'Options', MENU: 'OPTIONS' };
/** A and View are ordinary words as well, so they count only where a sentence means the button. */
const NAMED = /\b(?:LB|RB|LT|RT|[BXY])\b|^(?:A|View|Menu|VIEW|MENU)$|^VIEW(?= CAMERA)|^A(?=: | \/ )|(?<=[Pp]ress )A\b|\bA(?= (?:buys|uses) )|(?<=\()View(?=\))|(?<=Hold )View\b|\bView(?= or B\b)/g;
/** The game is written with the names of an Xbox controller; this puts in those of the chosen one. */
export const buttonNames = (text: string): string => (edge ? text.replace(NAMED, (name) => SONY[name]!) : text);

export const groupLabel = (group: Group): string => NAMES[group - 1]!;
/** The buttons as they lie on the controller, from left to right */
export const GROUP_ORDER: readonly Group[] = [2, 3, 1, 4];
