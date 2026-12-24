import { t } from '../i18n';
import type { Battle } from '../sim/battle';
import { chapters, current, stamp, type Chapter } from '../sim/journal';
import type { Direction } from '../input/InputManager';
import type { Pen } from './Drone';

/** What is open beside the map: the goals or everything that was said by radio */
export interface LogView {
  tab: 'goals' | 'radio';
  /** The highlighted goal; null follows the goal of the moment */
  goal: number | null;
  /** How many messages the list has been moved back from the last one */
  back: number;
}
export const openLog = (): LogView => ({ tab: 'goals', goal: null, back: 0 });

const [GREEN, AMBER, RED, BLUE, DIM, PALE] = ['#74e6a0', '#ffc04a', '#ff5a44', '#6cc4ff', '#7f9a8b', '#d9efe1'];
const SIGN = { done: '✓', failed: '✕', active: '►', ahead: '·' } as const;
const tone = (c: Chapter) => (c.state === 'done' ? GREEN : c.state === 'failed' ? RED : c.state === 'ahead' ? DIM : c.bonus ? BLUE : AMBER);
const STATE = { done: 'DONE', failed: 'MISSED', active: 'NOW', ahead: 'AHEAD' } as const;

export const nameOf = (c: Chapter, i: number): string => (c.state === 'ahead' ? t('Goal {0}', i + 1) : `${t(c.title)}${c.progress ? ` ${c.progress}` : ''}`);
export const stateOf = (c: Chapter): string => `${t(STATE[c.state])}${c.to !== null ? ` ${stamp(c.to)}` : ''}`;
export const chosen = (list: readonly Chapter[], v: LogView): number => Math.min(v.goal ?? current(list), Math.max(0, list.length - 1));

/** The shoulder buttons change what is shown, the D-pad moves in it. Returns whether something has changed. */
export function pressLog(v: LogView, b: Battle, move: Direction | null, shoulder: boolean): boolean {
  if (shoulder) {
    v.tab = v.tab === 'goals' ? 'radio' : 'goals';
    return true;
  }
  if (move !== 'up' && move !== 'down') return false;
  const by = move === 'up' ? -1 : 1;
  if (v.tab === 'goals') {
    const list = chapters(b);
    const now = chosen(list, v);
    v.goal = Math.max(0, Math.min(list.length - 1, now + by));
    return v.goal !== now;
  }
  const was = v.back;
  v.back = Math.max(0, Math.min(b.journal.length - 1, v.back - by));
  return v.back !== was;
}

/** Break a text into lines with the font that is set. */
function wrap(c: CanvasRenderingContext2D, text: string, width: number): string[] {
  const lines = [''];
  for (const word of text.split(' ')) {
    const longer = `${lines.at(-1)} ${word}`.trim();
    if (lines.at(-1) && c.measureText(longer).width > width) lines.push(word);
    else lines[lines.length - 1] = longer;
  }
  return lines;
}

