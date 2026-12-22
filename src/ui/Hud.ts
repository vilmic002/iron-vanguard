import { t } from '../i18n';
import type { Vision } from '../gfx/Filter';
import { FLYOVER, INTRO, DROP, BOOT } from '../gfx/cinema';
import { MONITORS } from '../gfx/Cockpit';
import { groupLabel, type Battle, type BattleEvent } from '../sim/battle';
import type { SectionId } from '../sim/chassis';
import type { MissionDef } from '../sim/missions';
import { alive, centre, condition, mountAlive, type Unit } from '../sim/unit';
import { bearing, clamp, distance2d, wrapAngle, type Vec2, type Vec3 } from '../sim/vec';

const GREEN = '#7dff9a';
const DIM = 'rgba(125,255,154,.42)';
const FAINT = 'rgba(125,255,154,.16)';
const AMBER = '#ffc04a';
const RED = '#ff5340';
const BLUE = '#7cc8ff';
const FONT = 'ui-monospace, "SF Mono", Menlo, Consolas, monospace';

type Project = (p: Vec3) => { x: number; y: number; distance: number } | null;
interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface HudState {
  battle: Battle;
  mission: MissionDef;
  project: Project;
  /** Seconds since the start of the intro; null when it is over. */
  intro: number | null;
  /** Seconds since the end of the battle; null before. */
  outro: number | null;
  /** Instruments fade in from 0 to 1. */
  power: number;
  zoom: boolean;
  vision: Vision;
  cruise: boolean;
  paused: boolean;
  diagnostics: string[] | null;
}

/** Outline of each part of a mech in a box 20 wide and 24 high. */
const DOLL: Record<SectionId, readonly number[]> = {
  head: [8, 0, 12, 0, 13, 4, 7, 4], ct: [7, 5, 13, 5, 12, 14, 8, 14], lt: [3, 4.5, 6.4, 5, 7.2, 13, 4, 11.5], rt: [17, 4.5, 13.6, 5, 12.8, 13, 16, 11.5],
  la: [0, 4.5, 2.4, 4.5, 3, 13, 0, 14.5], ra: [20, 4.5, 17.6, 4.5, 17, 13, 20, 14.5], ll: [5, 14.5, 9.4, 15, 8.6, 24, 3.6, 24], rl: [15, 14.5, 10.6, 15, 11.4, 24, 16.4, 24],
};

/** Everything drawn over the battle: instruments, markers, titles of the camera shots. */
export class Hud {
  readonly canvas = document.createElement('canvas');
  private readonly c = this.canvas.getContext('2d')!;
  private w = 0;
  private h = 0;
  private inset = { left: 0, right: 0, top: 0, bottom: 0 };
  private messages: { text: string; age: number }[] = [];
  private hits: { angle: number; age: number }[] = [];
  private hitMark = 9;
  private killMark = 9;
  private flash = 0;
  private time = 0;
  private news = 9;

  constructor(parent: HTMLElement) {
    this.canvas.id = 'hud';
    parent.append(this.canvas);
  }

  /** Match the size of the page. `insets` are the safe area in CSS pixels. */
  resize(insets: { left: number; right: number; top: number; bottom: number }): void {
    const ratio = Math.min(devicePixelRatio, 2);
    const { clientWidth: w, clientHeight: h } = this.canvas;
    this.inset = insets;
    this.w = w;
    this.h = h;
    const [pw, ph] = [Math.round(w * ratio), Math.round(h * ratio)];
    if (this.canvas.width !== pw || this.canvas.height !== ph) {
      this.canvas.width = pw;
      this.canvas.height = ph;
    }
    this.c.setTransform(ratio, 0, 0, ratio, 0, 0);
  }

  reset(): void {
    this.messages = [];
    this.hits = [];
    this.flash = 0;
    this.hitMark = this.killMark = this.news = 9;
  }

  handle(events: readonly BattleEvent[], player: Unit): void {
    for (const e of events) {
      if (e.type === 'radio') this.messages = [...this.messages.slice(-1), { text: t(e.text), age: 0 }];
      else if (e.type === 'objective') this.news = 0;
      else if (e.type === 'impact' && e.owner === player && e.target) this.hitMark = 0;
      else if (e.type === 'impact' && e.target === player) {
        this.flash = Math.min(0.5, this.flash + e.spec.damage * 0.018);
        const m = player.mech;
        this.hits.push({ angle: bearing(m, e.owner.mech) - m.heading - m.torsoYaw, age: 0 });
        if (this.hits.length > 5) this.hits.shift();
      } else if (e.type === 'destroyed' && e.unit.team === 1) this.killMark = 0;
    }
  }

