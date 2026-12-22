import type { Group } from '../sim/loadout';
import { Btn } from './gamepad';

const FULL = [Btn.RT, Btn.LT, Btn.RB, Btn.LB] as const;
/** For controllers whose right trigger does not work: B fires group 4 and coolant moves to a long press of D-pad left. */
const WITHOUT_RT = [Btn.RB, Btn.LT, Btn.LB, Btn.B] as const;
const NAMES: Record<number, string> = { [Btn.RT]: 'RT', [Btn.LT]: 'LT', [Btn.RB]: 'RB', [Btn.LB]: 'LB', [Btn.B]: 'B' };

let rightTrigger = false;
export function setRightTrigger(works: boolean): void {
  rightTrigger = works;
}
export const usesRightTrigger = () => rightTrigger;

/** Buttons of weapon groups 1 to 4 */
export const triggers = (): readonly number[] => (rightTrigger ? FULL : WITHOUT_RT);
export const groupLabel = (group: Group): string => NAMES[triggers()[group - 1]!]!;
