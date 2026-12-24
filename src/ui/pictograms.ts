import { WEAPONS, type WeaponId } from '../sim/weapons';

/** One cell of a slot, in units of the drawing. A weapon of size 2 or 3 takes as many cells below each other. */
const [W, H] = [76, 34];

const wave = (y: number, from = 15, to = 69, thick = 4) => {
  const n = Math.round((to - from) / 9);
  return `<path d="M${from} ${y}${Array.from({ length: n }, (_, i) => `l${((to - from) / n).toFixed(1)} ${i % 2 ? 4.5 : -4.5}`).join('')}" class="stroke" stroke-width="${thick}"/>`;
};
const bullet = (x: number, y: number, l: number, h: number) =>
  `<path d="M${x} ${y - h / 2}h${l * 0.2}v${h}h${-l * 0.2}zM${x + l * 0.27} ${y - h / 2}h${l * 0.38}q${l * 0.28} ${h * 0.08} ${l * 0.35} ${h / 2}q${-l * 0.07} ${h * 0.42} ${-l * 0.35} ${h / 2}h${-l * 0.38}z"/>`;
/** Flies to the right unless it is turned; `s` is half of its length. */
const missile = (x: number, y: number, s: number, turn = 0) =>
  `<path transform="translate(${x} ${y}) rotate(${turn}) scale(${s / 10})" d="M-10 -4.5l4.5 0 2.5 2.7h8.5q3 .3 5 1.8q-2 1.5 -5 1.8h-8.5l-2.5 2.7h-4.5l2 -4.5z"/>`;
const line = (d: string, thick = 2.5) => `<path d="${d}" class="stroke" stroke-width="${thick}"/>`;
const dot = (x: number, y: number, r: number) => `<circle cx="${x}" cy="${y}" r="${r}"/>`;
const ring = (x: number, y: number, r: number, thick = 2.5) => `<circle cx="${x}" cy="${y}" r="${r}" class="stroke" stroke-width="${thick}"/>`;
const flame = (x: number, y: number, s: number) => `<path transform="translate(${x} ${y}) scale(${s})" d="M0 -10c1 4 6 6 6 12a6 6 0 0 1 -12 0c0 -3 2 -4 2.5 -7c1.5 1 2 2 2.2 3c1.2 -2 1.6 -5 1.3 -8z"/>`;
/** Points around a circle, every second one closer to its middle */
const star = (x: number, y: number, n: number, a: number, b: number) =>
  Array.from({ length: n * 2 }, (_, i) => `${(x + Math.sin((i * Math.PI) / n) * (i % 2 ? b : a)).toFixed(1)},${(y - Math.cos((i * Math.PI) / n) * (i % 2 ? b : a)).toFixed(1)}`).join(' ');