  clear(): void {
    this.c.clearRect(0, 0, this.w, this.h);
  }

  draw(s: HudState, dt: number): void {
    const { c, w, h } = this;
    this.time += dt;
    this.clear();
    if (w === 0) return;
    for (const m of this.messages) m.age += dt;
    this.messages = this.messages.filter((m) => m.age < 6.5);
    for (const m of this.hits) m.age += dt;
    this.hits = this.hits.filter((m) => m.age < 1.2);
    this.hitMark += dt;
    this.killMark += dt;
    this.news += dt;
    this.flash = Math.max(0, this.flash - dt * 1.4);

    if (s.intro !== null && s.intro < FLYOVER + DROP) {
      this.titles(s.mission, s.intro);
      return;
    }
    if (s.outro !== null && s.outro > 1.5) {
      this.ending(s.battle, s.outro - 1.5);
      return;
    }
    if (this.flash > 0.01) {
      const g = c.createRadialGradient(w / 2, h / 2, h * 0.35, w / 2, h / 2, w * 0.56);
      g.addColorStop(0, 'rgba(255,40,20,0)');
      g.addColorStop(1, `rgba(255,40,20,${this.flash})`);
      c.fillStyle = g;
      c.fillRect(0, 0, w, h);
    }
    const { battle } = s;
    const { player } = battle;
    c.globalAlpha = s.power;
    if (!player.shutdown && alive(player)) {
      this.markers(s);
      this.reticle(battle, s.zoom);
      this.compass(battle);
      this.objectives(battle);
      this.targetPanel(battle);
    }
    const inside = battle.cameraMode === 'cockpit';
    this.radar(this.monitor('left', inside), battle);
    this.gauges(this.monitor('centre', inside), player);
    this.weapons(this.monitor('right', inside), player);
    const modes = [s.cruise && 'CRUISE', battle.chain && 'CHAIN FIRE', s.vision === 1 && 'NIGHT VISION', s.vision === 2 && 'THERMAL'].filter((m) => m !== false);
    if (modes.length) this.text(modes.map((m) => t(m)).join('  ·  '), w / 2, h * 0.775, 9, AMBER, 'center');
    c.globalAlpha = 1;
    this.radio();
    this.warnings(player);
    if (s.intro !== null) this.boot(s.intro - FLYOVER - DROP);
    if (s.diagnostics) s.diagnostics.forEach((l, i) => this.text(l, this.inset.left + 8, h * 0.4 + i * 11, 9, '#fff'));
  }

  // ---- Drawing helpers -----------------------------------------------------------------------

  private text(message: string, x: number, y: number, size: number, color = GREEN, align: CanvasTextAlign = 'left', bold = false): void {
    const { c } = this;
    const shown = t(message);
    c.font = `${bold ? '700 ' : ''}${size}px ${FONT}`;
    c.textAlign = align;
    c.textBaseline = 'middle';
    c.fillStyle = 'rgba(0,0,0,.65)';
    c.fillText(shown, x + 1, y + 1);
    c.fillStyle = color;
    c.fillText(shown, x, y);
  }

  private line(color: string, width: number, ...p: number[]): void {
    const { c } = this;
    c.strokeStyle = color;
    c.lineWidth = width;
    c.beginPath();
    c.moveTo(p[0]!, p[1]!);
    for (let i = 2; i < p.length; i += 2) c.lineTo(p[i]!, p[i + 1]!);
    c.stroke();
  }

  private poly(color: string, ...p: number[]): void {
    const { c } = this;
    c.fillStyle = color;
    c.beginPath();
    c.moveTo(p[0]!, p[1]!);
    for (let i = 2; i < p.length; i += 2) c.lineTo(p[i]!, p[i + 1]!);
    c.closePath();
    c.fill();
  }

  private panel(r: Rect): void {
    const { c } = this;
    c.fillStyle = 'rgba(2,14,9,.58)';
    c.fillRect(r.x, r.y, r.w, r.h);
    const k = 9;
    const [x, y, X, Y] = [r.x, r.y, r.x + r.w, r.y + r.h];
    for (const [a, b, dx, dy] of [[x, y, k, k], [X, y, -k, k], [x, Y, k, -k], [X, Y, -k, -k]] as const) this.line(DIM, 1.4, a + dx, b, a, b, a, b + dy);
  }

