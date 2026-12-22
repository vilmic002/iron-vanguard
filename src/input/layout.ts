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
/** Switches the weapon set on a tap and opens the weapon wheel while held. Without the right bumper Y does it. */
export const setButton = (): number => (rightBumper ? Btn.RB : Btn.Y);
export const setLabel = (): string => (rightBumper ? 'RB' : 'Y');

export const groupLabel = (group: Group): string => NAMES[group - 1]!;
/** The buttons as they lie on the controller, from left to right */
export const GROUP_ORDER: readonly Group[] = [2, 3, 1, 4];