/** Flat signs of the weapons, drawn for a block of as many cells as the weapon has. The name stands in the lowest line. */
const SIGNS: Record<WeaponId, string> = {
  laserS: wave(13, 26, 69),
  laserM: wave(9, 26, 69, 3.4) + wave(17, 26, 69, 3.4),
  laserL: wave(20) + wave(30) + wave(40),
  pulse: [20, 30, 40].map((y) => wave(y, 13, 29) + wave(y, 34, 50) + wave(y, 55, 71)).join(''),
  flame: line('M27 12h7', 4) + flame(43, 12, 0.62) + flame(53, 11.5, 0.8) + flame(64, 12, 0.62),
  beam: '<path d="M10 27h44v7h-44z"/>' + `<polygon points="${star(58, 30.5, 8, 14, 5)}"/>`,
  laserR: ring(30, 34, 18, 2.6) + [0, 60, 120, 180, 240, 300].map((a) => dot(30 + Math.cos((a * Math.PI) / 180) * 10.5, 34 + Math.sin((a * Math.PI) / 180) * 10.5, 4)).join('') + [22, 34, 46].map((y) => line(`M54 ${y}h19`, 3)).join(''),
  prism: line('M8 50h12', 3) + '<path d="M18 66L31 34L44 66z" class="stroke" stroke-width="3"/>' + [-24, -16, -8, 0, 8, 16, 24].map((a) => line(`M40 ${50 + a * 0.15}L70 ${50 + a}`, 2)).join(''),
  saber: '<path d="M27 42L64 9l6 -3 -2 7 -36 34z"/>' + line('M22 36l14 15', 3.5) + line('M27 45l-10 9', 5),
  plasma: dot(52, 44, 11) + ring(52, 44, 17, 2) + line('M34 34L22 40l5 3L9 48M36 52L25 57l4 3 -14 6', 3),
  arc: '<path d="M10 24L34 14l-4 9 18 -5 -5 9 27 -3 -24 12 3 -7 -20 6 5 -9z"/>' + line('M30 34l8 6 -2 4 14 6M52 32l6 8 10 3', 2),
  cryo: [0, 60, 120].map((a) => `<g transform="rotate(${a} 42 29)">${line('M42 9v40M37 13l5 5 5 -5M37 45l5 -5 5 5', 2.6)}</g>`).join(''),
  vortex: line('M42 48c0 -4 6 -4 6 1c0 7 -13 8 -14 -1c-1 -12 18 -15 22 -2c4 14 -14 24 -26 14c-13 -12 -4 -34 16 -32c14 2 22 12 21 24', 3.6),
  pulsar: dot(16, 30, 4.5) + [12, 22, 32, 42].map((r, i) => line(`M${16 + r * 0.8} ${30 - r * 0.6}A${r} ${r} 0 0 1 ${16 + r * 0.8} ${30 + r * 0.6}`, 2.4 + i * 0.5)).join(''),
  gun: [20, 37, 54].map((x) => bullet(x + 4, 12, 14, 6.5)).join(''),
  gunH: [20, 36].flatMap((y) => [12, 32, 52].map((x) => bullet(x, y, 18, 9))).join(''),
  cannonL: bullet(17, 20, 50, 13) + bullet(17, 38, 50, 13),
  cannonH: bullet(8, 48, 62, 30),
  scatter: line('M10 30h8', 8) + [[28, 30], [38, 23], [38, 37], [48, 17], [48, 30], [48, 43], [60, 12], [60, 24], [60, 36], [60, 48]].map(([x, y]) => dot(x!, y!, 2.7)).join(''),
  gauss: [18, 34, 50].map((x) => line(`M${x} 26v11M${x} 59v11M${x - 5} 26h10M${x - 5} 70h10`, 3.5)).join('') + '<path d="M8 43h48l14 5 -14 5h-48z"/>',
  rifle: '<path d="M8 25h34v11h-34z"/>' + [16, 24, 32].map((x) => `<path d="M${x} 25h2v11h-2z" fill="#000"/>`).join('') + bullet(46, 30.5, 25, 6),
  sniper: ring(41, 48, 20, 3) + line('M41 20v18M41 58v18M13 48h18M51 48h18', 3) + dot(41, 48, 3),
  lance: '<path d="M6 45h44v-8l22 11 -22 11v-8h-44z"/>' + line('M34 22v14M34 60v14', 6),
  saw: `<polygon points="${star(41, 29, 14, 21, 15.5)}"/>` + '<circle cx="41" cy="29" r="9" fill="#000"/>' + dot(41, 29, 3.5),
  hammer: '<path d="M30 14h34v24h-34z"/>' + '<path d="M44 38h7v40h-7z"/>' + line('M22 18v16M15 21v10', 3),
  disc: ring(28, 24, 11, 5) + dot(28, 24, 2.5) + ring(55, 36, 11, 5) + dot(55, 36, 2.5) + line('M8 18h7M6 24h6M36 44h5', 2.2),
  thermite: '<path d="M10 24h22v14h-22zM34 26h5v10h-5z"/>' + flame(54, 30, 1.8),
  rockets6: [7.5, 16].flatMap((y) => [32, 48, 64].map((x) => missile(x, y, 6.8))).join(''),
  mortar: '<path d="M14 48C22 6 50 4 60 28" class="stroke" stroke-width="2.5" stroke-dasharray="5 4"/>' + missile(61, 36, 10, 80) + line('M10 50h12', 4),
  swarm: missile(26, 16, 9, -28) + missile(56, 13, 9, 14) + missile(22, 35, 9, 22) + missile(47, 30, 9, -12) + missile(60, 45, 9, 30),
  guided10: missile(58, 13, 11) + missile(43, 29, 11) + missile(28, 45, 11),
  buster: missile(41, 32, 22, 90) + '<path d="M12 62h18v14h-18zM52 62h18v14h-18zM33 68h16v8h-16z"/>',
  torpedo: '<path d="M22 22h34a10 7 0 0 1 0 14h-34zM12 21h7v16h-7z"/>' + line('M10 48q6 -5 12 0t12 0 12 0 12 0 12 0', 2.6),
  guided20: [16, 36, 56, 76].flatMap((y, i) => (i % 2 ? [26, 54] : [34, 62]).map((x) => missile(x, y * 0.92 + 2, 10.5))).join(''),
};

/** Outline of a block with notches between its cells and at its lower corners */
function outline(cells: number, top: number): string {
  const right: string[] = [];
  const left: string[] = [];
  for (let i = 1; i <= cells; i++) {
    const y = top + i * H - 1;
    right.push(`V${y - 4}H${W - 5}V${y}`);
    left.unshift(`H5V${y - 4}H1`);
    if (i < cells) {
      right.push(`V${y + 3}H${W - 1}`);
      left[0] = `V${y + 3}H5V${y - 4}H1`;
    }
  }
  return `M1 ${top + 1}H${W - 1}${right.join('')}${left.join('')}Z`;
}

/** A weapon with its sign, as tall as the cells that it takes */
export function block(id: WeaponId): string {
  const w = WEAPONS[id];
  return `<svg viewBox="0 0 ${W} ${w.size * H}" class="block"><path class="frame" d="${outline(w.size, 0)}"/><path class="wedge" d="M1 1h25L1 26z"/><g class="sign">${SIGNS[id]}</g><text class="tons" x="4" y="11">${w.tons}</text><text class="code" x="${W - 7}" y="${w.size * H - 5}">${w.short}</text></svg>`;
}

/** Cells that are still free */
export const room = (cells: number): string => `<svg viewBox="0 0 ${W} ${cells * H}" class="block"><path class="room" d="${outline(cells, 0)}"/></svg>`;

/** The sign alone, for lists; `tighten` makes it as large as its frame allows once it is on the page. */
export const sign = (id: WeaponId): string => `<svg viewBox="0 0 ${W} ${WEAPONS[id].size * H}" class="sign">${SIGNS[id]}</svg>`;
export function tighten(root: HTMLElement): void {
  for (const e of root.querySelectorAll<SVGSVGElement>('svg.sign')) {
    const { x, y, width, height } = e.getBBox();
    e.setAttribute('viewBox', `${x - 2} ${y - 2} ${width + 4} ${height + 4}`);
  }
}