  private bar(x: number, y: number, w: number, h: number, value: number, color: string): void {
    const { c } = this;
    c.fillStyle = FAINT;
    c.fillRect(x, y, w, h);
    c.fillStyle = color;
    c.fillRect(x, y, w * clamp(value, 0, 1), h);
  }

  private monitor(id: keyof typeof MONITORS, inside: boolean): Rect {
    const m = MONITORS[id];
    const pad = 5;
    const r = { x: m.x * this.w + pad, y: m.y * this.h + pad * 0.6, w: m.w * this.w - pad * 2, h: m.h * this.h - pad * 1.2 };
    // Keep clear of the camera cut-out.
    const left = Math.max(r.x, this.inset.left);
    const right = Math.min(r.x + r.w, this.w - this.inset.right);
    r.x = left;
    r.w = right - left;
    if (!inside) this.panel({ x: r.x - 4, y: r.y - 2, w: r.w + 8, h: r.h + 4 });
    return r;
  }

  // ---- Instruments ---------------------------------------------------------------------------

  private radar(r: Rect, b: Battle): void {
    const { c } = this;
    const { player } = b;
    const R = r.h / 2 - 1;
    const [cx, cy] = [r.x + R + 1, r.y + r.h / 2];
    const yaw = player.mech.heading + player.mech.torsoYaw;
    const range = b.radarRange;
    c.fillStyle = 'rgba(20,70,40,.35)';
    c.strokeStyle = DIM;
    c.lineWidth = 1;
    for (const k of [1, 0.5]) {
      c.beginPath();
      c.arc(cx, cy, R * k, 0, 7);
      if (k === 1) c.fill();
      c.stroke();
    }
    const fov = 0.86;
    this.line(DIM, 1, cx - Math.sin(fov) * R, cy - Math.cos(fov) * R, cx, cy, cx + Math.sin(fov) * R, cy - Math.cos(fov) * R);
    const sweep = this.time * 2.2;
    for (let i = 0; i < 6; i++) this.line(`rgba(125,255,154,${0.3 - i * 0.05})`, 2, cx, cy, cx + Math.sin(sweep - i * 0.06) * R, cy - Math.cos(sweep - i * 0.06) * R);
    // Legs point this way
    const a = player.mech.torsoYaw;
    this.line(AMBER, 2, cx, cy, cx - Math.sin(-a) * -R * 0.36, cy - Math.cos(a) * R * 0.36);

    const spot = (p: Vec2): [number, number, boolean] => {
      const d = distance2d(player.mech, p) / range;
      const angle = bearing(player.mech, p) - yaw;
      const k = Math.min(1, d) * R;
      return [cx - Math.sin(angle) * k, cy - Math.cos(angle) * k, d <= 1];
    };
    for (const o of b.objectives) {
      if (o.state !== 'active' || !o.marker) continue;
      const [x, y] = spot(o.marker);
      c.strokeStyle = o.bonus ? BLUE : AMBER;
      c.lineWidth = 1.4;
      c.strokeRect(x - 3, y - 3, 6, 6);
    }
    for (const u of b.units) {
      if (u.player || !alive(u)) continue;
      const [x, y, near] = spot(u.mech);
      if (!near) continue;
      const color = u.team === 0 ? BLUE : RED;
      if (u.chassis.kind === 'mech') this.poly(color, x, y - 3.8, x + 3.4, y + 3, x - 3.4, y + 3);
      else {
        c.fillStyle = color;
        c.fillRect(x - 2.3, y - 2.3, 4.6, 4.6);
      }
      if (u === player.target) {
        c.strokeStyle = '#fff';
        c.lineWidth = 1;
        c.strokeRect(x - 5.5, y - 5.5, 11, 11);
      }
    }
    const left = r.x + r.h + 8;
    const space = r.x + r.w - left;
    const size = Math.min(r.h * 0.8, (space / 20) * 24);
    if (space > 30) {
      this.doll(player, left + (space - (size * 20) / 24) / 2, r.y + 2, size);
      this.text(`${Math.round(condition(player) * 100)} %`, left + space / 2, r.y + r.h - 7, 10, this.health(condition(player)), 'center', true);
    }
  }

