import type { Arena } from '../sim/arena';
import type { Unit } from '../sim/unit';
import type { Vec2, Vec3 } from '../sim/vec';
import { t } from '../i18n';

/** What the display lends to pictures that are drawn in files of their own */
export interface Pen {
  c: CanvasRenderingContext2D;
  w: number;
  h: number;
  inset: { left: number; right: number; top: number; bottom: number };
  text(message: string, x: number, y: number, size: number, color?: string, align?: CanvasTextAlign, bold?: boolean): void;
  line(color: string, width: number, ...p: number[]): void;
}
type Project = (p: Vec3) => { x: number; y: number } | null;

const FONT = 'ui-monospace, "SF Mono", Menlo, Consolas, monospace';

/** Points of a circle on the ground */
export const ring = (m: Vec2, r: number, n = 28): Vec2[] => Array.from({ length: n }, (_, i) => ({ x: m.x + Math.cos((i / n) * 6.283) * r, z: m.z + Math.sin((i / n) * 6.283) * r }));

/** Tools for drawing on the picture of a drone: whatever lies on the ground follows its shape. */
export class Drone {
  readonly left: number;
  readonly right: number;
  readonly high: number;
  readonly low: number;

  constructor(private readonly pen: Pen, private readonly project: Project, private readonly arena: Arena) {
    const { w, h, inset } = pen;
    [this.left, this.right, this.high, this.low] = [inset.left + 14, w - inset.right - 14, inset.top + 12, h - inset.bottom - 8];
  }

  /** Edge of the lens and faint lines of the transmission */
  lens(time: number, dark = 0.82): void {
    const { pen: { c, w, h }, left, right, high, low } = this;
    const g = c.createRadialGradient(w / 2, h / 2, h * 0.42, w / 2, h / 2, w * 0.58);
    g.addColorStop(0, 'rgba(0,14,10,0)');
    g.addColorStop(1, `rgba(0,10,8,${dark})`);
    c.fillStyle = g;
    c.fillRect(0, 0, w, h);
    c.fillStyle = 'rgba(0,0,0,.1)';
    for (let i = (time * 8) % 4; i < h; i += 4) c.fillRect(0, i, w, 1);
    for (const [px, py, i, j] of [[left, high, 1, 1], [right, high, -1, 1], [left, low, 1, -1], [right, low, -1, -1]] as const) this.pen.line('rgba(200,255,220,.7)', 1.6, px + i * 20, py, px, py, px, py + j * 20);
  }

  ground(p: Vec2, up = 0.6): readonly [number, number] | null {
    const q = this.project({ x: p.x, y: this.arena.ground(p.x, p.z, 999) + up, z: p.z });
    return q && [q.x * this.pen.w, q.y * this.pen.h];
  }

  path(points: readonly Vec2[], color: string, width: number, closed = true, fill = ''): void {
    const { c } = this.pen;
    c.beginPath();
    let first = true;
    for (const p of points) {
      const q = this.ground(p);
      if (!q) continue;
      if (first) c.moveTo(...q);
      else c.lineTo(...q);
      first = false;
    }
    if (closed) c.closePath();
    if (fill) {
      c.fillStyle = fill;
      c.fill();
    }
    c.strokeStyle = color;
    c.lineWidth = width;
    c.stroke();
  }

  /** A machine in a box with its name */
  box(u: Unit, at: Vec3, tone: string, name: string, bold = false): void {
    const { w, h } = this.pen;
    const foot = this.project({ x: at.x, y: at.y, z: at.z });
    const top = this.project({ x: at.x, y: at.y + u.chassis.height, z: at.z });
    if (!foot || !top) return;
    const [px, py] = [foot.x * w, ((foot.y + top.y) / 2) * h];
    const size = Math.max(9, Math.abs(foot.y - top.y) * h * 0.75);
    for (const [i, j] of [[1, 1], [-1, 1], [1, -1], [-1, -1]] as const) this.pen.line(tone, 1.6, px + i * size, py + j * (size - 5), px + i * size, py + j * size, px + i * (size - 5), py + j * size);
    this.pen.text(name, px, py - size - 7, 8.5, tone, 'center', bold);
  }

  /** The cross in the middle */
  sight(): void {
    const [x, y] = [this.pen.w / 2, this.pen.h / 2];
    for (const [i, j] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) this.pen.line('#fff', 1.4, x + i * 6, y + j * 6, x + i * 18, y + j * 18);
  }

  /** Buttons and what they do, in a row at the bottom */
  keys(keys: readonly (readonly [key: string, what: string])[]): void {
    const { pen: { c, w }, low } = this;
    const size = 10;
    c.font = `${size}px ${FONT}`;
    const widths = keys.map(([k, v]) => c.measureText(t(v)).width + k.length * 7 + 26);
    const whole = widths.reduce((sum, v) => sum + v, 0);
    // A row that is too long for a small screen is squeezed.
    const k = Math.min(1, (this.right - this.left - 8) / whole);
    c.save();
    c.translate(w / 2, low - 13);
    c.scale(k, k);
    let at = -whole / 2;
    keys.forEach(([key, what], i) => {
      const box = key.length * 7 + 8;
      c.fillStyle = 'rgba(230,240,232,.92)';
      c.beginPath();
      c.roundRect(at, -8, box, 15, 7);
      c.fill();
      c.font = `700 9.5px ${FONT}`;
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillStyle = '#0a1410';
      c.fillText(t(key), at + box / 2, 0);
      this.pen.text(what, at + box + 5, 0, size, '#fff');
      at += widths[i]!;
    });
    c.restore();
  }

  compass(view: number, x: number, y: number, color: string): void {
    const north = ((-view * 180) / Math.PI + 3600) % 360;
    this.pen.text(`${t(['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(north / 45) % 8]!)} ${Math.round(north)}°`, x, y, 9.5, color);
  }
}
