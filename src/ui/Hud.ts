import { t } from '../i18n';
import type { Vision } from '../gfx/Filter';
import { LENS } from '../gfx/World';
import { FLYOVER, INTRO, DROP, BOOT, REPORTS } from '../gfx/cinema';
import { CABINS, MONITORS, type Layout, type MonitorId, type Trim } from '../gfx/layouts';
import { dyed, type Shape } from '../gfx/silhouette';
import type { Building } from '../sim/arena';
import { BARRAGE, BOMBS, DECOY, MINES, SPECIALS, SUPPORT, SUPPORT_CHARGES, type SupportId } from '../sim/abilities';
import { FADE, SCAN, type Contact } from '../sim/contacts';
import { chart } from './chart';
import { SHIELD } from '../sim/loadout';
import { groupLabel, setLabel, usesRightBumper } from '../input/layout';
import { GROUPS, SET_NAMES, buttonOf } from '../sim/sets';
import { FIXED, TOOLS, toolState, toolsOf, type ToolId } from '../sim/tools';
import { toolSign } from './toolsigns';
import { spoke } from './wheel';
import { Drone, ring } from './Drone';
import { chosen, paintLog, type LogView } from './MissionLog';
import { chapters, lasts } from '../sim/journal';
import { paintCommand } from './CommandView';
import type { CommandView } from './command';
import { AMMO } from '../sim/ammo';
import { CREW, type Crew } from '../sim/crew';
import type { Battle, BattleEvent, Objective } from '../sim/battle';
import { standing } from '../sim/infantry';
import { LABOUR } from '../sim/stages';
import { SECTION_NAMES, type ChassisId, type SectionId } from '../sim/chassis';
import { awake } from '../sim/sparring';
import { ALERT } from '../sim/alert';
import { CURIOUS, HUNTER, signature } from '../sim/stealth';
import type { MissionDef } from '../sim/missions';
import { cloakReach, cloaked, alive, centre, condition, mountAlive, working, type Mount, type Unit } from '../sim/unit';
import { bearing, clamp, distance2d, wrapAngle, type Vec2, type Vec3 } from '../sim/vec';
import { FIELD } from '../sim/minefield';

/** Colour of the instruments, which differs from mech to mech: full, half and faint; then title bar, letters on it, glass */
let GREEN = '';
let DIM = '';
let FAINT = '';
let BAR = '';
let PALE = '';
let GLASS = '';
/** An undamaged part is green in every cabin, whatever the colour of the screens */
const FIT = '#58e070';
/** Any strength of that colour, and darker shades of it */
let ink = (_strength: number, _dark = 1): string => '';
function dye([r, g, b]: readonly [number, number, number]): void {
  ink = (a, dark = 1) => `rgba(${Math.round(r * dark)},${Math.round(g * dark)},${Math.round(b * dark)},${a})`;
  GREEN = ink(1);
  DIM = ink(0.5);
  FAINT = ink(0.16);
  BAR = ink(0.88, 0.38);
  GLASS = ink(0.62, 0.1);
  PALE = `rgb(${[r, g, b].map((v) => Math.round(v + (255 - v) * 0.78)).join(',')})`;
}
/** The green of the common reticle */
const COMMON = CABINS.sakal.ink;
dye(COMMON);
const AMBER = '#ffc04a';
const RED = '#ff5340';
const BLUE = '#7cc8ff';
/** The cross over one's own side; the ink of some cockpits is a light blue itself. */
const FRIEND = '#2a48ff';
const FONT = 'ui-monospace, "SF Mono", Menlo, Consolas, monospace';

/** Pixels of the cockpit screens for each point of an iPhone display. */
const SHARP = 2.4;

type Project = (p: Vec3, lens?: boolean) => { x: number; y: number; distance: number } | null;
interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface HudState {
  battle: Battle;
  mission: MissionDef;
  shape: (u: Unit) => Shape | null;
  project: Project;
  /** Seconds since the start of the intro; null when it is over. */
  intro: number | null;
  /** Seconds since the end of the battle; null before. */
  outro: number | null;
  /** Instruments fade in from 0 to 1. */
  power: number;
  /** The player sees the cockpit: instruments stand on its screens and not over the view. */
  inside: boolean;
  /** Magnification of the sniper mode, 0 when off */
  zoom: number;
  vision: Vision;
  cruise: boolean;
  /** Show what the D-pad does */
  hints: boolean;
  /** The reticle follows the cabin in shape and colour; otherwise it is the green wheel in every mech */
  ownReticle: boolean;
  /** The map covers the screen and the battle waits. */
  map: LogView | null;
  /** The open tool wheel and the tool that is pointed at */
  wheel: { tool: ToolId } | null;
  /** Place and kind of support that is being aimed from above */
  aim: { x: number; z: number; kind: SupportId; line: number; drawing: boolean; cursor: Vec2; view: number } | null;
  supports: SupportId[];
  /** The view from which the player commands the lance */
  command: CommandView | null;
  paused: boolean;
  /** Frames per second and share of the full resolution, if shown */
  speed: { fps: number; scale: number } | null;
}

const PARTS: Record<SectionId, string> = { head: 'HEAD', ct: 'CENTRE TORSO', lt: 'LEFT TORSO', rt: 'RIGHT TORSO', la: 'LEFT ARM', ra: 'RIGHT ARM', ll: 'LEFT LEG', rl: 'RIGHT LEG' };
/** The two parts of a tower */
const TOWER_PARTS: Partial<Record<SectionId, string>> = { head: 'GUNS', ct: 'BASE' };

/** The goal of the moment first, then what else is to be done, at last what is settled. */
const rank = (o: Objective) => (o.state !== 'active' ? 3 : o.step ? 0 : o.bonus ? 2 : 1);

/** Everything drawn over the battle: instruments, markers, titles of the camera shots. */
/** A radio message. One that would cover the reticle waits until those above it are gone; its time does not run meanwhile. */
interface Message {
  text: string;
  age: number;
  life: number;
  waits?: boolean;
}

export class Hud {
  readonly canvas = document.createElement('canvas');
  /** What is drawn on right now: the layer over the view, or one of the screens */
  c = this.canvas.getContext('2d')!;
  /** Pictures for the screens in the cockpit, and those painted since the last frame */
  readonly screens = Object.fromEntries((Object.keys(MONITORS) as MonitorId[]).map((id) => {
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(MONITORS[id].w * 874 * SHARP);
    canvas.height = Math.round(MONITORS[id].h * 402 * SHARP);
    return [id, canvas];
  })) as Record<MonitorId, HTMLCanvasElement>;
  readonly fresh = new Set<MonitorId>();
  private layout: Layout = MONITORS;
  private glass = '#031009';
  private inside = false;
  /** Shape of the instruments, which follows the cabin */
  private trim: Trim = 'block';
  private color = COMMON;
  private ownReticle = false;
  private cut = 0;
  /** Room that the frame takes at the corners of the screen that is being painted */
  private nook = 0;
  private shape: HudState['shape'] = () => null;
  private turn = 0;
  /** The whole monitor that is being painted, in the units of drawing */
  private place: Rect = { x: 0, y: 0, w: 1, h: 1 };
  w = 0;
  h = 0;
  inset = { left: 0, right: 0, top: 0, bottom: 0 };
  /** What to do about the new goal, shown once the radio is silent */
  private hint = { text: '', age: 0 };
  private messages: Message[] = [];
  private hits: { angle: number; age: number }[] = [];
  /** Where somebody takes aim with a rocket launcher */
  private aims: { angle: number; age: number }[] = [];
  private hitMark = 9;
  private killMark = 9;
  /** How the last enemy was beaten */
  private beaten = '';
  /** Whether the last hit went through the armor. */
  private hard = false;
  /** Parts of the target that were hit a moment ago. */
  private struck = new Map<SectionId, { age: number; breach: boolean }>();
  /** Short remarks above the reticle. */
  private notice = { text: '', color: AMBER, age: 9 };
  private ordered = 9;
  /** Strength of the last shot or blow that depended on the trigger. */
  private force = { level: 0, age: 9 };
  /** Where the live picture of the target belongs, in fractions of the left monitor. */
  picture: Rect | null = null;
  private flash = 0;
  private time = 0;
  /** Seconds since the last picture */
  private step = 0;
  private news = 9;
  /** Announcement of a new main goal */
  private stage = { step: 0, steps: 0, text: '', age: 99 };

  constructor(parent: HTMLElement) {
    this.canvas.id = 'hud';
    parent.append(this.canvas);
  }

  /** Take over the arrangement and the colours of the cabin of a mech. */
  equip(chassis: ChassisId): void {
    const { layout, ink: color, glass, trim, cut } = CABINS[chassis];
    this.trim = trim;
    this.color = color;
    // Half of the view is 437 points wide on an iPhone
    this.cut = cut * 437;
    this.layout = layout;
    this.glass = glass;
    dye(color);
    for (const [id, m] of Object.entries(layout) as [MonitorId, Rect][]) {
      this.screens[id].width = Math.round(m.w * 874 * SHARP);
      this.screens[id].height = Math.round(m.h * 402 * SHARP);
    }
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
    this.hint.text = '';
    this.hits = [];
    this.aims = [];
    this.flash = 0;
    this.hitMark = this.killMark = this.news = this.ordered = this.notice.age = 9;
    this.struck.clear();
    this.picture = null;
    this.stage.age = 99;
  }

  handle(events: readonly BattleEvent[], player: Unit): void {
    for (const e of events) {
      if (e.type === 'radio') this.messages = [...this.messages.slice(-2), { text: t(e.text), age: 0, life: lasts(t(e.text)) }];
      else if (e.type === 'objective') this.news = 0;
      else if (e.type === 'stage') (this.stage = { step: e.step, steps: e.steps, text: e.text, age: 0 }), (this.hint = { text: e.how ?? '', age: 0 });
      else if (e.type === 'hint') this.hint = { text: e.text, age: 0 };
      else if (e.type === 'fallen' && e.wiped && e.by.player) this.say('SQUAD WIPED OUT', '#fff');
      else if (e.type === 'spotted') this.say('SPOTTED', RED);
      else if (e.type === 'alarm') this.say('ALARM', RED);
      else if (e.type === 'aiming' && e.first && e.at === player) this.aims.push({ angle: bearing(player.mech, e.from) - player.mech.heading - player.mech.torsoYaw, age: 0 });
      else if (e.type === 'warned') this.say('GUARDS WARNED BY RADIO', AMBER);
      else if (e.type === 'order') this.ordered = 0;
      else if (e.type === 'denied') this.say(e.text, AMBER);
      else if (e.type === 'notice') this.say(e.text, '#fff');
      else if (e.type === 'ammo') this.say(e.name, '#fff');
      else if (e.type === 'toppled' && e.unit.team === 1) this.say('LEGS DESTROYED', '#fff');
      else if (e.type === 'marked') this.say(e.on ? t('{0} marked', t(e.unit.name)) : 'MARK REMOVED', '#fff');
      else if (e.type === 'staggered' && e.unit !== player) this.say('KNOCKED OFF BALANCE', '#fff');
      if ((e.type === 'fire' || e.type === 'swing') && e.unit === player && e.spec.level !== undefined) this.force = { level: e.spec.level, age: 0 };
      if (e.type === 'denied' || e.type === 'notice' || e.type === 'marked' || e.type === 'staggered') continue;
      else if (e.type === 'section' && e.unit === player.target && e.unit.chassis.kind === 'mech') this.say(t('{0} destroyed', t(SECTION_NAMES[e.section])), AMBER);
      else if (e.type === 'impact' && e.owner === player && e.target) {
        if (this.hitMark > 0.1 || e.breach) this.hard = e.breach || e.target.sections[e.section!]!.armor <= 0;
        this.hitMark = 0;
        if (e.breach) this.say('ARMOR BREACHED', '#fff');
        if (e.target === player.target && e.section) this.struck.set(e.section, { age: 0, breach: e.breach });
      }
      else if (e.type === 'impact' && e.target === player) {
        this.flash = Math.min(0.5, this.flash + e.spec.damage * 0.018);
        const m = player.mech;
        this.hits.push({ angle: bearing(m, e.owner.mech) - m.heading - m.torsoYaw, age: 0 });
        if (this.hits.length > 5) this.hits.shift();
      } else if ((e.type === 'destroyed' || e.type === 'disabled') && e.unit.team === 1) {
        this.killMark = 0;
        this.beaten = e.type !== 'disabled' ? 'TARGET DESTROYED' : e.cause === 'pilot' ? 'PILOT ELIMINATED' : e.cause === 'guns' ? 'TOWER DISARMED' : 'ENEMY SURRENDERED';
      }
    }
  }

  /** A short remark above the reticle */
  remark(text: string): void {
    this.say(text, AMBER);
  }

  private say(text: string, color: string): void {
    this.notice = { text: t(text), color, age: 0 };
  }

  clear(): void {
    this.c.clearRect(0, 0, this.w, this.h);
  }