  private health(v: number): string {
    return v > 0.66 ? GREEN : v > 0.33 ? AMBER : RED;
  }

  private doll(u: Unit, x: number, y: number, size: number): void {
    const { c } = this;
    const k = size / 24;
    if (u.chassis.kind !== 'mech') {
      const color = this.health(condition(u));
      c.strokeStyle = color;
      c.lineWidth = 1.5;
      c.strokeRect(x + 2 * k, y + 12 * k, 16 * k, 7 * k);
      c.strokeRect(x + 6 * k, y + 6 * k, 8 * k, 6 * k);
      this.line(color, 2, x + 10 * k, y + 8 * k, x + 10 * k, y + 1 * k);
      return;
    }
    for (const [id, p] of Object.entries(DOLL) as [SectionId, readonly number[]][]) {
      const s = u.sections[id]!;
      const armor = s.armor / (s.maxArmor || 1);
      const dead = s.core <= 0;
      const at = p.map((v, i) => (i % 2 ? y : x) + v * k);
      this.poly(dead ? 'rgba(60,60,60,.35)' : armor > 0 ? `rgba(125,255,154,${0.12 + armor * 0.3})` : `rgba(255,70,40,${0.35 + 0.3 * Math.abs(Math.sin(this.time * 5))})`, ...at);
      this.line(dead ? '#555' : armor > 0.6 ? GREEN : armor > 0.25 ? AMBER : RED, 1.3, ...at, at[0]!, at[1]!);
    }
  }

  private gauges(r: Rect, u: Unit): void {
    const speed = Math.round(Math.abs(u.mech.speed) * 3.6);
    this.text(`${speed}`, r.x + r.w * 0.21, r.y + r.h * 0.38, r.h * 0.5, GREEN, 'right', true);
    this.text('km/h', r.x + r.w * 0.23, r.y + r.h * 0.46, 9, DIM);
    const x = r.x + 3;
    const mid = x + r.w * 0.12;
    const wide = r.w * 0.34 - 6;
    // Throttle: forward to the right of the mark, reverse to the left
    this.bar(x, r.y + r.h * 0.76, wide, 5, 0, GREEN);
    const v = clamp(u.mech.speed / (u.mobility.maxSpeed || 1), -1, 1);
    this.c.fillStyle = v < 0 ? AMBER : GREEN;
    this.c.fillRect(v < 0 ? mid + v * (mid - x) : mid, r.y + r.h * 0.76, v < 0 ? -v * (mid - x) : v * (x + wide - mid), 5);
    this.line(GREEN, 1.4, mid, r.y + r.h * 0.7, mid, r.y + r.h * 0.76 + 8);

    const rows: [string, number, string][] = [['HEAT', u.heat / u.heatCap, u.heat > u.heatCap * 0.8 ? RED : u.heat > u.heatCap * 0.55 ? AMBER : GREEN]];
    if (u.mobility.jetTime > 0) rows.push(['JETS', u.mech.fuel, BLUE]);
    rows.push(['COOL.', u.coolant / (u.modules.includes('coolant') ? 2 : 1), '#a8ecff']);
    const left = r.x + r.w * 0.4;
    const step = r.h / rows.length;
    rows.forEach(([label, value, color], i) => {
      const y = r.y + step * (i + 0.5);
      this.text(label, left, y, 9, color);
      this.bar(left + 40, y - 3.5, r.w * 0.6 - 44, 7, value, color);
      if (label === 'HEAT') this.line('#fff', 1, left + 40 + (r.w * 0.6 - 44) * 0.8, y - 5, left + 40 + (r.w * 0.6 - 44) * 0.8, y + 5);
    });
  }

  private weapons(r: Rect, u: Unit): void {
    const { c } = this;
    const n = u.mounts.length;
    const step = Math.min(16, r.h / Math.max(1, n));
    const size = Math.min(10.5, step - 1.5);
    const top = r.y + (r.h - step * n) / 2;
    [...u.mounts].sort((a, b) => a.group - b.group).forEach((m, i) => {
      const y = top + step * (i + 0.5);
      const ok = mountAlive(u, m);
      const cycle = m.spec.cooldown + (m.spec.salvo - 1) * m.spec.interval;
      const ready = m.cooldown <= 0;
      const color = !ok ? '#6a6a6a' : ready ? GREEN : AMBER;
      c.fillStyle = ok ? 'rgba(125,255,154,.16)' : 'rgba(90,90,90,.2)';
      c.fillRect(r.x, y - step / 2 + 1, 20, step - 2);
      this.text(groupLabel[m.group], r.x + 10, y, size - 0.5, color, 'center', true);
      this.text(m.spec.short, r.x + 26, y, size, color);
      const x = r.x + r.w * 0.6;
      if (!ok) {
        this.text('DESTROYED', r.x + r.w, y, size - 1, '#8a4a40', 'right');
        this.line('#6a6a6a', 1, r.x + 24, y, x - 4, y);
      } else this.bar(x, y - 2.5, r.w * 0.4, 5, 1 - m.cooldown / cycle, color);
    });
  }

