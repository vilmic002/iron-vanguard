import { t } from '../i18n';
import { Btn } from '../input/gamepad';
import { usesRightBumper } from '../input/layout';

/** Label beside the picture: buttons, action on a tap, action while held. */
type Label = readonly [y: number, key: string, tap: string, hold: string, wireX: number, wireY: number];

const LEFT: Label[] = [
  [16, 'LT', 'weapon group 2', '', 306, 42], [44, 'LB', 'weapon group 4', '', 306, 66], [76, 'Left stick', 'walk and turn the legs', '', 312, 118],
  [106, 'L3', 'sniper mode 4× / 8×', 'hold: cruise control', 312, 128], [134, 'D-pad ↑', 'mark a target', 'hold: scan', 354, 150], [156, 'D-pad ←', 'wingman: next order', '', 338, 167],
  [178, 'D-pad ↓', 'sneak', 'hold: support', 354, 184], [200, 'D-pad →', 'flares', 'hold: special', 374, 171], [222, 'View', 'night vision / thermal', 'hold: map', 368, 104],
];
const RIGHT: Label[] = [
  [16, 'RT', 'weapon group 1', '', 494, 42], [44, 'RB', 'weapon group 3', '', 494, 66], [72, 'Y', 'cockpit / outside view', 'hold: equipment', 488, 96],
  [96, 'B', 'hold: flush coolant', '', 510, 117], [120, 'X', 'select target', 'hold: nearest enemy', 466, 118], [152, 'A', 'hold: jump jets', '', 488, 140],
  [178, 'Right stick', 'aim the torso', 'R3: centre / follow', 448, 172], [210, 'Menu', 'pause', '', 432, 104],
];

/** What differs when the right bumper is not used: tap and hold by button. */
const WITHOUT_RB: Record<string, readonly [string, string]> = {
  RB: ['not used', ''], LB: ['weapon group 3', ''], B: ['weapon group 4', ''], 'D-pad ←': ['wingman: next order', 'hold: coolant'],
};

function label([y, key, usual, usualHold, wx, wy]: Label, left: boolean, fired: Record<string, string>): string {
  const [action, hold] = (!usesRightBumper() && WITHOUT_RB[key]) || [usual, usualHold];
  const tap = fired[key] === undefined ? action : fired[key] ? `${t('fires')} ${fired[key]}` : 'no weapon';
  const x = left ? 232 : 568;
  const anchor = left ? 'end' : 'start';
  const name = `<tspan class="key">${t(key)}</tspan>`;
  const text = `${t(tap)}${hold ? `<tspan class="hold"> · ${t(hold)}</tspan>` : ''}`;
  return `<path class="wire" d="M${x + (left ? 6 : -6)} ${y + 4} L${wx} ${wy}"/><text x="${x}" y="${y + 8}" text-anchor="${anchor}">${left ? `${text}  ${name}` : `${name}  ${text}`}</text>`;
}

/** Drawing of a controller; `data-btn` marks the parts that light up, `fired` names the weapons on a button. */
export function controllerPicture(fired: Record<string, string>): string {
  const button = (b: number, x: number, y: number, r = 10) => `<circle data-btn="${b}" cx="${x}" cy="${y}" r="${r}"/>`;
  const letter = (name: string, x: number, y: number) => `<text x="${x}" y="${y + 4}" text-anchor="middle" style="pointer-events:none">${name}</text>`;
  return `<svg viewBox="-130 0 1060 246">${LEFT.map((l) => label(l, true, fired)).join('')}${RIGHT.map((l) => label(l, false, fired)).join('')}`
    + '<path class="shape" d="M300 74 Q400 62 500 74 Q540 80 552 150 Q564 218 534 226 Q512 230 488 198 Q476 188 400 188 Q324 188 312 198 Q288 230 266 226 Q236 218 248 150 Q260 80 300 74Z"/>'
    + `<rect data-btn="${Btn.LT}" x="286" y="30" width="44" height="22" rx="7"/><rect data-btn="${Btn.RT}" x="470" y="30" width="44" height="22" rx="7"/>`
    + `<rect data-btn="${Btn.LB}" x="278" y="58" width="62" height="13" rx="6"/><rect data-btn="${Btn.RB}" x="460" y="58" width="62" height="13" rx="6"/>`
    + `<g data-stick="0">${button(Btn.L3, 312, 118, 19)}</g><g data-stick="2">${button(Btn.R3, 442, 166, 19)}</g>`
    + `${button(Btn.Y, 488, 96)}${button(Btn.A, 488, 140)}${button(Btn.X, 466, 118)}${button(Btn.B, 510, 118)}${letter('Y', 488, 96)}${letter('A', 488, 140)}${letter('X', 466, 118)}${letter('B', 510, 118)}`
    + `<rect data-btn="${Btn.Up}" x="350" y="146" width="13" height="15"/><rect data-btn="${Btn.Down}" x="350" y="174" width="13" height="15"/><rect data-btn="${Btn.Left}" x="335" y="161" width="15" height="13"/><rect data-btn="${Btn.Right}" x="363" y="161" width="15" height="13"/>`
    + `${button(Btn.View, 372, 104, 7)}${button(Btn.Menu, 428, 104, 7)}</svg>`;
}