  draw(s: HudState, dt: number): void {
    const { c, w, h } = this;
    this.time += dt;
    this.step = dt;
    this.clear();
    if (w === 0) return;
    // With another one waiting, a message stays only as long as it takes to read.
    const more = this.messages.some((m) => m.waits);
    for (const m of this.messages) if (!m.waits) m.age += more ? dt * Math.max(1, m.life / Math.max(5, m.text.length / 20)) : dt;
    this.messages = this.messages.filter((m) => m.age < m.life);
    for (const m of this.hits) m.age += dt;
    this.hits = this.hits.filter((m) => m.age < 1.2);
    for (const m of this.aims) m.age += dt;
    this.aims = this.aims.filter((m) => m.age < 1.1);
    this.hitMark += dt;
    this.killMark += dt;
    this.news += dt;
    this.stage.age += dt;
    this.ordered += dt;
    this.force.age += dt;
    this.notice.age += dt;
    for (const s of this.struck.values()) s.age += dt;
    this.fresh.clear();
    this.flash = Math.max(0, this.flash - dt * 1.4);

    if (s.intro !== null && s.intro < FLYOVER + DROP) {
      this.picture = null;
      this.titles(s.mission, s.intro);
      return;
    }
    if (s.outro !== null && s.outro > 1.5) {
      this.picture = null;
      this.ending(s.battle, s.outro - 1.5);
      return;
    }
    if (s.map) {
      this.map(s, s.map);
      return;
    }
    if (s.command) {
      paintCommand(this, s.battle, s.command, s.project, this.notice.age < 1 ? this.notice : null);
      this.radio(true);
      return;
    }
    if (s.aim) {
      this.support(s, s.aim);
      this.hush();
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
    this.inside = s.inside;
    this.shape = s.shape;
    const shielded = working(player, 'shield');
    if (shielded || cloaked(player)) {
      // A coloured rim shows from inside that the shield or the cloak works.
      const g = c.createRadialGradient(w / 2, h / 2, h * 0.5, w / 2, h / 2, w * 0.56);
      g.addColorStop(0, 'rgba(0,0,0,0)');
      g.addColorStop(1, shielded ? `rgba(60,140,255,${0.14 + 0.3 * (player.shield / SHIELD)})` : 'rgba(120,190,200,.3)');
      c.fillStyle = g;
      c.fillRect(0, 0, w, h);
    }
    c.globalAlpha = s.power;
    if (!player.shutdown && alive(player)) {
      this.markers(s);
      this.ownReticle = s.ownReticle;
      if (!s.ownReticle) dye(COMMON);
      this.reticle(battle, s.zoom);
      dye(this.color);
      this.compass(battle);
      if (battle.watched) this.stealth(battle);
      this.cable(battle);
    }
    this.turn++;
    this.paint('centre', s.inside, 2, 0, (r) => this.radar(r, battle));
    this.paint('left', s.inside, 4, 1, (r) => {
      this.picture = null;
      this.targetPanel(r, battle, s.power > 0.9 && s.intro === null);
    });
    this.paint('right', s.inside, 4, 3, (r) => this.status(r, battle, s.hints));
    this.paint('weapons', s.inside, 4, 1, (r) => this.weapons(r, battle));
    this.paint('tasks', s.inside, 4, 3, (r) => this.tasks(r, battle));
    const modes = [battle.covered && 'IN COVER', s.cruise && 'CRUISE', s.vision === 1 && 'NIGHT VISION', s.vision === 2 && 'THERMAL', player.silent && 'SNEAKING', player.lamp && 'HEADLIGHT', player.mech.cling ? 'CLIMBING' : player.mech.hang !== null ? 'ON THE CABLE' : player.mech.claws && 'CLIMBING', player.drowning > 0.5 && 'WATER IN THE CABIN', battle.ammo !== 'standard' && AMMO[battle.ammo].name, (battle.weather?.force ?? 0) > 0.5 && 'STORM', ...(['shield', 'cloak', 'repair', 'smoke'] as const).map((d) => working(player, d) && ({ shield: 'SHIELD', cloak: 'CLOAKED', repair: 'REPAIRING', smoke: 'SMOKE' } as const)[d]),
      battle.kit.working > 0 && SPECIALS[player.chassis.id as ChassisId].short, battle.contacts.scanning > 0 && 'SCANNING'].filter((m): m is Exclude<typeof m, false> => !!m);
    // From how near the cloak is of no use
    const near = cloaked(player) ? ` < ${Math.round(cloakReach(player))} m${battle.tracked ? '  ·  THEY KNOW WHERE YOU ARE, GET AWAY' : ''}` : '';
    if (modes.length) this.text(modes.map((m) => t(m)).join('  ·  ') + near, w / 2, h * 0.67, 9, AMBER, 'center');
    c.globalAlpha = 1;
    if (s.wheel) {
      this.chooser(battle, s.wheel.tool);
      this.hush();
    } else this.radio();
    this.warnings(battle);
    if (s.intro !== null) this.boot(s.intro - FLYOVER - DROP);
    if (s.speed) {
      const { fps, scale } = s.speed;
      this.text(`${Math.round(fps)} fps · ${Math.round(scale * 100)} %`, w - this.inset.right - 10, h * 0.315, 9.5, fps >= 50 ? GREEN : fps >= 30 ? AMBER : RED, 'right');
    }
  }

  // ---- Drawing helpers -----------------------------------------------------------------------

  text(message: string, x: number, y: number, size: number, color = GREEN, align: CanvasTextAlign = 'left', bold = false): void {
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

  line(color: string, width: number, ...p: number[]): void {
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

  /** Dark glass with a title bar; each cabin has its own kind. */
  private panel(r: Rect, title = '', color = PALE): void {
    const { c, trim } = this;
    c.fillStyle = GLASS;
    c.fillRect(r.x, r.y, r.w, r.h);
    c.fillStyle = trim === 'glass' ? ink(0.2) : BAR;
    if (trim === 'facet') {
      // Steps down towards the title like the plates of the hull
      const mid = r.x + r.w * 0.42;
      this.poly(BAR, r.x, r.y, r.x + r.w, r.y, r.x + r.w, r.y + 13, mid + 5, r.y + 13, mid, r.y + 11, r.x, r.y + 11);
      this.line(GREEN, 1, r.x, r.y + 11, mid, r.y + 11, mid + 5, r.y + 13, r.x + r.w, r.y + 13);
    } else c.fillRect(r.x, r.y, r.w, 12);
    if (trim === 'glass') this.line(GREEN, 1.2, r.x, r.y + 12.5, r.x + r.w, r.y + 12.5);
    else {
      // The outline keeps clear of the corners that the frame cuts off
      const [x, y, x1, y1, k] = [r.x + 0.5, r.y + 0.5, r.x + r.w - 0.5, r.y + r.h - 0.5, this.nook];
      this.line(ink(0.55, 0.88), 1, x + k, y, x1 - k, y, x1, y + k, x1, y1 - k, x1 - k, y1, x + k, y1, x, y1 - k, x, y + k, x + k, y);
    }
    if (!title) return;
    this.text(title, r.x + r.w - 5 - this.nook, r.y + 6.5, 9, color, 'right', true);
    if (trim !== 'arch') return;
    // Racing stripes before the title, where there is room for them
    const start = r.x + r.w - 5 - this.nook - c.measureText(t(title)).width - 28;
    if (start > r.x + 32) for (let i = 0; i < 3; i++) this.poly(ink(0.55), start + i * 6, r.y + 12, start + i * 6 + 3, r.y + 12, start + i * 6 + 7, r.y, start + i * 6 + 4, r.y);
  }

  /** Vertical bar made of blocks that fills from the bottom. */
  private column(x: number, y: number, w: number, h: number, value: number, color: (k: number) => string): void {
    const { c } = this;
    const n = Math.floor(h / 4);
    for (let i = 0; i < n; i++) {
      const k = (i + 0.5) / n;
      c.fillStyle = k <= value ? color(k) : FAINT;
      c.fillRect(x, y + h - (i + 1) * 4, w, 3);
    }
  }

  private bar(x: number, y: number, w: number, h: number, value: number, color: string): void {
    const { c } = this;
    c.fillStyle = FAINT;
    c.fillRect(x, y, w, h);
    c.fillStyle = color;
    c.fillRect(x, y, w * clamp(value, 0, 1), h);
  }

  /**
   * Draw one group of instruments. In the cockpit it is the picture on a screen, painted anew every
   * `every` frames; in the outside view it stands over the picture in the same place.
   */
  private paint(id: MonitorId, inside: boolean, every: number, phase: number, draw: (r: Rect) => void): void {
    const m = (inside ? this.layout : MONITORS)[id];
    const pad = 3;
    this.nook = inside ? this.cut * 0.7 : 0;
    if (!inside) {
      this.place = { x: m.x * this.w, y: m.y * this.h, w: m.w * this.w, h: m.h * this.h };
      draw({ x: this.place.x + pad, y: this.place.y + pad, w: this.place.w - pad * 2, h: this.place.h - pad * 2 });
      return;
    }
    if (this.turn % every !== phase && this.turn > 8) return;
    // As large as on an iPhone, whatever the size of the display
    const [w, h] = [(m.w * 402 * this.w) / this.h, m.h * 402];
    const canvas = this.screens[id];
    const over = this.c;
    const c = (this.c = canvas.getContext('2d')!);
    c.setTransform(canvas.width / w, 0, 0, canvas.height / h, 0, 0);
    c.globalAlpha = 1;
    c.fillStyle = this.glass;
    c.fillRect(0, 0, w, h);
    this.place = { x: 0, y: 0, w, h };
    draw({ x: pad, y: pad, w: w - pad * 2, h: h - pad * 2 });
    if (this.trim === 'tube') {
      // Lines of an old picture tube, darker towards the edges
      c.fillStyle = 'rgba(0,0,0,.13)';
      for (let y = 0; y < h; y += 2.5) c.fillRect(0, y, w, 1);
      const g = c.createRadialGradient(w / 2, h / 2, h * 0.45, w / 2, h / 2, w * 0.62);
      g.addColorStop(0, 'rgba(0,0,0,0)');
      g.addColorStop(1, 'rgba(0,0,0,.28)');
      c.fillStyle = g;
      c.fillRect(0, 0, w, h);
    }
    this.c = over;
    this.fresh.add(id);
  }

  // ---- Instruments ---------------------------------------------------------------------------

  private radar(r: Rect, b: Battle): void {
    const { c } = this;
    const { player } = b;
    const R = r.h / 2 - 2;
    const [cx, cy] = [r.x + r.w / 2, r.y + r.h / 2];
    const yaw = player.mech.heading + player.mech.torsoYaw;
    const range = b.radarRange;
    c.fillStyle = ink(0.6, 0.22);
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
    for (let i = 0; i < 6; i++) this.line(ink(0.3 - i * 0.05), 2, cx, cy, cx + Math.sin(sweep - i * 0.06) * R, cy - Math.cos(sweep - i * 0.06) * R);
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
    if (b.arena.woods) {
      c.fillStyle = 'rgba(255,120,30,.8)';
      for (const p of b.arena.woods.burning) {
        const [x, y, near] = spot(p);
        if (near) c.fillRect(x - 1.2, y - 1.2, 2.4, 2.4);
      }
    }
    if (b.structure) {
      const [x, y] = spot(b.structure);
      this.line(RED, 1.4, x - 4, y - 4, x + 4, y - 4, x + 4, y + 4, x - 4, y + 4, x - 4, y - 4);
      this.line('#fff', 1.2, x - 7, y, x, y - 7, x + 7, y, x, y + 7, x - 7, y);
    }
    // Radars, and the field in which each guard notices the player as he moves now
    const seen = signature(player);
    for (const r of b.radars) {
      if (r.building.dead) continue;
      const [x, y] = spot(r.building);
      const reach = (r.range * Math.min(1, seen * 1.25) * (player.modules.includes('jammer') ? 0.5 : 1)) / range * R;
      c.save();
      c.beginPath();
      c.arc(cx, cy, R, 0, 7);
      c.clip();
      c.setLineDash([3, 3]);
      c.strokeStyle = r.notice > 0.05 ? RED : AMBER;
      c.lineWidth = 1;
      c.beginPath();
      const angle = bearing(player.mech, r.building) - yaw;
      const far = (distance2d(player.mech, r.building) / range) * R;
      c.arc(cx - Math.sin(angle) * far, cy - Math.cos(angle) * far, reach, 0, 7);
      c.stroke();
      c.restore();
      this.poly(AMBER, x, y - 4, x + 3, y, x, y + 4, x - 3, y);
    }
    for (const u of b.units) {
      if (u.team === 0 || !b.contacts.live(u) || !u.ai || u.ai.sight <= 0 || u.ai.sight >= HUNTER) continue;
      const [x, y, near] = spot(u.mech);
      if (!near) continue;
      const reach = ((u.ai.alerted ? 1.8 : 1) * u.ai.sight * seen) / range * R;
      const look = -Math.PI / 2 - (u.mech.heading + u.mech.torsoYaw - yaw);
      c.fillStyle = u.target ? 'rgba(255,83,64,.32)' : u.ai.search > 0 ? 'rgba(255,192,74,.32)' : 'rgba(220,235,225,.17)';
      c.beginPath();
      c.moveTo(x, y);
      c.arc(x, y, Math.min(reach, R), look - 1.15, look + 1.15);
      c.fill();
    }
    for (const u of b.units) {
      if (u.player || !alive(u)) continue;
      const contact = u.team === 1 ? b.contacts.get(u) : null;
      if (u.team === 1 && !contact) continue;
      const [x, y, near] = spot(contact ?? u.mech);
      // Marked ones stay at the rim when they are farther away.
      if (!near && !contact?.marked) continue;
      const color = u.team === 0 ? (u.hologram !== null ? '#c8f0ff' : BLUE) : RED;
      const old = contact !== null && !b.contacts.live(u);
      c.globalAlpha = contact && old ? Math.max(0.25, 1 - contact.age / FADE) : 1;
      if (old) {
        c.strokeStyle = color;
        c.lineWidth = 1.2;
        c.strokeRect(x - 2.3, y - 2.3, 4.6, 4.6);
      } else if (contact && !contact.named) {
        // Heard or seen by the radar only: somebody is there
        c.fillStyle = color;
        c.beginPath();
        c.arc(x, y, 2.2, 0, 7);
        c.fill();
      } else if (u.chassis.kind === 'mech') this.poly(color, x, y - 3.8, x + 3.4, y + 3, x - 3.4, y + 3);
      else {
        c.fillStyle = color;
        c.fillRect(x - 2.3, y - 2.3, 4.6, 4.6);
      }
      c.globalAlpha = 1;
      if (contact?.marked) this.line('#fff', 1.2, x - 6, y, x, y - 6, x + 6, y, x, y + 6, x - 6, y);
      if (u === player.target) {
        c.strokeStyle = '#fff';
        c.lineWidth = 1;
        c.strokeRect(x - 5.5, y - 5.5, 11, 11);
      }
    }
    for (const s of b.infantry.squads) {
      if (!standing(s) || s.aboard || (s.team === 1 && s.seen > 3)) continue;
      const [x, y, near] = spot(s);
      if (!near) continue;
      c.fillStyle = s.team === 0 ? BLUE : RED;
      for (const [i, j] of [[0, -1.6], [-1.6, 1], [1.6, 1]] as const) c.fillRect(x + i - 0.6, y + j - 0.6, 1.2, 1.2);
    }
    // Only those that the player has called himself: nobody knows where the enemy has laid his.
    for (const m of b.mines) {
      if (m.team === 1) continue;
      const [x, y, near] = spot(m);
      c.fillStyle = '#fff';
      if (near) c.fillRect(x - 0.8, y - 0.8, 1.6, 1.6);
    }
    for (const d of b.decoys) {
      const [x, y, near] = spot(d);
      if (!near) continue;
      this.poly(AMBER, x, y - 3, x + 3, y, x, y + 3, x - 3, y);
      const k = (d.age / DECOY.gap) % 1;
      c.strokeStyle = `rgba(255,192,74,${0.8 * (1 - k)})`;
      c.lineWidth = 1.2;
      c.beginPath();
      c.arc(x, y, 3 + k * 9, 0, 7);
      c.stroke();
    }
    if (b.contacts.scanning > 0) {
      const wave = ((SCAN.time - b.contacts.scanning) * 0.8) % 1;
      c.strokeStyle = `rgba(160,255,190,${0.8 * (1 - wave)})`;
      c.lineWidth = 2;
      c.beginPath();
      c.arc(cx, cy, R * wave, 0, 7);
      c.stroke();
    }
    // On a narrow screen the numbers move in from the edge, and the range makes room for the speed.
    const tight = r.w < 150;
    this.text(`${range}`, cx + R * 0.74, cy + R * (tight ? -0.86 : 0.86), 8, GREEN);

    // Heat and jump jets to the left, speed to the right
    const heat = player.heat / player.heatCap;
    const [top, tall] = [r.y + 5, r.h - 22];
    const x = cx - R - 13;
    const hot = heat > 0.8 ? RED : heat > 0.55 ? AMBER : GREEN;
    this.column(x, top, 8, tall, heat, (k) => (k > 0.8 ? RED : k > 0.55 ? AMBER : GREEN));
    this.text(`${Math.round(40 + heat * 160)}°`, Math.max(x + 8, r.x + this.nook + 25), r.y + r.h - 8, 10, hot, 'right', heat > 0.8);
    if (player.mobility.jetTime > 0) this.column(x - 12, top, 6, tall, player.mech.fuel, () => '#3f7dff');
    const { speed } = player.mech;
    const pace = speed / (player.mobility.maxSpeed || 1);
    this.column(cx + R + 6, top, 8, tall, Math.abs(pace), () => (pace < 0 ? AMBER : GREEN));
    this.text(`${Math.round(Math.abs(speed) * 3.6)}`, tight ? r.x + r.w - this.nook - 22 : cx + R + 6, r.y + r.h - 8, 12, pace < -0.02 ? AMBER : GREEN, 'left', true);
    if (cx + R + 44 < r.x + r.w) this.text('km/h', cx + R + 19, top + tall - 5, 8, DIM);
  }

  private health(v: number): string {
    return v > 0.66 ? FIT : v > 0.33 ? AMBER : RED;
  }

  /** Outline of the real model, each part in the colour of its condition, fitted into a box. */
  private doll(u: Unit, box: Rect, struck?: Map<SectionId, { age: number; breach: boolean }>): void {
    const { c } = this;
    const shape = this.shape(u);
    if (!shape) return;
    const base = c.globalAlpha;
    const h = Math.min(box.h, box.w / shape.aspect);
    const w = h * shape.aspect;
    const [x, y] = [box.x + (box.w - w) / 2, box.y + (box.h - h) / 2];
    const show = (id: SectionId, color: string, alpha: number) => {
      const picture = dyed(shape, id, color);
      if (!picture) return;
      c.globalAlpha = base * alpha;
      c.drawImage(picture, x, y, w, h);
    };
    const whole = !u.sections.head;
    for (const id of ['ct', 'lt', 'rt', 'head', 'll', 'rl', 'la', 'ra'] as const) {
      const s = u.sections[id];
      if (!s || !shape.parts[id]) continue;
      const armor = whole ? condition(u) : s.armor / (s.maxArmor || 1);
      const dead = s.core <= 0;
      show(id, dead ? '#4a4a4a' : armor > 0.75 ? FIT : armor > 0.4 ? '#f0e040' : armor > 0 ? '#ff9a2c' : Math.sin(this.time * 9) > -0.2 ? '#ff4a30' : '#a02414', dead ? 0.35 : 1);
      const hit = struck?.get(id);
      const life = hit?.breach ? 0.9 : 0.28;
      if (hit && hit.age <= life) {
        c.globalCompositeOperation = 'lighter';
        show(id, '#ffffff', 1 - hit.age / life);
        c.globalCompositeOperation = 'source-over';
      }
    }
    c.globalAlpha = base;
  }

  /** Own mech: condition of every part, coolant, and what the D-pad does. */
  private status(r: Rect, b: Battle, hints: boolean): void {
    const u = b.player;
    const now = condition(u);
    this.panel(r, `${t(u.name)}  ${Math.round(now * 100)} %`, this.health(now));
    const coolant = u.coolant / (u.modules.includes('coolant') ? 2 : 1);
    if (hints) {
      if (r.h > r.w * 1.1) {
        // A tall screen: the mech above, the functions below
        const tall = r.h * 0.24;
        this.doll(u, { x: r.x + 6, y: r.y + 16, w: r.w - 12, h: tall });
        this.bar(r.x + 8, r.y + tall + 21, r.w - 16, 4, coolant, '#7fe4ff');
        this.directions({ x: r.x + 6, y: r.y + tall + 29, w: r.w - 10, h: r.h - tall - 31 }, b);
        return;
      }
      const wide = Math.min(44, r.w * 0.26);
      this.doll(u, { x: r.x + 4, y: r.y + 15, w: wide + 2, h: r.h - 33 });
      this.bar(r.x + 5 + this.nook, r.y + r.h - 7, wide - this.nook, 4, coolant, '#7fe4ff');
      this.text('COOL.', r.x + 5 + wide / 2, r.y + r.h - 13, 7.5, '#a8ecff', 'center');
      this.directions({ x: r.x + wide + 12, y: r.y + 14, w: r.w - wide - 14, h: r.h - 15 }, b);
      return;
    }
    this.doll(u, { x: r.x + 6, y: r.y + 15, w: r.w - 40, h: r.h - 18 });
    const x = r.x + r.w - 24;
    this.column(x, r.y + 17, 14, r.h - 34, coolant, () => '#7fe4ff');
    this.text('COOL.', r.x + r.w - 4, r.y + r.h - 9, 8, '#a8ecff', 'right');
  }

  private readonly ready = (m: Mount) => 1 - m.cooldown / (m.spec.cooldown + (m.spec.salvo - 1) * m.spec.interval);

  /** List of weapons with group, readiness and range. */
  private weapons(r: Rect, b: Battle): void {
    const { c } = this;
    const { player: u } = b;
    const { w } = r;
    const device = usesRightBumper() ? b.slots.y : null;
    this.panel(r);
    this.text(SET_NAMES[b.set]!, r.x + 42 + this.nook * 0.5, r.y + 6.5, 8.5, AMBER, 'left', true);
    this.text(setLabel(), r.x + 13 + this.nook * 0.5, r.y + 6.5, 8.5, AMBER, 'center', true);
    this.text('RANGE', r.x + w - 5 - this.nook, r.y + 6.5, 8.5, PALE, 'right');
    const distance = b.aimed ? b.aimDistance : u.target && alive(u.target) ? distance2d(u.target.mech, u.mech) : null;
    const inSet = GROUPS.flatMap((g) => b.mountOn(g) ?? []);
    // What no button fires would only take up room here.
    const { sets } = u.loadout!;
    const rest = u.mounts.filter((m) => !inSet.includes(m) && buttonOf(sets[1 - b.set]!, m.slot.id));
    const lines = [...inSet, ...rest];
    const step = Math.min(14, (r.h - 15) / (lines.length + (device ? 1 : 0)));
    const size = Math.min(10, step - 1);
    lines.forEach((m, i) => {
      const y = r.y + 13 + step * (i + 0.5);
      // Below the line: what the present set does not fire
      const active = i < inSet.length;
      if (i && i === inSet.length) this.line(FAINT, 1, r.x + 4, y - step / 2, r.x + w - 4, y - step / 2);
      const ok = mountAlive(u, m);
      const k = this.ready(m);
      const near = distance === null || distance <= m.spec.range;
      const color = !ok ? '#8a4a40' : !active ? (k < 1 ? '#7d6a2c' : DIM) : k < 1 ? AMBER : near ? GREEN : DIM;
      if (active) this.text(groupLabel(buttonOf(u.loadout!.sets[b.set]!, m.slot.id)!), r.x + 13, y, size - 0.5, color, 'center', true);
      c.fillStyle = FAINT;
      c.fillRect(r.x + 26, y - 4, 10, 8);
      c.fillStyle = color;
      if (ok) c.fillRect(r.x + 26, y + 4 - 8 * k, 10, 8 * k);
      this.text(m.barrels.length > 1 ? `${m.barrels.length}× ${m.spec.short}` : m.spec.short, r.x + 42, y, size, color);
      this.text(ok ? `${m.spec.range}` : 'LOST', r.x + w - 5, y, size - 0.5, ok && active && !near ? RED : color, 'right');
      if (!ok) this.line(color, 1, r.x + 41, y, r.x + w - 34, y);
    });
    if (!device) return;
    const y = r.y + 13 + step * (lines.length + 0.5);
    const { state, level, text } = toolState(b, device);
    const color = state === 'on' ? BLUE : state === 'waiting' ? AMBER : GREEN;
    this.text('Y', r.x + 13, y, size - 0.5, color, 'center', true);
    c.fillStyle = FAINT;
    c.fillRect(r.x + 26, y - 4, 10, 8);
    c.fillStyle = color;
    c.fillRect(r.x + 26, y + 4 - 8 * level, 10, 8 * level);
    this.text(TOOLS[device].name, r.x + 42, y, size, color);
    this.text(text, r.x + w - 5, y, size - 0.5, color, 'right');
  }

  /** The tool wheel: everything the mech can use besides its weapons, with what is left or how long it recharges. */
  private chooser(b: Battle, chosen: ToolId): void {
    const { c, w, h } = this;
    const tools = toolsOf(b.player);
    const [x, y, radius] = [w / 2, h / 2, Math.min(140, h * 0.33)];
    c.fillStyle = 'rgba(0,8,5,.68)';
    c.fillRect(0, 0, w, h);
    tools.forEach((id, i) => {
      const [dx, dy] = spoke(i, tools.length);
      const [bx, by] = [x + dx * radius * 1.5, y + dy * radius];
      const on = id === chosen;
      const { state, level, text } = toolState(b, id);
      const color = state === 'on' ? BLUE : state === 'ready' ? GREEN : AMBER;
      c.fillStyle = on ? '#3a3210' : 'rgba(4,24,14,.95)';
      c.fillRect(bx - 66, by - 19, 132, 38);
      c.strokeStyle = on ? AMBER : color;
      c.lineWidth = on ? 2.5 : 1;
      c.strokeRect(bx - 66, by - 19, 132, 38);
      toolSign(c, id, bx - 48, by, 25, on ? AMBER : color);
      this.text(TOOLS[id].name, bx - 31, by - 8, 10, on ? AMBER : '#fff', 'left', true);
      this.text(text, bx - 31, by + 7, 9.5, color);
      if (level < 1) this.bar(bx + 12, by + 5, 48, 4, level, color);
      // The button on which it lies
      const key = FIXED[id] ?? (id === b.slots.down ? '↓' : id === b.slots.y && usesRightBumper() ? 'HOLD Y' : null);
      if (!key) return;
      const long = Math.max(20, t(key).length * 5.6 + 9);
      c.fillStyle = id in FIXED ? '#2b4a3a' : AMBER;
      c.fillRect(bx + 66 - long, by - 27, long, 13);
      this.text(key, bx + 66 - long / 2, by - 20, 9.5, id in FIXED ? '#fff' : '#101408', 'center');
    });
    const { name, text } = TOOLS[chosen];
    c.fillStyle = 'rgba(2,14,9,.8)';
    c.fillRect(x - 125, y - 27, 250, 58);
    this.text(name, x, y - 14, 13, AMBER, 'center', true);
    this.text(text, x, y + 3, 9, PALE, 'center');
    const own = FIXED[chosen];
    this.text(own ? `${t('A: USE NOW')}  ·  ${t('ALWAYS ON')} ${t(own)}` : usesRightBumper() ? 'A: USE NOW  ·  ↓ OR Y: PUT IT THERE' : 'A: USE NOW  ·  ↓: PUT IT THERE', x, y + 20, 9, GREEN, 'center', true);
    if (!usesRightBumper()) this.text(`VIEW ${t('CAMERA')}`, x, h - this.inset.bottom - 8, 9, PALE, 'center');
  }

  /** Goals of the mission, and below them the wingman. */
  private tasks(r: Rect, b: Battle): void {
    this.panel(r, 'OBJECTIVES');
    const wing = b.crew || b.wingmen[0] || b.record.wingmenLost > 0;
    const row = { x: r.x + 1, y: r.y + r.h - 15, w: r.w - 2, h: 14 };
    // Flashes when an order has just been given
    this.c.fillStyle = !b.crew && this.ordered < 1.4 && Math.sin(this.ordered * 18) > 0 ? 'rgba(180,140,20,.9)' : BAR;
    if (b.crew || wing) this.c.fillRect(row.x, row.y, row.w, row.h);
    const text = { ...row, x: row.x + this.nook, w: row.w - this.nook * 2 };
    if (b.crew) this.team(text, b.crew);
    else if (wing) this.wingman(text, b);
    this.objectives({ x: r.x, y: r.y + 13, w: r.w, h: r.h - (wing ? 29 : 14) }, b);
  }

  /** How many of the engineers can work, and what they are doing. */
  private team(r: Rect, crew: Crew): void {
    const { count, size, site } = crew;
    const share = count / size;
    const doing = { aboard: crew.mending ? 'REPAIRING' : crew.plates > 0 ? t('PLATES {0} %', Math.ceil((crew.plates / CREW.plates) * 100)) : 'NO PLATES LEFT', come: 'COMING', work: 'WORKING', wait: 'WAITING' }[crew.order];
    this.text('TEAM', r.x + 5, r.y + 8, 9.5, PALE, 'left', true);
    this.text(`${count}/${size}`, r.x + Math.min(74, r.w * 0.5), r.y + 8, 9.5, share > 0.6 ? GREEN : share > 0.3 ? AMBER : RED, 'right', true);
    this.text(crew.order === 'work' && site ? `${t(site.name)} ${Math.round((site.worked / site.time) * 100)} %` : doing, r.x + r.w - 5, r.y + 8, r.w < 170 ? 8 : 9.5, PALE, 'right');
  }

  /** What the cable does, or would do to whatever is under the reticle */
  private cable(b: Battle): void {
    const { hook } = b;
    if (hook.work) {
      const text = { out: null, drag: 'DRAGGING: D-PAD ↓ LETS GO', rope: b.player.mech.airborne ? 'CABLE: STICK ↑ PULLS, ↓ LETS OUT, D-PAD ↓ LETS GO' : 'CABLE HOLDS: STICK ↑ PULLS, D-PAD ↓ LETS GO', over: null, hang: 'HANGING: STICK ↑↓, D-PAD ↓ LETS GO', yank: 'PULLING', tear: 'PULLING', topple: 'PULLING' }[hook.work];
      if (text) this.text(text, this.w / 2, this.h * 0.642, 10, AMBER, 'center', true);
      return;
    }
    if (this.errand(b)) return;
    // Looked up a few times each second; that is as fast as anybody reads.
    if (Math.abs(this.time - this.offered.at) > 0.12) this.offered = { at: this.time, text: this.cableOffer(b) };
    if (this.offered.text) this.text(this.offered.text, this.w / 2, this.h * 0.642, 10, GREEN, 'center', true);
  }

  private offered = { at: -1, text: '' };
  private cableOffer(b: Battle): string {
    const { hook } = b;
    if (hook.charge < 1 || !b.ready()) return '';
    const offer = hook.offer(b);
    const { mech, aim } = b.player;
    // Nobody would hang on a repair bay.
    if (b.aimedBuilding?.kind === 'bay' && !b.aimed) return '';
    // Everywhere on open ground the cable would find a hold; only a gap in between makes that worth a word.
    const gap = () => b.arena.ground((mech.x + aim.x) / 2, (mech.z + aim.z) / 2, mech.y) < Math.min(mech.y, aim.y) - 6;
    if (offer === 'TOO HEAVY' || (offer === 'CROSS' && !gap()) || (b.aimed && distance2d(b.aimed.mech, mech) > 70)) return '';
    // Nearly every building offers a hold; from afar that would only be noise.
    if (distance2d(aim, mech) > (offer === 'HANG' ? 45 : offer === 'CLIMB' ? 80 : 999)) return '';
    if (!offer) return hook.tooNear(b) ? t('STEP BACK TO USE THE CABLE') : '';
    const does = { DRAG: 'DRAG IT', CLIMB: 'PULL UP', HANG: 'HANG ON THE WALL', CROSS: 'SWING ACROSS', 'PULL DOWN': 'PULL IT DOWN', 'AIM HIGHER': 'AIM HIGHER', PULL: 'PULL IT HERE', 'TEAR OFF': 'TEAR IT OFF', BREAK: 'BREAK IT', 'TOWARDS IT': 'PULL TOWARDS IT' }[offer];
    return `${t('CABLE (HOLD ↓)')}: ${t(does)}`;
  }

  /** Work that the engineers or the mech itself can do here. Returns false when there is none. */
  private errand(b: Battle): boolean {
    const { crew } = b;
    const site = crew?.offer(b);
    const own = crew && b.sites.find((s) => s.open && !s.done && distance2d(s, b.player.mech) < LABOUR.reach && !(crew.order === 'work' && crew.site === s));
    const words = [own && `${t(own.name)} ${Math.round((own.worked / own.time) * 100)} %`, site && t('D-PAD ←: SEND THE TEAM')].filter(Boolean);
    if (words.length) this.text(words.join('  ·  '), this.w / 2, this.h * 0.642, 10, own ? GREEN : AMBER, 'center', true);
    return words.length > 0;
  }

  /** Name, condition and present order of the wingman, or of every mech of the lance in a cell of its own. */
  private wingman(r: Rect, b: Battle): void {
    const y = r.y + 8;
    const list = b.wingmen;
    const [u] = list;
    if (!u) {
      this.text('WINGMAN', r.x + 5, y, 9.5, PALE, 'left', true);
      this.text('LOST', r.x + r.w - 5, y, 9.5, RED, 'right', true);
    } else if (list.length === 1) {
      this.text(u.name === 'Wingman' ? u.chassis.name : u.name, r.x + 5, y, 9.5, PALE, 'left', true);
      this.text(`${Math.round(condition(u) * 100)} %`, r.x + Math.min(104, r.w * 0.62), y, r.w < 150 ? 8 : 9.5, this.health(condition(u)), 'right');
      this.text(b.lance.doing(u).toUpperCase(), r.x + r.w - 5, y, 9.5, PALE, 'right', true);
    } else {
      const wide = r.w / list.length;
      list.forEach((u, i) => {
        const x = r.x + i * wide;
        if (i) this.line(GLASS, 2, x, r.y, x, r.y + r.h);
        this.text(`${u.name[0]} ${b.lance.doing(u).toUpperCase()}`, x + wide / 2, y - 2, Math.min(9, wide / 5.4), PALE, 'center', true);
        this.bar(x + 4, r.y + r.h - 4, wide - 8, 2.5, condition(u), this.health(condition(u)));
      });
    }
  }

  /** Half of the width of the compass, which leaves room for the watch state before the weapons. */
  private compassHalf(b: Battle): number {
    const usual = Math.min(150, this.w * 0.17);
    return b.watched ? Math.min(usual, this.w * ((this.inside && this.layout.weapons.y < 0.4 ? this.layout : MONITORS).weapons.x - 0.5) - 12 - 68 - 12) : usual;
  }

  private compass(b: Battle): void {
    const { w } = this;
    const { mech, target } = b.player;
    const yaw = mech.heading + mech.torsoYaw;
    const y = this.inset.top + 13;
    const half = this.compassHalf(b);
    const scale = half / 0.95;
    const { trim } = this;
    // The tape follows the brow of the cabin: a point, an arch or a straight beam
    const bend = (x: number) => {
      const k = Math.abs(x - w / 2) / half;
      return !this.inside ? 0 : trim === 'facet' ? k * 7 : trim === 'arch' ? k * k * 8 : 0;
    };
    const steps = Array.from({ length: 13 }, (_, i) => w / 2 + (half + 6) * (i / 6 - 1));
    const slant = trim === 'block' || trim === 'facet' ? 8 : 0;
    this.poly('rgba(2,14,9,.45)', ...steps.flatMap((x) => [x, y - 10 + bend(x)]), ...[...steps].reverse().flatMap((x, i) => [x + (i === 0 ? -slant : i === 12 ? slant : 0), y + 14 + bend(x)]));
    if (trim === 'glass') this.line(ink(0.6), 1, w / 2 - half - 6, y + 14, w / 2 + half + 6, y + 14);
    if (trim === 'tube') for (const i of [-1, 1]) this.line(ink(0.6), 2, w / 2 + i * (half - 2), y - 10, w / 2 + i * (half + 6), y - 10, w / 2 + i * (half + 6), y + 14, w / 2 + i * (half - 2), y + 14);
    const view = ((-yaw * 180) / Math.PI + 3600) % 360;
    for (let d = Math.ceil((view - 55) / 5) * 5; d <= view + 55; d += 5) {
      const x = w / 2 + ((d - view) * Math.PI * scale) / 180;
      if (Math.abs(x - w / 2) > half) continue;
      const deg = (d + 360) % 360;
      if (deg % 45 === 0) this.text(['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][deg / 45]!, x, y - 2 + bend(x), 11, GREEN, 'center', true);
      else if (deg % 15 === 0) this.text(String(deg), x, y - 2 + bend(x), 8, DIM, 'center');
      this.line(DIM, 1, x, y + 7 + bend(x), x, y + bend(x) + (deg % 15 === 0 ? 12 : 10));
    }
    const mark = (angle: number, color: string) => {
      const x = w / 2 - clamp(wrapAngle(angle - yaw) * scale, -half, half);
      const low = y + bend(x);
      this.poly(color, x, low + 13, x - 4.5, low + 20, x + 4.5, low + 20);
    };
    mark(mech.heading, AMBER);
    for (const o of b.objectives) if (o.state === 'active' && o.marker) mark(bearing(mech, o.marker), o.bonus ? BLUE : '#fff');
    if (target) mark(bearing(mech, target.mech), RED);
    this.line('#fff', 1.5, w / 2, y - 10, w / 2, y - 5);
    const { woods } = b.arena;
    if (!woods || woods.wind.strength === 0) return;
    // Where the wind takes a fire, seen from the cockpit: up is ahead
    const [wx, wy, a] = [w / 2 - half - 20, y, woods.wind.heading - yaw];
    const p = (turn: number, r: number) => [wx - Math.sin(a + turn) * r, wy - Math.cos(a + turn) * r] as const;
    this.line('#9fd8ff', 1.6, ...p(Math.PI, 8), ...p(0, 6));
    this.poly('#9fd8ff', ...p(0, 9), ...p(0.9, 5), ...p(-0.9, 5));
    this.text('WIND', wx, wy + 15, 8, '#9fd8ff', 'center');
  }

  /** Beside the compass: how far the player can be noticed, and what the enemy knows. */
  private stealth(b: Battle): void {
    const { state, notice, signature } = b.watch;
    const x = this.w / 2 + this.compassHalf(b) + 12;
    const y = this.inset.top + 5;
    const color = state === 'hidden' ? GREEN : state === 'noticed' || state === 'searching' ? AMBER : RED;
    const blink = state === 'alarm' && Math.sin(this.time * 10) < 0;
    this.text(({ hidden: 'HIDDEN', noticed: 'NOTICED', searching: 'SEARCHING', spotted: 'SPOTTED', alarm: 'ALARM' } as const)[state], x, y + 4, 9.5, blink ? DIM : color, 'left', true);
    this.bar(x, y + 11, 68, 4, notice, color);
    // White: how far one can be seen in this moment
    this.bar(x, y + 17, 68, 3, signature / 1.6, '#dfe8e2');
  }

  /** What each direction of the D-pad does on a tap and on a hold, with what is left or how long it recharges. */
  private directions(r: Rect, b: Battle): void {
    const { c } = this;
    const { kit, player } = b;
    const special = SPECIALS[player.chassis.id as ChassisId];
    const wait = (k: number, reload: number) => (k < 1 ? ` ${Math.ceil((1 - k) * reload)}` : '');
    const lance = b.lance.roster(b).length > 0;
    const crew = b.crew && b.crewFirst ? { aboard: 'TEAM: BOARD', come: 'TEAM: RETURN', work: 'TEAM: WORK', wait: 'TEAM: GET OFF' }[b.crew.next(b)] : null;
    const { down } = b.slots;
    const [tool, hook] = [toolState(b, down), toolState(b, 'hook')];
    const tone = (ready: boolean, on = false) => (on ? BLUE : ready ? GREEN : AMBER);
    const rows: [number, number, string, string, string, string][] = [
      [0, -1, 'MARK', GREEN, `${t('SCAN')}${wait(kit.scan, SCAN.reload)}`, tone(kit.scan === 1, b.contacts.scanning > 0)],
      [1, 0, `${t('FLARES')} ${kit.flares}`, tone(kit.flares > 0, kit.flaring > 0), `${t(special.short)}${kit.working > 0 ? '' : wait(kit.special, special.reload)}`, tone(kit.special === 1, kit.working > 0)],
      [0, 1, tool.state === 'ready' ? TOOLS[down].name : `${t(TOOLS[down].name)} ${t(tool.text)}`, tone(tool.state === 'ready', tool.state === 'on'), hook.state === 'ready' ? TOOLS.hook.name : `${t(TOOLS.hook.name)} ${t(hook.text)}`, tone(hook.state === 'ready', hook.state === 'on')],
      !b.sparring ? [-1, 0, crew ?? (lance ? 'COMMAND' : '—'), crew || lance ? GREEN : DIM, 'COOLANT', '#7fe4ff']
        : [-1, 0, player.target ? (awake(player.target) ? 'CEASE FIRE' : 'FIGHT ME') : '—', player.target ? GREEN : DIM, 'COOLANT', '#7fe4ff'],
    ];
    const step = r.h / rows.length;
    rows.forEach(([dx, dy, tap, a, hold, z], i) => {
      const y = r.y + step * i;
      if (i) this.line(FAINT, 1, r.x, y, r.x + r.w, y);
      // A small cross with one arm lit
      for (const [i, j] of [[0, -1], [1, 0], [0, 1], [-1, 0], [0, 0]] as const) {
        c.fillStyle = i === dx && j === dy ? '#fff' : ink(0.28);
        c.fillRect(r.x + 7 + i * 4 - 1.8, y + step / 2 + j * 4 - 1.8, 3.6, 3.6);
      }
      const long = hold && `${t('HOLD')} ${t(hold)}`;
      const size = Math.min(11.5, step * 0.48, (r.w - 19) / (Math.max(9, long.length, t(tap).length) * 0.61));
      this.text(tap, r.x + 18, y + step * 0.29, size, a, 'left', true);
      if (!hold) return;
      this.text('HOLD', r.x + 18, y + step * 0.76, size * 0.8, DIM);
      this.text(hold, r.x + 18 + size * 0.8 * 0.61 * (t('HOLD').length + 0.7), y + step * 0.76, size, z);
    });
  }

  /** Picture of a drone in which bombs, mines or shells are aimed. */
  private support(s: HudState, aim: NonNullable<HudState['aim']>): void {
    const { c, w, h } = this;
    const { battle: b, project } = s;
    const { player } = b;
    const drone = new Drone(this, project, b.arena);
    const { left, high } = drone;
    const path: Drone['path'] = (...p) => drone.path(...p);
    drone.lens(this.time);

    // How far support reaches, and the way from the player to the place
    path(ring(player.mech, SUPPORT_CHARGES.range, 90), 'rgba(140,220,255,.35)', 1.2);
    c.setLineDash([5, 6]);
    path([player.mech, aim.cursor], 'rgba(140,220,255,.55)', 1.2, false);
    c.setLineDash([]);

    const ready = b.supportReady(aim.kind);
    const hit = b.inSupport(aim.kind, aim, aim.line);
    const razed = b.razed(aim.kind, aim, aim.line);
    const color = !ready ? '#9aa39c' : hit.length || razed.some((e) => e.falls) ? RED : AMBER;
    const fill = !ready ? 'rgba(150,160,150,.12)' : hit.length ? 'rgba(255,60,40,.2)' : 'rgba(255,192,74,.14)';
    const [sin, cos] = [Math.sin(aim.line), Math.cos(aim.line)];
    if (aim.kind === 'strike') {
      const half = ((BOMBS.count - 1) / 2) * BOMBS.spacing;
      const at = (along: number, side: number) => ({ x: aim.x - sin * along + cos * side, z: aim.z - cos * along - sin * side });
      const r = BOMBS.blast * 0.7;
      const steps = [-1, -0.6, -0.2, 0.2, 0.6, 1].map((k) => k * (half + r));
      path([...steps.map((k) => at(k, -r)), ...[...steps].reverse().map((k) => at(k, r))], color, 2, true, fill);
      // Arrows run in the direction of the flight
      for (let i = 0; i < 5; i++) {
        const k = -half - r + (((this.time * 0.5 + i / 5) % 1) * (half + r) * 2);
        path([at(k - 5, -r * 0.55), at(k, 0), at(k - 5, r * 0.55)], color, 2.4, false);
      }
      const lit = Math.floor(this.time * 9) % (BOMBS.count + 4);
      for (let i = 0; i < BOMBS.count; i++) path(ring(at((i - (BOMBS.count - 1) / 2) * BOMBS.spacing, 0), 2.2, 8), color, 1.2, true, i === lit ? '#fff' : fill);
      path([at(-half - 70, 0), at(-half - r - 4, 0)], 'rgba(255,255,255,.4)', 1.4, false);
    } else {
      const r = aim.kind === 'mines' ? MINES.radius : BARRAGE.spread;
      path(ring(aim, r), color, 2, true, fill);
      path(ring(aim, r * (0.3 + 0.7 * ((this.time * 0.7) % 1))), color, 1);
      for (let i = 0; i < 9; i++) {
        const p = { x: aim.x + Math.cos(i * 2.4) * r * Math.sqrt((i + 0.4) / 9), z: aim.z + Math.sin(i * 2.4) * r * Math.sqrt((i + 0.4) / 9) };
        path(ring(p, aim.kind === 'mines' ? 1.9 : 1.1, 6), color, 1.2, true, aim.kind === 'mines' ? color : '');
        // Horns, as on the pictogram: these lie and wait
        if (aim.kind === 'mines') for (let k = 0; k < 6; k++) path([{ x: p.x + Math.cos(k * 1.05) * 2, z: p.z + Math.sin(k * 1.05) * 2 }, { x: p.x + Math.cos(k * 1.05) * 3.4, z: p.z + Math.sin(k * 1.05) * 3.4 }], color, 1.6, false);
      }
    }

    // Buildings that it would hit
    for (const { building: o, falls, loss } of razed) {
      const [cw, sw, cd, sd] = [(o.w / 2) * o.cos, (o.w / 2) * o.sin, (o.d / 2) * o.sin, (o.d / 2) * o.cos];
      path([[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([i, j]) => ({ x: o.x + i! * cw + j! * cd, z: o.z - i! * sw + j! * sd })), falls ? '#fff' : AMBER, falls ? 2.4 : 1.6, true, falls ? 'rgba(255,60,40,.3)' : '');
      const at = drone.ground(o, o.h);
      if (at) this.text(`${t(o.name)} ${falls ? 'WILL FALL' : `WILL STAND, −${Math.max(1, Math.round(loss * 100))} %`}`, at[0], at[1] - 6, 8.5, falls ? '#fff' : AMBER, 'center', falls);
    }

    // Everybody who is known, in a box with name and distance
    for (const u of b.units) {
      if (!alive(u)) continue;
      const contact = u.team === 1 ? b.contacts.get(u) : null;
      if (u.team === 1 && !contact) continue;
      drone.box(u, contact ?? u.mech, u.team === 0 ? BLUE : hit.includes(u) ? '#fff' : RED, u.player ? 'YOU' : u.name, u.player);
    }

    const [x, y] = [w / 2, h / 2];
    drone.sight();
    this.text(`${Math.round(distance2d(player.mech, aim.cursor))} m`, x + 26, y + 16, 10, '#fff', 'left', true);
    this.text(t('TARGETS HIT: {0}', hit.length), x + 26, y + 29, 10, color, 'left', true);

    this.text('DRONE', left + 10, high + 14, 13, GREEN, 'left', true);
    if (Math.sin(this.time * 5) > 0) this.text('●', left + 64, high + 14, 10, RED);
    drone.compass(aim.view, left + 10, high + 29, GREEN);

    const wide = 206;
    s.supports.forEach((kind, i) => {
      const at = x + (i - (s.supports.length - 1) / 2) * (wide + 8) - wide / 2;
      const on = kind === aim.kind;
      c.fillStyle = on ? 'rgba(180,140,20,.8)' : GLASS;
      c.fillRect(at, high, wide, 34);
      toolSign(c, kind, at + 17, high + 17, 24, on ? '#fff' : GREEN);
      this.text(SUPPORT[kind].name, at + 34, high + 11, 10.5, on ? '#fff' : GREEN, 'left', true);
      const { kit } = b;
      const wait = kind === 'shells' ? (1 - kit.special) * SPECIALS.kondor.reload : kit.support ? 0 : SUPPORT_CHARGES.reload - kit.supportTimer;
      this.text(wait > 0 ? `${Math.ceil(wait)} s` : kind === 'shells' ? '1×' : `${kit.support}×`, at + wide - 8, high + 11, 10, wait > 0 ? AMBER : '#fff', 'right', true);
      c.font = `8px ${FONT}`;
      this.text(SUPPORT[kind].text, at + 34, high + 25, Math.min(8, (8 * (wide - 40)) / c.measureText(t(SUPPORT[kind].text)).width), on ? '#ffeec0' : DIM);
    });
    const keys: [string, string][] = aim.drawing
      ? [['RT', 'let go: call the strike'], ['L', 'draw the direction'], ['B', 'cancel']]
      : [['RT', aim.kind === 'strike' ? 'hold and draw the line' : aim.kind === 'mines' ? 'lay the mines' : 'call'], ...(aim.kind === 'strike' ? [['A', 'call along the view'] as [string, string]] : []), ['L', 'move'], ['R', 'turn, zoom'], ['X', 'next enemy'], ['← →', 'kind'], ['B', 'back']];
    drone.keys(keys);
    if (this.notice.age < 1.5) this.text(this.notice.text, x, y - 60, 11, this.notice.color, 'center', true);
  }

  /** The whole battlefield while the battle waits. */
  private map({ battle: b }: HudState, log: LogView): void {
    const { c, w, h } = this;
    c.fillStyle = 'rgba(3,8,6,.9)';
    c.fillRect(0, 0, w, h);
    const size = h - 24;
    const left = w - this.inset.right - size - 14;
    const spot = chart(c, b.arena, left, 12, size);
    const arrow = (x: number, y: number, yaw: number, k: number, color: string) => {
      const p = (a: number, r: number) => [x - Math.sin(yaw + a) * r * k, y - Math.cos(yaw + a) * r * k] as const;
      this.poly('rgba(0,0,0,.7)', ...p(0, 10), ...p(2.5, 8.5), ...p(-2.5, 8.5));
      this.poly(color, ...p(0, 8), ...p(2.5, 6.6), ...p(-2.5, 6.6));
    };
    const { player } = b;
    for (const o of b.objectives) {
      if (o.state !== 'active' || !o.marker) continue;
      const [x, y] = spot(o.marker);
      const color = o.bonus ? BLUE : AMBER;
      c.strokeStyle = color;
      c.lineWidth = 2;
      const pulse = 8 + Math.sin(performance.now() / 260) * 2;
      c.strokeRect(x - pulse, y - pulse, pulse * 2, pulse * 2);
      this.text(`${Math.round(distance2d(player.mech, o.marker))} m`, x, y + 17, 9.5, color, 'center', true);
      // Names of neighbours stand at different heights.
      if (o.label && !o.step) this.text(o.label, x, y - 16 - (b.objectives.indexOf(o) % 2) * 11, 9, color, 'center', true);
    }
    // Where the goal lies that is highlighted in the log
    const goals = chapters(b);
    const goal = log.tab === 'goals' ? goals[chosen(goals, log)] : null;
    if (goal?.marker) {
      const [x, y] = spot(goal.marker);
      c.strokeStyle = '#fff';
      c.lineWidth = 1.6;
      c.beginPath();
      c.arc(x, y, 15, 0, 7);
      c.stroke();
    }
    // Places where somebody could do something, with their names
    for (const s of b.sites) {
      if (s.done) continue;
      const [x, y] = spot(s);
      this.poly(s.open ? '#7dffa8' : 'rgba(125,255,168,.55)', x, y - 5, x + 5, y, x, y + 5, x - 5, y);
      this.text(s.name, x, y - 9, 9, '#7dffa8', 'center', true);
    }
    for (const p of b.panels) {
      if (p.door !== 'service' || p.console.dead || !p.known) continue;
      const [x, y] = spot(p.console);
      this.cross(x, y);
      this.text('REPAIR BAY', x, y - 13, 9, GREEN, 'center', true);
    }
    for (const r of b.radars) {
      if (r.building.dead) continue;
      const [x, y] = spot(r.building);
      c.setLineDash([4, 4]);
      c.strokeStyle = AMBER;
      c.lineWidth = 1;
      c.beginPath();
      c.arc(x, y, (r.range / (b.arena.edge * 2)) * size, 0, 7);
      c.stroke();
      c.setLineDash([]);
    }
    const named = (k: Contact) => {
      const [x, y] = spot(k);
      const mech = k.unit.chassis.kind === 'mech';
      c.globalAlpha = b.contacts.live(k.unit) ? 1 : 0.45;
      if (!k.named) this.poly(RED, x - 2, y - 2, x + 2, y - 2, x + 2, y + 2, x - 2, y + 2);
      else if (mech) arrow(x, y, k.unit.mech.heading, 0.8, RED);
      else this.poly(RED, x - 3.4, y - 3.4, x + 3.4, y - 3.4, x + 3.4, y + 3.4, x - 3.4, y + 3.4);
      if (k.marked) this.line('#fff', 1.4, x - 9, y, x, y - 9, x + 9, y, x, y + 9, x - 9, y);
      c.globalAlpha = 1;
    };
    for (const s of b.infantry.squads) {
      if (!standing(s) || s.aboard || (s.team === 1 && s.seen > 3)) continue;
      const [x, y] = spot(s);
      c.fillStyle = s.team === 0 ? BLUE : RED;
      for (const [i, j] of [[0, -2], [-2, 1.4], [2, 1.4]] as const) c.fillRect(x + i - 0.9, y + j - 0.9, 1.8, 1.8);
    }
    b.contacts.list.forEach(named);
    if (b.structure) {
      const [x, y] = spot(b.structure);
      this.line('#fff', 1.4, x - 9, y, x, y - 9, x + 9, y, x, y + 9, x - 9, y);
      this.text(b.structure.name, x, y - 14, 9, RED, 'center', true);
    }
    for (const u of b.units) {
      if (u.team !== 0 || !alive(u)) continue;
      const [x, y] = spot(u.mech);
      arrow(x, y, u.mech.heading + u.mech.torsoYaw, u.player ? 1.2 : 0.9, u.player ? '#fff' : BLUE);
    }
    this.text('N', left + size / 2, 21, 10, '#fff', 'center', true);
    const x = this.inset.left + 14;
    this.text('MISSION LOG', x, 21, 14, GREEN, 'left', true);
    this.text(`↑↓ ${t('read')} · B ${t('close')}`, left - 16, 21, 9.5, DIM, 'right');
    paintLog(this, b, log, { x: x - 4, y: 36, w: left - x - 12, h: h - 36 - 46 - this.inset.bottom * 0.4 }, FONT);
    const known = b.contacts.list.length;
    this.text(t('{0} enemies known, {1} marked', known, b.contacts.list.filter((k) => k.marked).length), x, h - 26 - this.inset.bottom * 0.4, 10, RED);
    this.text('Scan (hold D-pad ↑) and mark them (tap) to see more', x, h - 12 - this.inset.bottom * 0.4, 9, DIM);
  }

  private objectives(r: Rect, b: Battle): void {
    const { c } = this;
    // The largest letters with which everything fits; finished goals leave first.
    const main = b.objectives.find((o) => o.step && o.state === 'active');
    if (main) {
      // One field for each stage of the mission
      const wide = (r.w - 12) / main.steps!;
      for (let i = 0; i < main.steps!; i++) {
        c.fillStyle = i + 1 < main.step! ? GREEN : i + 1 === main.step ? AMBER : ink(0.25);
        c.fillRect(r.x + 6 + i * wide, r.y + 2, wide - 3, 3);
      }
      r = { ...r, y: r.y + 6, h: r.h - 6 };
    }
    let hints = true;
    let list = [...b.objectives].sort((p, q) => rank(p) - rank(q));
    let size = 10.5;
    let rows: { text: string; color: string; gap: number }[] = [];
    for (;;) {
      rows = [];
      c.font = `${size}px ${FONT}`;
      for (const o of list) {
        const color = o.state === 'done' ? DIM : o.state === 'failed' ? RED : o.bonus ? BLUE : o.step ? AMBER : GREEN;
        const far = o.state === 'active' && o.marker ? ` ${Math.round(distance2d(b.player.mech, o.marker))}\u00a0m` : '';
        let line = o.state === 'done' ? '✓' : o.state === 'failed' ? '✕' : o.bonus ? '◇' : '◆';
        let gap = size * 0.35;
        for (const word of `${t(o.text)}${o.progress && o.state === 'active' ? ` ${o.progress}` : ''}${far}`.split(' ')) {
          if (c.measureText(`${line} ${word}`).width > r.w - 12) {
            rows.push({ text: line, color, gap });
            gap = 0;
            line = ' ';
          }
          line += ` ${word}`;
        }
        rows.push({ text: line, color, gap });
        if (!hints || o !== main || !o.how) continue;
        // What to do about it, in a few words; the first to go when there is little room
        line = ' ';
        for (const word of t(o.how).split(' ')) {
          if (c.measureText(`${line} ${word}`).width > r.w - 12) {
            rows.push({ text: line, color: PALE, gap: 0 });
            line = ' ';
          }
          line += ` ${word}`;
        }
        rows.push({ text: line, color: PALE, gap: 0 });
      }
      const tall = rows.reduce((sum, v) => sum + size * 1.18 + v.gap, 0);
      if (tall + size * 0.4 <= r.h) break;
      if (hints && size <= 8.5) [hints, size] = [false, 10.5];
      else if (size > 7) size -= 0.5;
      else if (list.some((o) => o.state === 'done')) {
        list = list.filter((o) => o.state !== 'done');
        size = 10.5;
      } else if (list.some((o) => o.state === 'failed')) {
        list = list.filter((o) => o.state !== 'failed');
        size = 10.5;
      } else if (list.some((o) => o.bonus)) {
        // What has to be done counts more.
        list = list.filter((o) => !o.bonus);
        size = 10.5;
      } else break;
    }
    if (this.news < 1.2 && Math.sin(this.news * 20) > 0) this.line('#fff', 2, r.x + 2, r.y + 2, r.x + 2, r.y + r.h - 2);
    let y = r.y + size * 0.4;
    for (const { text, color, gap } of rows) {
      y += gap;
      this.text(text, r.x + 6, y + size * 0.4, size, color);
      y += size * 1.18;
    }
  }

  private targetPanel(r: Rect, b: Battle, live: boolean): void {
    const { c } = this;
    const { target } = b.player;
    if (!target || !alive(target)) {
      if (b.structure) this.structurePanel(r, b, b.structure);
      else this.panel(r, 'NO TARGET', DIM);
      return;
    }
    const contact = b.contacts.get(target);
    const { cycled } = b;
    this.panel(r, t(target.name).toUpperCase(), RED);
    if (cycled) this.text(`${cycled.index}/${cycled.count}`, r.x + 5 + this.nook, r.y + 6.5, 9, PALE, 'left', true);
    else if (contact?.marked) this.text('◇', r.x + 5 + this.nook, r.y + 6.5, 10, '#fff', 'left', true);
    if (contact && !b.contacts.live(target)) {
      this.text('CONTACT LOST', r.x + r.w / 2, r.y + r.h / 2, 11, Math.sin(this.time * 6) > 0 ? AMBER : DIM, 'center', true);
      this.text(t('last seen {0} m away', Math.round(distance2d(b.player.mech, contact))), r.x + r.w / 2, r.y + r.h / 2 + 15, 8.5, AMBER, 'center');
      return;
    }
    // On a tall screen the picture stands above the outline, otherwise beside it.
    const upright = r.h > r.w * 1.1;
    const box = upright ? { x: r.x + 4, y: r.y + 15, w: r.w - 8, h: (r.h - 34) * 0.52 } : { x: r.x + 4, y: r.y + 15, w: r.w * 0.5, h: r.h - 31 };
    if (live) {
      const { place } = this;
      c.clearRect(box.x, box.y, box.w, box.h);
      this.picture = { x: (box.x - place.x) / place.w, y: (box.y - place.y) / place.h, w: box.w / place.w, h: box.h / place.h };
    }
    c.strokeStyle = DIM;
    c.lineWidth = 1;
    c.strokeRect(box.x, box.y, box.w, box.h);
    this.doll(target, upright ? { x: r.x + 6, y: box.y + box.h + 4, w: r.w - 12, h: r.y + r.h - 18 - box.y - box.h } : { x: box.x + box.w + 3, y: r.y + 15, w: r.w * 0.5 - 10, h: r.h - 31 }, this.struck);
    const y = r.y + r.h - 7;
    const left = condition(target);
    this.text(`${Math.round(distance2d(b.player.mech, target.mech))} m`, box.x + this.nook, y, 9.5, GREEN);
    this.text(target.shutdown ? 'SHUT DOWN' : target.fallen !== null ? 'IMMOBILE' : `${Math.round(left * 100)} %`, r.x + r.w - 5 - this.nook, y, 9.5, target.shutdown || target.fallen !== null ? AMBER : this.health(left), 'right', true);
    if (b.player.mounts.some((m) => m.spec.shot === 'guided' && mountAlive(b.player, m))) {
      const locked = b.player.lock >= 1;
      this.bar(box.x + 46, y - 2, r.w - 96, 4, b.player.lock, locked ? RED : AMBER);
    }
  }

  /** The marked building: its outline, what is left of it, and who could be sent there. */
  private structurePanel(r: Rect, b: Battle, s: Building): void {
    const { c } = this;
    this.panel(r, t(s.name).toUpperCase(), RED);
    const [mid, foot] = [r.x + r.w / 2, r.y + 15 + (r.h - 58) * 0.88];
    const k = Math.min((r.w * 0.62) / Math.max(s.w, s.d), ((r.h - 58) * 0.72) / s.h, 6);
    const [w, h, d] = [(s.w * k) / 2, s.h * k, Math.min(12, s.d * k * 0.3)];
    c.fillStyle = 'rgba(255,83,64,.16)';
    c.fillRect(mid - w, foot - h, w * 2, h);
    this.line(RED, 1.5, mid - w, foot, mid - w, foot - h, mid + w, foot - h, mid + w, foot, mid - w, foot);
    this.line(RED, 1.2, mid - w, foot - h, mid - w + d, foot - h - d, mid + w + d, foot - h - d, mid + w + d, foot - d, mid + w, foot);
    this.line(RED, 1.2, mid + w, foot - h, mid + w + d, foot - h - d);
    const left = s.hp / s.maxHp;
    const low = r.y + r.h - 7;
    if (!b.crew?.count && !b.sparring && b.lance.roster(b).length) this.text('D-PAD ←: SEND YOUR UNITS', mid, low - 26, Math.min(9, r.w / 15.5), AMBER, 'center', true);
    this.bar(r.x + 6, low - 14, r.w - 12, 4, left, this.health(left));
    this.text(`${Math.round(distance2d(b.player.mech, s))} m`, r.x + 5 + this.nook, low, 9.5, GREEN);
    this.text(`${Math.ceil(left * 100)} %`, r.x + r.w - 5 - this.nook, low, 9.5, this.health(left), 'right', true);
  }

  /** Do not shoot: a circle and a slanting cross that reaches beyond it. */
  private crossed(x: number, y: number): void {
    const { c } = this;
    const R = 21;
    for (const [color, more] of [['rgba(255,255,255,.35)', 1.4], [FRIEND, 0]] as const) {
      c.strokeStyle = color;
      c.lineWidth = 1.7 + more;
      c.beginPath();
      c.arc(x, y, R, 0, 7);
      c.stroke();
      for (const i of [1, -1]) this.line(color, 3.2 + more, x - R, y - i * R, x + R, y + i * R);
    }
  }

  private wheel(b: Battle, x: number, y: number, color: string): void {
    const { c } = this;
    const { aimed } = b;
    const R = 21;
    if (!aimed && this.ownReticle && this.trim !== 'block') {
      this.sight(x, y, R, color);
      if (b.assisted) this.holding(x, y);
      return;
    }
    c.strokeStyle = color;
    c.lineWidth = aimed ? 2.6 : 1.7;
    c.beginPath();
    c.arc(x, y, R, 0, 7);
    c.stroke();
    const turn = aimed ? this.time * 1.6 : 0;
    for (let i = 0; i < 4; i++) {
      const a = turn + (i * Math.PI) / 2;
      const [s, k] = [Math.sin(a), Math.cos(a)];
      this.line(color, 1.3, x + k * 4, y + s * 4, x + k * R, y + s * R);
      if (!aimed) continue;
      const [e, f] = [a + Math.PI / 4 - 0.34, a + Math.PI / 4 + 0.34];
      this.poly(color, x + Math.cos(a + Math.PI / 4) * 12, y + Math.sin(a + Math.PI / 4) * 12, x + Math.cos(e) * R, y + Math.sin(e) * R, x + Math.cos(f) * R, y + Math.sin(f) * R);
    }
    c.fillStyle = color;
    c.fillRect(x - 1, y - 1, 2, 2);
    if (b.assisted) this.holding(x, y);
  }

  /** The assist is holding on: shots go to the marked unit. */
  private holding(x: number, y: number): void {
    for (const [i, j] of [[1, 1], [-1, 1], [1, -1], [-1, -1]] as const) this.line(AMBER, 1.5, x + i * 27, y + j * 19, x + i * 27, y + j * 27, x + i * 19, y + j * 27);
  }

  /** The reticle of a cabin while nothing is under it. All of them are of the same size, and over an enemy they give way to the red wheel. */
  private sight(x: number, y: number, R: number, color: string): void {
    const { c, trim } = this;
    c.fillStyle = color;
    c.fillRect(x - 1, y - 1, 2, 2);
    const arc = (from: number, to: number, r = R, width = 1.7) => {
      c.strokeStyle = color;
      c.lineWidth = width;
      c.beginPath();
      c.arc(x, y, r, from, to);
      c.stroke();
    };
    if (trim === 'facet') {
      // Two halves of a cut stone, open where the horizon runs
      const k = R * 0.45;
      for (const j of [-1, 1]) {
        this.line(color, 1.7, x - R, y + j * 4, x - R, y + j * k, x - k, y + j * R, x + k, y + j * R, x + R, y + j * k, x + R, y + j * 4);
        this.line(color, 1.3, x, y + j * 5, x, y + j * 13);
      }
      for (const i of [-1, 1]) this.line(color, 1.3, x + i * 5, y, x + i * 13, y);
    } else if (trim === 'arch') {
      // An open ring with wings
      arc(-0.35, Math.PI + 0.35);
      arc(-Math.PI / 2 - 0.55, -Math.PI / 2 + 0.55);
      for (const i of [-1, 1]) this.line(color, 1.5, x + i * R, y, x + i * (R + 9), y, x + i * (R + 12), y + 4);
      this.line(color, 1.3, x - 7, y + 7, x, y + 3, x + 7, y + 7);
    } else if (trim === 'glass') {
      // Thin, as projected on the glass of an aircraft
      arc(0, 7, R, 1.2);
      arc(0, 7, 4, 1);
      for (const [i, j] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) this.line(color, 1.5, x + i * (R - 5), y + j * (R - 5), x + i * (R + 4), y + j * (R + 4));
    } else {
      // Heavy corners and a cross
      for (const [i, j] of [[1, 1], [-1, 1], [1, -1], [-1, -1]] as const) this.line(color, 2.4, x + i * R, y + j * 10, x + i * R, y + j * R, x + i * 10, y + j * R);
      for (const [i, j] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) this.line(color, 1.5, x + i * 5, y + j * 5, x + i * 15, y + j * 15);
    }
  }

  /** Thin lines with a free middle, so that the part of the target stays visible, and the name of that part. */
  private crosshair(b: Battle, x: number, y: number, color: string): void {
    const { c } = this;
    for (const [i, j] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      this.line('rgba(0,0,0,.6)', 2.4, x + i * 6, y + j * 6, x + i * 34, y + j * 34);
      this.line(color, 1.1, x + i * 6, y + j * 6, x + i * 34, y + j * 34);
      for (const k of [14, 22, 30]) this.line(color, 1, x + i * k - j * 3, y + j * k - i * 3, x + i * k + j * 3, y + j * k + i * 3);
    }
    c.fillStyle = color;
    c.fillRect(x - 0.75, y - 0.75, 1.5, 1.5);
    if (!b.aimed || !b.aimedPart) return;
    const s = b.aimed.sections[b.aimedPart]!;
    this.text(`${t((b.aimed.chassis.kind === 'turret' && TOWER_PARTS[b.aimedPart]) || PARTS[b.aimedPart])} ${Math.round(((s.armor + s.core) / (s.maxArmor + s.maxCore)) * 100)} %`, x, y + 60, 10, AMBER, 'center', true);
  }

  /** The reticle changes with what lies under it: an enemy turns it red, with a name and a turning wheel. */
  private reticle(b: Battle, zoom: number): void {
    const { c } = this;
    const [x, y] = [this.w / 2, this.h / 2];
    const { player, aimed } = b;
    const friend = b.aimedFriend;
    const color = aimed ? RED : friend ? FRIEND : GREEN;
    if (zoom) {
      c.strokeStyle = ink(0.85, 0.88);
      c.lineWidth = 1.5;
      c.strokeRect(LENS.x * this.w, LENS.y * this.h, LENS.w * this.w, LENS.h * this.h);
      this.text(`${zoom}×`, (LENS.x + LENS.w) * this.w - 6, LENS.y * this.h + 9, 10, GREEN, 'right');
      this.text('SNIPER', LENS.x * this.w + 6, LENS.y * this.h + 9, 10, GREEN);
      this.text(b.followed ? 'R3 · FOLLOWING' : b.tracking ? 'R3 · NO TARGET TO FOLLOW' : 'R3 · MANUAL', LENS.x * this.w + 6, LENS.y * this.h + 22, 8.5, b.followed ? AMBER : b.tracking ? GREEN : DIM);
      if (b.followed) for (const [i, j] of [[1, 1], [-1, 1], [1, -1], [-1, -1]] as const) this.line(AMBER, 1.5, x + i * 44, y + j * 34, x + i * 44, y + j * 44, x + i * 34, y + j * 44);
      if (friend) this.crossed(x, y);
      else this.crosshair(b, x, y, color);
    } else if (friend) this.crossed(x, y);
    else this.wheel(b, x, y, color);
    const R = 21;
    // In the sniper mode the distance stands in the corner, where it does not cover the target.
    const far = b.aimDistance >= 1445 ? '---' : `${Math.round(b.aimDistance)} m`;
    if (zoom) this.text(far, (LENS.x + LENS.w) * this.w - 6, LENS.y * this.h + 22, 10, color, 'right');
    else this.text(far, x, y - R - 13, 9.5, color, 'center');
    const { aimedBuilding: house } = b;
    if (aimed) this.text(aimed.name, x, y + R + (zoom ? 26 : 12), 11, RED, 'center', true);
    else if (friend) {
      // Who it is, how it is, and what it has been told
      const name = friend === 'squad' ? t('INFANTRY') : friend.name;
      const does = friend === 'squad' || !friend.ai ? '' : ` · ${b.lance.doing(friend).toUpperCase()}`;
      this.text(friend === 'squad' ? name : `${name} ${Math.round(condition(friend) * 100)} %${does}`, x, y + R + (zoom ? 26 : 12), 11, BLUE, 'center', true);
    } else if (house && !house.dead) this.text(`${t(house.name)} ${Math.ceil((house.hp / house.maxHp) * 100)} %`, x, y + R + 12, 10, house.team === 1 ? AMBER : DIM, 'center');

    // One block for each button of the present set: full when ready, hollow when the target is too far away.
    for (const g of GROUPS) {
      const m = b.mountOn(g);
      if (!m || !mountAlive(player, m)) continue;
      const k = this.ready(m);
      const near = !aimed || m.spec.range >= b.aimDistance;
      // Left hand, right hand
      const column = g === 2 || g === 3 ? 0 : 1;
      const [bx, by] = [x + 40 + column * 20, y - 8 + (g > 2 ? 12 : 0)];
      c.fillStyle = FAINT;
      c.fillRect(bx, by, 18, 10);
      c.fillStyle = k < 1 ? AMBER : '#1fae48';
      if (near) c.fillRect(bx, by + 10 - 10 * k, 18, 10 * k);
      c.strokeStyle = near ? 'rgba(0,30,10,.8)' : RED;
      c.lineWidth = 1;
      c.strokeRect(bx, by, 18, 10);
      this.text(groupLabel(g), bx + 9, by + 5.5, 7.5, near ? '#fff' : RED, 'center', true);
    }
    if (this.force.age < 0.7) {
      c.globalAlpha = Math.min(1, (0.7 - this.force.age) * 4);
      this.text(`${Math.round(this.force.level * 100)} %`, x + 59, y + 33, 8.5, '#fff', 'center');
      this.bar(x + 40, y + 24, 38, 4, this.force.level, this.force.level > 0.97 ? RED : '#fff');
      c.globalAlpha = 1;
    }
    // Height of the aim at the left, twist of the torso against the legs below
    const { torsoYaw, torsoPitch } = player.mech;
    const { yawLimit, pitchUp, pitchDown } = player.chassis;
    this.line(DIM, 1.2, x - 44, y - 16, x - 44, y + 16);
    const py = y - (torsoPitch > 0 ? torsoPitch / pitchUp : torsoPitch / pitchDown) * 15;
    c.fillStyle = GREEN;
    c.fillRect(x - 48, py - 1.5, 8, 3);
    if (zoom) return this.marks(x, y);
    const ty = y + R + 24;
    this.line(DIM, 1.2, x - 26, ty, x + 26, ty);
    this.poly(GREEN, x - (torsoYaw / yawLimit) * 26, ty - 4, x - (torsoYaw / yawLimit) * 26 - 5, ty + 4, x - (torsoYaw / yawLimit) * 26 + 5, ty + 4);
    if (Math.abs(torsoYaw) > 0.12) this.text(t(torsoYaw < 0 ? 'TWISTED RIGHT {0}°' : 'TWISTED LEFT {0}°', Math.round(Math.abs(torsoYaw) * 57.3)), x, ty + 12, 8.5, DIM, 'center');

    this.marks(x, y);
  }

  /** Hits given and taken, around the reticle. */
  private marks(x: number, y: number): void {
    const { c } = this;
    const life = this.hard ? 0.42 : 0.26;
    if (this.hitMark < life) {
      c.globalAlpha = 1 - (this.hitMark / life) ** 2;
      const [from, to] = this.hard ? [9, 25] : [11, 21];
      for (const [i, j] of [[1, 1], [-1, 1], [1, -1], [-1, -1]] as const) {
        this.line('rgba(0,0,0,.7)', 6, x + i * from, y + j * from, x + i * to, y + j * to);
        this.line(this.hard ? '#ffb030' : '#fff', 3.4, x + i * from, y + j * from, x + i * to, y + j * to);
      }
      c.globalAlpha = 1;
    }
    if (this.killMark < 1.6) this.text(this.beaten, x, y - 62, 14, AMBER, 'center', true);
    else if (this.notice.age < 1.5) this.text(this.notice.text, x, y - 60, 11, this.notice.color, 'center', true);
    for (const e of this.hits) {
      c.strokeStyle = `rgba(255,70,40,${1 - e.age / 1.2})`;
      c.lineWidth = 5;
      const a = -Math.PI / 2 - e.angle;
      c.beginPath();
      c.arc(x, y, 86, a - 0.25, a + 0.25);
      c.stroke();
    }
    for (const e of this.aims) {
      // Closes while they take aim
      const a = -Math.PI / 2 - e.angle;
      const half = 0.1 + 0.3 * (1 - e.age / 1.1);
      c.strokeStyle = AMBER;
      c.lineWidth = 2;
      c.beginPath();
      c.arc(x, y, 95, a - half, a + half);
      c.stroke();
    }
  }

  private cross(x: number, y: number): void {
    const { c } = this;
    c.fillStyle = 'rgba(0,0,0,.6)';
    c.fillRect(x - 7, y - 7, 14, 14);
    c.fillStyle = GREEN;
    c.fillRect(x - 5, y - 1.7, 10, 3.4);
    c.fillRect(x - 1.7, y - 5, 3.4, 10);
  }

  private markers({ battle: b, project, zoom }: HudState): void {
    const { c, w, h } = this;
    const { player } = b;
    // A scan finds buried mines. They are marked here only, never on the map.
    if (b.contacts.scanning > 0) for (const m of b.mines) {
      const p = m.team === 1 && distance2d(m, player.mech) < FIELD.scan ? project({ x: m.x, y: m.y + 0.4, z: m.z }) : null;
      if (!p) continue;
      const [x, y] = [p.x * w, p.y * h];
      this.poly(RED, x, y - 4, x + 4, y, x, y + 4, x - 4, y);
    }
    for (const o of b.objectives) {
      if (o.state !== 'active' || !o.marker) continue;
      const p = project({ x: o.marker.x, y: b.arena.terrain.height(o.marker.x, o.marker.z) + 16, z: o.marker.z });
      const color = o.bonus ? BLUE : AMBER;
      if (!p || p.x < 0.02 || p.x > 0.98 || p.y < 0.1) {
        // Where to turn to
        if (o.bonus || zoom) continue;
        const a = wrapAngle(bearing(player.mech, o.marker) - player.mech.heading - player.mech.torsoYaw);
        const d = Math.sin(a) < 0 ? 1 : -1;
        if (Math.abs(a) < 0.5) continue;
        const [ex, ey] = [d > 0 ? w - Math.max(this.inset.right, 10) - 20 : Math.max(this.inset.left, 10) + 20, h * 0.46];
        const m = Math.sin(this.time * 5) * 2;
        this.poly(AMBER, ex + d * (9 + m), ey, ex + d * m, ey - 8, ex + d * m, ey + 8);
        this.text(`${Math.round(distance2d(player.mech, o.marker))} m`, ex, ey + 17, 9, AMBER, 'center');
        continue;
      }
      const [x, y] = [p.x * w, Math.min(p.y * h, h * 0.68)];
      if (zoom && p.x > LENS.x && p.x < LENS.x + LENS.w && y > LENS.y * h && y < (LENS.y + LENS.h) * h) continue;
      this.poly(color, x, y, x - 5, y - 8, x + 5, y - 8);
      // Not over the distance above the reticle
      if (Math.abs(x - w / 2) > 46 || Math.abs(y - h / 2) > 60) this.text(`${Math.round(distance2d(player.mech, o.marker))} m`, x, y - 15, 9, color, 'center');
      // The name stands above the reticle rather than on it
      if (o.label && !zoom) this.text(o.label, x, Math.abs(x - w / 2) < 100 && Math.abs(y - h / 2) < 90 ? h / 2 - 66 : y - 26, 9, color, 'center', true);
    }
    for (const p of b.panels) {
      // Repair bays, once the commander has spoken of them or they are near
      const far = distance2d(p.console, player.mech);
      if (p.door !== 'service' || p.console.dead || zoom || (!p.known && far > 120)) continue;
      const q = project({ x: p.console.x, y: p.console.y + p.console.h + 3, z: p.console.z });
      if (!q || q.x < 0.02 || q.x > 0.98) continue;
      const [x, y] = [q.x * w, clamp(q.y * h, this.inset.top + 52, h * 0.68)];
      this.cross(x, y);
      this.text(`${t('REPAIR BAY')} ${Math.round(far)} m`, x, y - 13, 9, GREEN, 'center', true);
    }
    if (b.structure && !zoom) {
      // Corners around the marked building, which show through hills
      const { x, y, z, w: wide, d, h: tall } = b.structure;
      const r = Math.max(wide, d) / 2;
      const [mid, top, foot] = [y + tall / 2, y + tall, y].map((at) => project({ x, y: at, z }));
      const away = distance2d(b.structure, player.mech);
      if (mid && top && foot && mid.x > 0 && mid.x < 1) {
        const [px, high, low] = [mid.x * w, top.y * h - 4, foot.y * h + 4];
        const half = clamp(((low - high) * r) / tall, 9, w * 0.3);
        const k = Math.min(12, half * 0.5, (low - high) * 0.4);
        for (const [i, at, j] of [[1, high, 1], [-1, high, 1], [1, low, -1], [-1, low, -1]] as const) this.line(RED, 1.8, px + i * half, at + j * k, px + i * half, at, px + i * (half - k), at);
        if (Math.abs(px - w / 2) > 60 || Math.abs(high - h / 2) > 60) this.text(`${t(b.structure.name)} ${Math.round(away)} m`, px, Math.max(high - 9, this.inset.top + 44), 9, RED, 'center', true);
      }
    }
    for (const s of b.infantry.squads) {
      // Squads that somebody sees: a thin bar for each person that still stands
      const n = standing(s);
      const d = distance2d(s, player.mech);
      if (!n || s.aboard || (s.team === 1 ? s.seen > 3 : d > 220) || zoom) continue;
      const p = project({ x: s.x, y: b.arena.terrain.height(s.x, s.z) + 4, z: s.z });
      if (!p || p.x < 0 || p.x > 1) continue;
      const color = s.team === 0 ? BLUE : RED;
      c.globalAlpha = s.team === 0 ? 0.6 : 0.9;
      for (let i = 0; i < n; i++) this.line(color, 1.2, p.x * w + (i - (n - 1) / 2) * 2.6, p.y * h - 4, p.x * w + (i - (n - 1) / 2) * 2.6, p.y * h);
      c.globalAlpha = 1;
      if (s.team === 1 && b.guarded && s.notice >= CURIOUS) this.text(s.target ? '!' : '?', p.x * w, p.y * h - 8, 10, s.target ? RED : AMBER, 'center', true);
    }
    for (const u of b.units) {
      if (u.player || !alive(u) || (u.team === 0 && distance2d(u.mech, player.mech) > b.radarRange)) continue;
      const contact = u.team === 1 ? b.contacts.get(u) : null;
      if (u.team === 1 && !contact) continue;
      const old = contact !== null && !b.contacts.live(u);
      const mid = old ? { x: contact!.x, y: contact!.y + u.chassis.height * 0.5, z: contact!.z } : centre(u);
      if (old && u !== player.target) {
        // Where it was seen last
        const p = project(mid);
        if (!p || zoom) continue;
        c.globalAlpha = Math.max(0.2, 0.8 * (1 - contact!.age / FADE));
        this.text('?', p.x * w, p.y * h, 13, RED, 'center', true);
        c.globalAlpha = 1;
        continue;
      }
      const target = u === player.target;
      // Whoever is in the zoom window is marked there; the ordinary view behind it is covered.
      const near = zoom ? project(mid, true) : null;
      const lens = near !== null && near.x > LENS.x && near.x < LENS.x + LENS.w && near.y > LENS.y && near.y < LENS.y + LENS.h;
      const p = lens ? near : project(mid);
      if (zoom && !lens && p && p.x > LENS.x && p.x < LENS.x + LENS.w && p.y > LENS.y && p.y < LENS.y + LENS.h) continue;
      if (target && (!p || p.x < 0 || p.x > 1 || p.y < 0 || p.y > 1)) {
        // Arrow towards a target outside the view
        const a = wrapAngle(bearing(player.mech, mid) - player.mech.heading - player.mech.torsoYaw);
        const sx = -Math.sin(a);
        // A big arrow at the side of the screen, with name and distance
        const right = sx > 0;
        const x = right ? w - Math.max(this.inset.right, 10) - 34 : Math.max(this.inset.left, 10) + 34;
        const y = h * 0.35;
        const [d, m] = [right ? 1 : -1, Math.sin(this.time * 7) * 2];
        this.poly(RED, x + d * (16 + m), y, x + d * m, y - 15, x + d * (m - 7), y - 15, x + d * (m + 6), y, x + d * (m - 7), y + 15, x + d * m, y + 15);
        this.text(u.name, x, y + 26, 9.5, RED, 'center', true);
        this.text(`${Math.round(distance2d(player.mech, u.mech))} m`, x, y + 38, 9, RED, 'center');
        continue;
      }
      if (!p) continue;
      const base = old ? contact!.y : u.mech.y;
      const top = project({ x: mid.x, y: base + u.chassis.height * 1.08, z: mid.z }, lens);
      const foot = project({ x: mid.x, y: base, z: mid.z }, lens);
      if (!top || !foot) continue;
      const size = Math.max(16, Math.abs(foot.y - top.y) * h);
      const [x, y] = [p.x * w, ((top.y + foot.y) / 2) * h];
      const color = u.team === 0 ? BLUE : RED;
      // Above everything else that stands over it
      if (u.team === 1 && u.shutdown) this.text('SHUT DOWN', x, Math.max(this.inset.top + 40, y - size * 0.62 - (contact?.marked ? (u.ai && u.ai.sight < HUNTER ? 55 : 37) : 26)), 9.5, '#8fd0ff', 'center', true);
      if (contact?.marked) {
        // A tag above it that shows through hills and houses
        const at = y - size * 0.62 - (u.ai && u.ai.sight < HUNTER ? 28 : 10);
        this.poly('rgba(0,0,0,.55)', x, at - 8, x + 8, at, x, at + 8, x - 8, at);
        this.line('#fff', 1.6, x, at - 6, x + 6, at, x, at + 6, x - 6, at, x, at - 6);
        this.poly(RED, x, at - 3.5, x + 3.5, at, x, at + 3.5, x - 3.5, at);
        if (!target) this.text(`${Math.round(distance2d(u.mech, player.mech))} m`, x, at - 14, 8.5, '#fff', 'center');
      }
      // Suspicion fills up above whoever has noticed something.
      const notice = u.team === 1 && u.ai && u.ai.sight < HUNTER ? (u.target ? 1 : u.ai.notice) : 0;
      if (notice > 0.05) {
        const top = y - size * 0.62 - 12;
        const tone = u.target ? RED : notice >= CURIOUS ? AMBER : '#dfe8e2';
        this.poly('rgba(0,0,0,.55)', x, top - 8, x + 6, top, x, top + 8, x - 6, top);
        c.save();
        c.beginPath();
        c.rect(x - 7, top + 8 - 16 * notice, 14, 16 * notice);
        c.clip();
        this.poly(tone, x, top - 7, x + 5, top, x, top + 7, x - 5, top);
        c.restore();
        // What it is doing about it: it sees somebody, or it is looking
        const ai = u.ai!;
        if (u.target || ai.search > 0) this.text(u.target ? '!' : '?', x + 12, top + 4, 11, tone, 'center', true);
        // About to warn the others by radio
        if (!u.target && ai.word > 0) {
          c.strokeStyle = AMBER;
          c.lineWidth = 2;
          c.beginPath();
          c.arc(x, top, 11, -Math.PI / 2, -Math.PI / 2 + 6.283 * (1 - ai.word / ALERT.word));
          c.stroke();
        }
      }
      if (target) {
        const [a, d] = [size * 0.52, size * 0.56];
        const k = Math.min(12, size * 0.25);
        for (const [i, j] of [[1, 1], [-1, 1], [1, -1], [-1, -1]] as const) this.line(color, 1.8, x + i * a, y + j * (d - k), x + i * a, y + j * d, x + i * (a - k), y + j * d);
        // Aim here to hit a moving target with the slowest cannon.
        const speeds = player.mounts.filter((m) => m.spec.speed > 0 && m.spec.type !== 'missile' && mountAlive(player, m)).map((m) => m.spec.speed);
        if (speeds.length && Math.abs(u.mech.speed) > 1) {
          const ahead = project(b.leadPoint(player.mech, u, Math.min(...speeds)), lens);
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
      } else if (u.team === 0 || !contact?.marked) this.poly(color, x, y - size * 0.6, x - 4, y - size * 0.6 - 6, x + 4, y - size * 0.6 - 6);
      if (u.team === 0 && !lens && u !== b.aimedFriend) this.text(u.name, x, y - size * 0.6 - 13, 9, BLUE, 'center');
    }
  }

  // ---- Messages ------------------------------------------------------------------------------

  /** `above` keeps to the upper edge, so that the ground stays free. */
  /** The view from above and the tool wheel need the room of the radio: its messages wait and go on afterwards. */
  private hush(): void {
    for (const m of this.messages) m.waits = true;
  }

  private radio(above = false): void {
    const { c, w } = this;
    let y = this.inset.top + (above ? 32 : 50);
    const { step, steps, text, age } = this.stage;
    if (age < 5 && !above) {
      // The new goal in large letters, then the radio below it
      c.globalAlpha = Math.min(1, age * 4, (5 - age) * 1.5);
      const words = t(text).toUpperCase();
      c.font = `bold 15px ${FONT}`;
      const size = Math.min(15, (15 * (w * 0.4 - 24)) / c.measureText(words).width);
      const wide = Math.max(150, (c.measureText(words).width * size) / 15 + 36) * Math.min(1, age * 5);
      c.fillStyle = 'rgba(2,14,9,.72)';
      c.fillRect(w / 2 - wide / 2, y - 9, wide, 38);
      c.fillStyle = AMBER;
      c.fillRect(w / 2 - wide / 2, y - 9, wide, 1.5);
      c.fillRect(w / 2 - wide / 2, y + 27.5, wide, 1.5);
      if (age > 0.18) {
        if (steps > 1) this.text(t('GOAL {0} OF {1}', step, steps), w / 2, y + 0.5, 9, AMBER, 'center', true);
        this.text(words, w / 2, y + 16, size, '#fff', 'center', true);
      }
      c.globalAlpha = 1;
      y += 45;
    }
    // Its time runs only while it can be read.
    const { hint } = this;
    if (hint.text && !this.messages.length && age >= 5 && (hint.age += this.step) > 7) hint.text = '';
    const said: Message[] = this.messages.length || !hint.text || age < 5 ? this.messages : [{ text: t(hint.text), age: hint.age, life: 7 }];
    for (const m of said) {
      c.globalAlpha = Math.min(1, (m.life - m.age) * 1.5);
      c.font = `11px ${FONT}`;
      // Two lines when the message would run under the target panel.
      const space = Math.min(above ? 480 : 330, (w / 2 - Math.max(this.inset.left, this.inset.right) - (above ? 175 : 200)) * 2);
      const lines = [''];
      for (const word of m.text.split(' ')) {
        const longer = `${lines.at(-1)} ${word}`.trim();
        if (lines.at(-1) && c.measureText(longer).width + 22 > space) lines.push(word);
        else lines[lines.length - 1] = longer;
      }
      const width = Math.max(...lines.map((l) => c.measureText(l).width)) + 22;
      const height = lines.length * 14 + 4;
      m.waits = m !== said[0] && y - 9 + height > this.h * 0.43;
      if (m.waits) break;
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

  private warnings(b: Battle): void {
    const u = b.player;
    const { w, h } = this;
    const blink = Math.sin(this.time * 11) > -0.3;
    if (!alive(u)) return;
    if (u.shutdown) {
      this.text('EMERGENCY SHUTDOWN', w / 2, h * 0.42, 22, RED, 'center', true);
      this.text('Reactor cooling, restart is automatic', w / 2, h * 0.42 + 22, 11, AMBER, 'center');
    } else if (blink) {
      const { incoming } = b;
      if (incoming !== null) this.text(t('INCOMING MISSILES {0} m', Math.round(incoming)), w / 2, h * 0.24, 13, RED, 'center', true);
      if (b.arena.woods && b.arena.woods.hot(u.mech.x, u.mech.z) > 0.08) this.text('FIRE, GET OUT', w / 2, h * 0.6, 12, RED, 'center', true);
      if (u.heat > u.heatCap * 0.8) this.text('OVERHEATING', w / 2, h * 0.635, 14, RED, 'center', true);
      else if (u.sections.ct!.armor <= 0) this.text('TORSO EXPOSED', w / 2, h * 0.635, 12, RED, 'center', true);
    }
  }

  private boot(time: number): void {
    const lines = ['REACTOR .......... ONLINE', 'SENSORS .......... ONLINE', 'WEAPONS .......... ONLINE', 'TORSO ............ UNLOCKED', 'ALL SYSTEMS NOMINAL'];
    this.c.globalAlpha = Math.min(1, (BOOT - time) * 2);
    lines.forEach((l, i) => {
      const shown = t(l).slice(0, Math.max(0, Math.floor((time - REPORTS[i]!) * 60)));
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
    const { fatal } = b.record;
    if (fatal) {
      this.text(`${t('Destroyed')}: ${t(fatal.part)}`, this.w / 2, this.h * 0.24 + 32, 15, '#fff', 'center', true);
      this.text(`${t(fatal.by)}  ·  ${t(fatal.weapon)}`, this.w / 2, this.h * 0.24 + 52, 12, AMBER, 'center');
    }
    this.c.globalAlpha = 1;
  }
}