  private compass(b: Battle): void {
    const { c, w } = this;
    const { mech, target } = b.player;
    const yaw = mech.heading + mech.torsoYaw;
    const y = this.inset.top + 13;
    const half = Math.min(150, w * 0.17);
    const scale = half / 0.95;
    c.fillStyle = 'rgba(2,14,9,.45)';
    c.fillRect(w / 2 - half - 6, y - 10, half * 2 + 12, 24);
    const view = ((-yaw * 180) / Math.PI + 3600) % 360;
    for (let d = Math.ceil((view - 55) / 5) * 5; d <= view + 55; d += 5) {
      const x = w / 2 + ((d - view) * Math.PI * scale) / 180;
      if (Math.abs(x - w / 2) > half) continue;
      const deg = (d + 360) % 360;
      if (deg % 45 === 0) this.text(['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][deg / 45]!, x, y - 2, 11, GREEN, 'center', true);
      else if (deg % 15 === 0) this.text(String(deg), x, y - 2, 8, DIM, 'center');
      this.line(DIM, 1, x, y + 7, x, y + (deg % 15 === 0 ? 12 : 10));
    }
    const mark = (angle: number, color: string) => {
      const x = w / 2 - clamp(wrapAngle(angle - yaw) * scale, -half, half);
      this.poly(color, x, y + 13, x - 4.5, y + 20, x + 4.5, y + 20);
    };
    mark(mech.heading, AMBER);
    for (const o of b.objectives) if (o.state === 'active' && o.marker) mark(bearing(mech, o.marker), o.bonus ? BLUE : '#fff');
    if (target) mark(bearing(mech, target.mech), RED);
    this.line('#fff', 1.5, w / 2, y - 10, w / 2, y - 5);
  }

  private objectives(b: Battle): void {
    const x = this.inset.left + 10;
    let y = this.inset.top + 16;
    if (this.news < 1.2 && Math.sin(this.news * 20) > 0) this.line('#fff', 2, x - 6, y - 7, x - 6, y + b.objectives.length * 14);
    for (const o of b.objectives) {
      const color = o.state === 'done' ? DIM : o.state === 'failed' ? RED : o.bonus ? BLUE : GREEN;
      const sign = o.state === 'done' ? '✓' : o.state === 'failed' ? '✕' : o.bonus ? '◇' : '◆';
      const far = o.state === 'active' && o.marker ? ` ${Math.round(distance2d(b.player.mech, o.marker))} m` : '';
      // Long goals wrap before they reach the compass.
      const limit = Math.floor((this.w / 2 - Math.min(150, this.w * 0.17) - 14 - x) / 6.4);
      let line = sign;
      for (const word of `${t(o.text)}${o.progress && o.state === 'active' ? ` ${o.progress}` : ''}${far}`.split(' ')) {
        if (line.length + word.length + 1 > limit) {
          this.text(line, x, y, 10.5, color);
          y += 13;
          line = ' ';
        }
        line += ` ${word}`;
      }
      this.text(line, x, y, 10.5, color);
      y += 15;
    }
  }

  private targetPanel(b: Battle): void {
    const { target } = b.player;
    const w = 172;
    const r = { x: this.w - this.inset.right - w - 8, y: this.inset.top + 8, w, h: 74 };
    if (!target || !alive(target)) return;
    this.panel(r);
    this.doll(target, r.x + 8, r.y + 8, 58);
    const x = r.x + 66;
    this.text(t(target.name).toUpperCase(), x, r.y + 13, 12, RED, 'left', true);
    this.text(`${target.chassis.tons} t · ${Math.round(distance2d(b.player.mech, target.mech))} m`, x, r.y + 28, 10);
    const left = condition(target);
    this.text(target.shutdown ? 'SHUT DOWN' : t('STATUS {0} %', Math.round(left * 100)), x, r.y + 41, 10, target.shutdown ? AMBER : this.health(left));
    if (b.player.mounts.some((m) => m.spec.shot === 'guided' && mountAlive(b.player, m))) {
      const locked = b.player.lock >= 1;
      this.text(locked ? 'LOCKED' : 'LOCKING', x, r.y + 55, 9, locked ? RED : DIM);
      this.bar(x, r.y + 62, w - 76, 4, b.player.lock, locked ? RED : AMBER);
    }
  }

  private reticle(b: Battle, zoom: boolean): void {
    const { c } = this;
    const [x, y] = [this.w / 2, this.h / 2];
    const { player } = b;
    const color = b.aimed ? RED : GREEN;
    c.strokeStyle = color;
    c.lineWidth = 1.6;
    for (let i = 0; i < 4; i++) {
      c.beginPath();
      c.arc(x, y, 15, i * 1.5708 + 0.35, i * 1.5708 + 1.22);
      c.stroke();
    }
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1]] as const) this.line(color, 1.6, x + dx * 19, y + dy * 19, x + dx * 27, y + dy * 27);
    c.fillStyle = color;
    c.fillRect(x - 1.2, y - 1.2, 2.4, 2.4);
    if (b.assisted) {
      // The assist is holding on: shots go to the marked unit.
      this.line(AMBER, 1.6, x - 21, y - 12, x - 21, y - 21, x - 12, y - 21);
      this.line(AMBER, 1.6, x + 21, y - 12, x + 21, y - 21, x + 12, y - 21);
      this.line(AMBER, 1.6, x - 21, y + 12, x - 21, y + 21, x - 12, y + 21);
      this.line(AMBER, 1.6, x + 21, y + 12, x + 21, y + 21, x + 12, y + 21);
    }
    const beyond = b.aimDistance >= 995;
    this.text(beyond ? '---' : `${Math.round(b.aimDistance)}`, x + 32, y + 9, 10, color);
    if (b.aimedBuilding && !b.aimedBuilding.dead) this.text(`${t(b.aimedBuilding.name)} ${Math.ceil((b.aimedBuilding.hp / b.aimedBuilding.maxHp) * 100)} %`, x, y + 42, 10, AMBER, 'center');