/** `font` is the family of the display. */
export function paintLog(pen: Pen, b: Battle, v: LogView, r: { x: number; y: number; w: number; h: number }, font: string): void {
  const { c } = pen;
  const measure = (size: number) => (c.font = `${size}px ${font}`);
  const wide = (r.w - 52) / 2;
  pen.text('LB', r.x + 10, r.y + 10, 9, DIM, 'center', true);
  pen.text('RB', r.x + r.w - 10, r.y + 10, 9, DIM, 'center', true);
  (['goals', 'radio'] as const).forEach((tab, i) => {
    const x = r.x + 24 + i * (wide + 4);
    c.fillStyle = v.tab === tab ? 'rgba(180,140,20,.8)' : 'rgba(30,60,44,.55)';
    c.fillRect(x, r.y, wide, 20);
    pen.text(tab === 'goals' ? 'GOALS' : 'RADIO', x + wide / 2, r.y + 10.5, 11, v.tab === tab ? '#fff' : PALE, 'center', true);
  });
  const [top, end] = [r.y + 28, r.y + r.h];
  if (v.tab === 'radio') {
    // As many of the latest messages as fit; the D-pad moves back
    measure(10.5);
    const all = b.journal.slice(0, b.journal.length - v.back).map((e) => ({ e, lines: wrap(c, t(e.text), r.w - 48) }));
    const tallOf = (lines: string[]) => lines.length * 13 + 5;
    let first = all.length;
    let tall = 0;
    while (first > 0 && tall + tallOf(all[first - 1]!.lines) <= end - top) tall += tallOf(all[--first]!.lines);
    let y = top;
    for (const { e, lines } of all.slice(first)) {
      pen.text(stamp(e.at), r.x + 34, y + 7, 9.5, DIM, 'right');
      lines.forEach((l, i) => pen.text(l, r.x + 42, y + 7 + i * 13, 10.5, e.from === 'wing' ? BLUE : e.from === 'note' ? GREEN : '#ffe6b0'));
      y += tallOf(lines);
    }
    if (!b.journal.length) pen.text('Nobody has said anything yet', r.x + 6, top + 8, 10, DIM);
    return;
  }
  const list = chapters(b);
  if (!list.length) return;
  const at = chosen(list, v);
  const row = 15;
  const room = Math.min(list.length, Math.max(5, Math.floor((r.h * 0.4) / row)));
  const first = Math.max(0, Math.min(list.length - room, at - Math.floor(room / 2)));
  for (let i = first; i < first + room; i++) {
    const it = list[i]!;
    const y = top + (i - first) * row;
    if (i === at) {
      c.fillStyle = 'rgba(180,140,20,.34)';
      c.fillRect(r.x, y, r.w, row - 1);
      c.fillStyle = AMBER;
      c.fillRect(r.x, y, 2.5, row - 1);
    }
    pen.text(it.bonus && it.state === 'active' ? '◇' : SIGN[it.state], r.x + 12, y + 7.5, 10, tone(it), 'center', true);
    measure(10.5);
    let name = nameOf(it, i);
    const space = r.w - 26;
    if (c.measureText(name).width > space) {
      while (name.length > 4 && c.measureText(`${name}…`).width > space) name = name.slice(0, -1);
      name = `${name.trimEnd()}…`;
    }
    pen.text(name, r.x + 22, y + 7.5, 10.5, it.state === 'active' ? '#fff' : tone(it), 'left', it.state === 'active');
  }
  if (first > 0) pen.text('▲', r.x + r.w - 6, top + 7, 8, DIM, 'center');
  if (first + room < list.length) pen.text('▼', r.x + r.w - 6, top + room * row - 8, 8, DIM, 'center');

  // Everything about the highlighted goal
  const it = list[at]!;
  let y = top + room * row + 9;
  pen.line('rgba(116,230,160,.4)', 1, r.x, y - 4, r.x + r.w, y - 4);
  const put = (text: string, size: number, color: string, gap = 4): boolean => {
    measure(size);
    const lines = wrap(c, text, r.w - 8);
    const step = size * 1.24;
    if (y + lines.length * step > end) return false;
    lines.forEach((l, i) => pen.text(l, r.x + 4, y + size * 0.6 + i * step, size, color));
    y += lines.length * step + gap;
    return true;
  };
  put(`${it.bonus ? `${t('BONUS')} · ` : ''}${stateOf(it)}`, 9, tone(it), 2);
  if (it.state === 'ahead') return void put(t('You will hear about it when the time comes.'), 10.5, DIM);
  put(nameOf(it, at), 12, '#fff');
  if (it.how) put(t(it.how), 10.5, AMBER);
  for (const e of it.said) if (!put(`${stamp(e.at)}  ${t(e.text)}`, 10, e.from === 'note' ? GREEN : '#ffe6b0', 3)) return void put(t('… more under RADIO'), 9, DIM);
}
