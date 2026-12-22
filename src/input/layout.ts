import type { Group } from '../sim/loadout';
import { Btn } from './gamepad';

/** Buttons of weapon groups 1 to 5. A group never changes its button; the fifth exists only where the right bumper is in use. */
export const TRIGGERS = [Btn.RT, Btn.LT, Btn.LB, Btn.B, Btn.RB] as const;
const NAMES = ['RT', 'LT', 'LB', 'B', 'RB'] as const;

let rightBumper = false;
export function setRightBumper(works: boolean): void {
  rightBumper = works;
}
export const usesRightBumper = () => rightBumper;

export const groupLabel = (group: Group): string => NAMES[group - 1]!;
/** The groups as their buttons lie on the controller, from left to right */
export const groupOrder = (): readonly Group[] => (rightBumper ? [2, 3, 1, 5, 4] : [2, 3, 1, 4]);