    // Recharge of each weapon group around the reticle
    for (const g of [1, 2, 3, 4] as const) {
      const list = player.mounts.filter((m) => m.group === g && mountAlive(player, m));
      if (list.length === 0) continue;
      const ready = Math.min(...list.map((m) => 1 - m.cooldown / (m.spec.cooldown + (m.spec.salvo - 1) * m.spec.interval)));
      const at = { 1: -0.55, 2: Math.PI + 0.55, 3: 0.25, 4: Math.PI - 0.25 }[g];
      const length = 0.5 * (g % 2 ? 1 : -1);
      c.strokeStyle = FAINT;
      c.lineWidth = 3;
      c.beginPath();
      c.arc(x, y, 34, at, at + length, length < 0);
      c.stroke();
      c.strokeStyle = ready >= 1 ? GREEN : AMBER;
      c.beginPath();
      c.arc(x, y, 34, at, at + length * ready, length < 0);
      c.stroke();
    }
    // Torso twist against the legs
    const limit = player.chassis.yawLimit;
    const half = 46;
    const ty = y + 60;
    this.line(DIM, 1.2, x - half, ty - 3, x - half, ty, x + half, ty, x + half, ty - 3);
    const tx = x + (player.mech.torsoYaw / limit) * half;
    this.poly(AMBER, tx, ty - 6, tx - 4, ty + 1, tx + 4, ty + 1);

