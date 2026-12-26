import { t } from '../i18n';
import { Btn } from '../input/gamepad';
import { usesEdge, usesRightBumper } from '../input/layout';

/** Label beside the picture: buttons, action on a tap, action while held. */
type Label = readonly [y: number, key: string, tap: string, hold: string, wireX: number, wireY: number];

const LEFT: Label[] = [
  [16, 'LT', 'no weapon', '', 306, 42], [44, 'LB', 'no weapon', '', 306, 66], [76, 'Left stick', 'walk and turn the legs', '', 312, 118],
  [106, 'L3', 'sniper mode 4× / 8×', 'hold: cruise control', 312, 128], [134, 'D-pad ↑', 'mark a target', 'hold: scan', 354, 150], [156, 'D-pad ←', 'command your units', 'hold: coolant', 338, 167],
  [178, 'D-pad ↓', 'use the chosen tool', 'hold: support', 354, 184], [200, 'D-pad →', 'flares', 'hold: special', 374, 171], [222, 'View', 'night vision / thermal', 'hold: map', 368, 104],
];
const RIGHT: Label[] = [
  [16, 'RT', 'no weapon', '', 494, 42], [44, 'RB', 'other weapon set', 'hold: tool wheel', 494, 66], [72, 'Y', 'cockpit / outside view', 'hold: equipment', 488, 96],
  [96, 'B', 'no weapon', '', 510, 117], [120, 'X', 'select target', 'hold: enemy, building', 466, 118], [152, 'A', 'light mechs: jump', 'hold: jump jets', 488, 140],
  [178, 'Right stick', 'aim the torso', 'R3: centre / follow', 448, 172], [210, 'Menu', 'pause', '', 432, 104],
];

/** Where the labels and wires of a DualSense Edge go: its left stick and D-pad have changed places. */
const EDGE: Record<string, readonly [y: number, wireX: number, wireY: number]> = {
  LT: [16, 306, 42], LB: [42, 306, 66], View: [68, 341, 88], 'D-pad ↑': [94, 312, 104], 'D-pad ←': [118, 298, 118], 'D-pad →': [142, 326, 122], 'D-pad ↓': [166, 312, 132], 'Left stick': [192, 336, 172], L3: [218, 348, 180],
  RT: [16, 494, 42], RB: [42, 494, 66], Menu: [68, 459, 88], Y: [94, 488, 96], B: [118, 510, 118], X: [142, 466, 118], A: [166, 488, 140], 'Right stick': [192, 464, 172], Touchpad: [218, 420, 108],
};
const TOUCHPAD: Label = [218, 'Touchpad', 'map', '', 0, 0];

function label([y, key, usual, hold, wx, wy]: Label, left: boolean, fired: Record<string, string>): string {
  if (!usesRightBumper()) {
    // Y takes over the weapon sets; its own functions move onto the wheel.
    if (key === 'RB') [usual, hold] = ['not used', ''];
    if (key === 'Y') [usual, hold] = ['other weapon set', 'hold: tool wheel'];
  }
  const tap = fired[key] === undefined ? usual : fired[key] ? `${t('fires')} ${fired[key]}` : 'no weapon';
  const x = left ? 232 : 568;
  const anchor = left ? 'end' : 'start';
  const name = `<tspan class="key">${t(key)}</tspan>`;
  const text = `${t(tap)}${hold ? `<tspan class="hold"> · ${t(hold)}</tspan>` : ''}`;
  return `<path class="wire" d="M${x + (left ? 6 : -6)} ${y + 4} L${wx} ${wy}"/><text x="${x}" y="${y + 8}" text-anchor="${anchor}">${left ? `${text}  ${name}` : `${name}  ${text}`}</text>`;
}

const button = (b: number, x: number, y: number, r = 10) => `<circle data-btn="${b}" cx="${x}" cy="${y}" r="${r}"/>`;
const letter = (name: string, x: number, y: number) => `<text x="${x}" y="${y + 4}" text-anchor="middle" style="pointer-events:none">${name}</text>`;

