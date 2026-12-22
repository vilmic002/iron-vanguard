import type { Group } from '../sim/loadout';
import { Btn } from './gamepad';

const FULL = [Btn.RT, Btn.LT, Btn.RB, Btn.LB] as const;
/** For controllers whose right bumper does not work: LB fires group 3, B group 4, and coolant moves to a long press of D-pad left. */
const WITHOUT_RB = [Btn.RT, Btn.LT, Btn.LB, Btn.B] as const;
const NAMES: Record<number, string> = { [Btn.RT]: 'RT', [Btn.LT]: 'LT', [Btn.RB]: 'RB', [Btn.LB]: 'LB', [Btn.B]: 'B' };

let rightBumper = false;
export function setRightBumper(works: boolean): void {
  rightBumper = works;
}
export const usesRightBumper = () => rightBumper;

/** Buttons of weapon groups 1 to 4 */
export const triggers = (): readonly number[] => (rightBumper ? FULL : WITHOUT_RB);
export const groupLabel = (group: Group): string => NAMES[triggers()[group - 1]!]!;

/** Buttons for the previous and the next tab: always a matching pair. */
export const tabButtons = (): readonly [number, number] => (rightBumper ? [Btn.LB, Btn.RB] : [Btn.LT, Btn.RT]);