    if (this.hitMark < 0.18) for (const [a, d] of [[1, 1], [-1, 1], [1, -1], [-1, -1]] as const) this.line('#fff', 2, x + a * 6, y + d * 6, x + a * 12, y + d * 12);
    if (this.killMark < 1.3) this.text('TARGET DESTROYED', x, y - 46, 12, AMBER, 'center', true);
    if (zoom) this.text('ZOOM 3×', x, y - 62, 9, DIM, 'center');
    for (const e of this.hits) {
      c.strokeStyle = `rgba(255,70,40,${1 - e.age / 1.2})`;
      c.lineWidth = 5;
      const a = -Math.PI / 2 - e.angle;
      c.beginPath();
      c.arc(x, y, 72, a - 0.25, a + 0.25);
      c.stroke();
    }
  }

  private markers({ battle: b, project }: HudState): void {
    const { c, w, h } = this;
    const { player } = b;
    for (const o of b.objectives) {
      if (o.state !== 'active' || !o.marker) continue;
      const p = project({ x: o.marker.x, y: b.arena.terrain.height(o.marker.x, o.marker.z) + 16, z: o.marker.z });
      if (!p || p.x < 0.02 || p.x > 0.98 || p.y < 0.1) continue;
      const color = o.bonus ? BLUE : AMBER;
      const [x, y] = [p.x * w, Math.min(p.y * h, h * 0.68)];
      this.poly(color, x, y, x - 5, y - 8, x + 5, y - 8);
      this.text(`${Math.round(distance2d(player.mech, o.marker))} m`, x, y - 15, 9, color, 'center');
    }
    for (const u of b.units) {
      if (u.player || !alive(u) || (u !== player.target && distance2d(u.mech, player.mech) > b.radarRange)) continue;
      const mid = centre(u);
      const p = project(mid);
      const target = u === player.target;
      if (target && (!p || p.x < 0 || p.x > 1 || p.y < 0 || p.y > 1)) {
        // Arrow towards a target outside the view
        const a = wrapAngle(bearing(player.mech, u.mech) - player.mech.heading - player.mech.torsoYaw);
        const [sx, sy] = [-Math.sin(a), -Math.cos(a)];
        const [x, y] = [w / 2 + sx * 98, h / 2 + sy * 98];
        this.poly(RED, x + sx * 11, y + sy * 11, x - sy * 7, y + sx * 7, x + sy * 7, y - sx * 7);
        continue;
      }
      if (!p) continue;
      const top = project({ x: mid.x, y: u.mech.y + u.chassis.height * 1.08, z: mid.z });
      const foot = project({ x: mid.x, y: u.mech.y, z: mid.z });
      if (!top || !foot) continue;
      const size = Math.max(16, Math.abs(foot.y - top.y) * h);
      const [x, y] = [p.x * w, ((top.y + foot.y) / 2) * h];
      const color = u.team === 0 ? BLUE : RED;
      if (target) {
        const [a, d] = [size * 0.52, size * 0.56];
        const k = Math.min(12, size * 0.25);
        for (const [i, j] of [[1, 1], [-1, 1], [1, -1], [-1, -1]] as const) this.line(color, 1.8, x + i * a, y + j * (d - k), x + i * a, y + j * d, x + i * (a - k), y + j * d);
        // Aim here to hit a moving target with the slowest cannon.
        const speeds = player.mounts.filter((m) => m.spec.speed > 0 && m.spec.type !== 'missile' && mountAlive(player, m)).map((m) => m.spec.speed);
        if (speeds.length && Math.abs(u.mech.speed) > 1) {
          const ahead = project(b.leadPoint(player.mech, u, Math.min(...speeds)));
          if (ahead) {
            c.strokeStyle = AMBER;
            c.lineWidth = 1.6;
            c.beginPath();
            c.arc(ahead.x * w, ahead.y * h, 4.5, 0, 7);
            c.stroke();
          }
        }
        const { lock } = player;
        if (lock > 0) {
          c.strokeStyle = lock >= 1 ? RED : AMBER;
          c.lineWidth = 2;
          c.beginPath();
          c.arc(x, y, size * 0.4 + (1 - lock) * 26, -1.57, -1.57 + lock * 6.283);
          c.stroke();
        }
      } else if (u.team === 0 || p.distance < 500) this.poly(color, x, y - size * 0.6, x - 4, y - size * 0.6 - 6, x + 4, y - size * 0.6 - 6);
      if (u.team === 0) this.text(u.name, x, y - size * 0.6 - 13, 9, BLUE, 'center');
    }
  }

  // ---- Messages ------------------------------------------------------------------------------

  private radio(): void {
    const { c, w } = this;
    let y = this.inset.top + 50;
    for (const m of this.messages) {
      c.globalAlpha = Math.min(1, (6.5 - m.age) * 1.5);
      c.font = `11px ${FONT}`;
      // Two lines when the message would run under the target panel.
      const space = (w / 2 - Math.max(this.inset.left, this.inset.right) - 190) * 2;
      const lines = [''];
      for (const word of m.text.split(' ')) {
        const longer = `${lines.at(-1)} ${word}`.trim();
        if (lines.at(-1) && c.measureText(longer).width + 22 > space) lines.push(word);
        else lines[lines.length - 1] = longer;
      }
      const width = Math.max(...lines.map((l) => c.measureText(l).width)) + 22;
      const height = lines.length * 14 + 4;
      c.fillStyle = 'rgba(2,14,9,.6)';
      c.fillRect(w / 2 - width / 2, y - 9, width, height);
      c.fillStyle = AMBER;
      c.fillRect(w / 2 - width / 2, y - 9, 3, height);
      let left = Math.ceil(m.age * 45);
      lines.forEach((l, i) => {
        this.text(l.slice(0, Math.max(0, left)), w / 2 - width / 2 + 12, y + i * 14, 11, '#ffe6b0');
        left -= l.length;
      });
      y += height + 3;
    }
    c.globalAlpha = 1;
  }

  private warnings(u: Unit): void {
    const { w, h } = this;
    const blink = Math.sin(this.time * 11) > -0.3;
    if (!alive(u)) return;
    if (u.shutdown) {
      this.text('EMERGENCY SHUTDOWN', w / 2, h * 0.42, 22, RED, 'center', true);
      this.text('Reactor cooling, restart is automatic', w / 2, h * 0.42 + 22, 11, AMBER, 'center');
    } else if (blink) {
      if (u.heat > u.heatCap * 0.8) this.text('OVERHEATING', w / 2, h * 0.68, 14, RED, 'center', true);
      else if (u.sections.ct!.armor <= 0) this.text('TORSO EXPOSED', w / 2, h * 0.68, 12, RED, 'center', true);
    }
  }

  private boot(time: number): void {
    const lines = ['REACTOR .......... ONLINE', 'SENSORS .......... ONLINE', 'WEAPONS .......... ONLINE', 'TORSO ............ UNLOCKED', 'ALL SYSTEMS NOMINAL'];
    this.c.globalAlpha = Math.min(1, (BOOT - time) * 2);
    lines.forEach((l, i) => {
      const shown = t(l).slice(0, Math.max(0, Math.floor((time - 0.4 - i * 0.45) * 60)));
      this.text(shown, this.w / 2 - 100, this.h * 0.3 + i * 17, 12, i === lines.length - 1 ? AMBER : GREEN);
    });
    this.c.globalAlpha = 1;
  }

  private frame(): number {
    const bar = this.h * 0.11;
    this.c.fillStyle = '#000';
    this.c.fillRect(0, 0, this.w, bar);
    this.c.fillRect(0, this.h - bar, this.w, bar);
    return bar;
  }

  private fade(a: number): void {
    if (a <= 0) return;
    this.c.fillStyle = `rgba(0,0,0,${Math.min(1, a)})`;
    this.c.fillRect(0, 0, this.w, this.h);
  }

  private titles(m: MissionDef, time: number): void {
    const bar = this.frame();
    const x = this.inset.left + 28;
    const y = this.h - bar - 54;
    if (time < FLYOVER) {
      this.c.globalAlpha = clamp((time - 0.5) * 1.5, 0, 1);
      this.text(t(m.name).toUpperCase().slice(0, Math.ceil(Math.max(0, time - 0.5) * 18)), x, y, 26, '#fff', 'left', true);
      this.text(`${t(m.place)} · ${t(m.type)}`, x, y + 25, 12, AMBER);
      this.c.globalAlpha = 1;
    } else this.text('DROP', x, y + 22, 14, AMBER, 'left', true);
    this.text('A / tap: skip', this.w - this.inset.right - 20, this.h - bar / 2, 10, 'rgba(255,255,255,.55)', 'right');
    // Dip to black between the shots
    this.fade(Math.max(1 - time * 1.4, 1 - Math.abs(time - FLYOVER) * 3.5, 1 - (INTRO - BOOT - time) * 3.5));
  }

  private ending(b: Battle, time: number): void {
    this.frame();
    this.c.globalAlpha = clamp(time, 0, 1);
    const won = b.phase === 'won';
    this.text(won ? 'MISSION COMPLETE' : 'MISSION FAILED', this.w / 2, this.h * 0.24, 30, won ? GREEN : RED, 'center', true);
    this.c.globalAlpha = 1;
  }
}