/** The same for a DualSense Edge. The browser does not see its back buttons, so the picture says how they get a function. */
function edgePicture(fired: Record<string, string>): string {
  const labels = (list: readonly Label[], left: boolean) => list.map((l) => {
    const [y, wx, wy] = EDGE[l[1]]!;
    return label([y, l[1], l[2], l[3], wx, wy], left, fired);
  }).join('');
  const block = (b: number, x: number, y: number, w: number, h: number, r = 0) => `<rect data-btn="${b}" x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}"/>`;
  return `<svg viewBox="-22 6 844 256">${labels(LEFT, true)}${labels([...RIGHT, TOUCHPAD], false)}`
    + '<path class="shape" d="M296 76 Q400 66 504 76 Q540 82 552 150 Q564 220 534 228 Q514 230 492 200 Q480 194 400 194 Q320 194 308 200 Q286 230 266 228 Q236 220 248 150 Q260 82 296 76Z"/>'
    + block(Btn.LT, 286, 30, 44, 22, 7) + block(Btn.RT, 470, 30, 44, 22, 7) + block(Btn.LB, 278, 58, 62, 13, 6) + block(Btn.RB, 460, 58, 62, 13, 6)
    + block(Btn.Pad, 352, 80, 96, 48, 7) + block(Btn.View, 338, 82, 7, 15, 3.5) + block(Btn.Menu, 455, 82, 7, 15, 3.5)
    + block(Btn.Up, 305.5, 96, 13, 15) + block(Btn.Down, 305.5, 124, 13, 15) + block(Btn.Left, 290, 111, 15, 13) + block(Btn.Right, 319, 111, 15, 13)
    + `<g data-stick="0">${button(Btn.L3, 354, 164, 19)}</g><g data-stick="2">${button(Btn.R3, 446, 164, 19)}</g>`
    + ([[Btn.Y, 'Y', 488, 96], [Btn.A, 'A', 488, 140], [Btn.X, 'X', 466, 118], [Btn.B, 'B', 510, 118]] as const).map(([b, name, x, y]) => button(b, x, y) + letter(t(name), x, y)).join('')
    + `<text x="400" y="254" text-anchor="middle">${t('Back buttons do what your controller profile gives them. For example ✕ on the left and ○ on the right.')}</text></svg>`;
}

/** Drawing of a controller; `data-btn` marks the parts that light up, `fired` names the weapons on a button. */
export function controllerPicture(fired: Record<string, string>): string {
  if (usesEdge()) return edgePicture(fired);
  return `<svg viewBox="-22 6 844 234">${LEFT.map((l) => label(l, true, fired)).join('')}${RIGHT.map((l) => label(l, false, fired)).join('')}`
    + '<path class="shape" d="M300 74 Q400 62 500 74 Q540 80 552 150 Q564 218 534 226 Q512 230 488 198 Q476 188 400 188 Q324 188 312 198 Q288 230 266 226 Q236 218 248 150 Q260 80 300 74Z"/>'
    + `<rect data-btn="${Btn.LT}" x="286" y="30" width="44" height="22" rx="7"/><rect data-btn="${Btn.RT}" x="470" y="30" width="44" height="22" rx="7"/>`
    + `<rect data-btn="${Btn.LB}" x="278" y="58" width="62" height="13" rx="6"/><rect data-btn="${Btn.RB}" x="460" y="58" width="62" height="13" rx="6"/>`
    + `<g data-stick="0">${button(Btn.L3, 312, 118, 19)}</g><g data-stick="2">${button(Btn.R3, 442, 166, 19)}</g>`
    + `${button(Btn.Y, 488, 96)}${button(Btn.A, 488, 140)}${button(Btn.X, 466, 118)}${button(Btn.B, 510, 118)}${letter('Y', 488, 96)}${letter('A', 488, 140)}${letter('X', 466, 118)}${letter('B', 510, 118)}`
    + `<rect data-btn="${Btn.Up}" x="350" y="146" width="13" height="15"/><rect data-btn="${Btn.Down}" x="350" y="174" width="13" height="15"/><rect data-btn="${Btn.Left}" x="335" y="161" width="15" height="13"/><rect data-btn="${Btn.Right}" x="363" y="161" width="15" height="13"/>`
    + `${button(Btn.View, 372, 104, 7)}${button(Btn.Menu, 428, 104, 7)}</svg>`;
}
