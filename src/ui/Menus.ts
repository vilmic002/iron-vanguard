import { PAINTS } from '../gfx/mechShapes';
import { SPECIALS } from '../sim/abilities';
import { SMOOTH, type Measured, type Verdict } from './Benchmark';
import { DIFFICULTIES, buy, type Save, type Settlement } from '../sim/campaign';
import { CHASSIS, CHASSIS_IDS, SECTION_NAMES, type ChassisId, type Hardpoint } from '../sim/chassis';
import {
  BASE_SINKS, ENGINES, GEAR, GEAR_IDS, MAX_EXTRA_SINKS, MODULES, MODULE_IDS, freeTons, mechStats, playerLoadout, problems, usedTons, weaponsFor,
  type GearId, type Loadout, type ModuleId,
} from '../sim/loadout';
import { t } from '../i18n';
import { controllerPicture } from './controller';
import { MISSIONS, MISSION_IDS, THREATS, type MissionId } from '../sim/missions';
import { Btn } from '../input/gamepad';
import { GROUP_ORDER, TRIGGERS, groupLabel, setLabel } from '../input/layout';
import { GROUPS, SET_NAMES, assign, buttonOf, defaultSets, place, tidy, unused, type Group } from '../sim/sets';
import { createArena } from '../sim/missions';
import { chart } from './chart';
import type { WeaponLine } from '../sim/battle';
import { WEAPONS, type SlotType, type WeaponId } from '../sim/weapons';
import type { Direction } from '../input/InputManager';
import { ASSISTS, COMPUTERS, QUALITIES, SENSITIVITIES, type Settings } from './settings';
import { VERSION } from '../version';

export type Page = 'controls' | 'title' | 'missions' | 'brief' | 'lab' | 'settings' | 'pause' | 'result' | 'loading' | 'test' | 'none';

export interface MenuHost {
  save: Save;
  settings: Settings;
  /** Picture size in use, for example 1748×804 */
  resolution(): string;
  /** Measure what the device can do, and the last results */
  test(): void;
  tested(): { results: readonly Measured[]; verdicts: readonly Verdict[] } | null;
  /** Let the computer voice speak */
  sample(): void;
  store(): void;
  launch(id: MissionId, loadout?: Loadout): void;
  resume(): void;
  leave(): void;
  click(kind: 'move' | 'ok' | 'no'): void;
  report(): string;
}

/** What a focusable row does. `change` reacts to left and right, `press` to confirm. */
interface Control {
  press?: () => void;
  change?: (by: number) => void;
  /** Secondary action on X */
  extra?: () => void;
  /** Explanation shown while the control is highlighted */
  info?: () => string;
  /** Place of the weapon, to show its buttons */
  slot?: string;
  /** The mech as it would be after choosing this part */
  trial?: () => Loadout;
  /** Runs when the highlight arrives here */
  enter?: () => void;
}

/** Where a part is being put: a hardpoint by its name, or a socket for a module or a tool by its number */
interface Place {
  what: string | number;
  tool: boolean;
}

/** What a button of the controller does on a page. Shown at the bottom; the D-pad never goes there. */
interface Action {
  button: number;
  press: () => void;
}
const KEYS: Record<number, string> = { [Btn.A]: 'A', [Btn.B]: 'B', [Btn.X]: 'X', [Btn.Y]: 'Y', [Btn.View]: 'VIEW', [Btn.Menu]: 'MENU' };

const money = (v: number) => `${Math.round(v).toLocaleString('en-US').replaceAll(',', ' ')} ₡`;
const SIZE = ['', 'small', 'medium', 'large'];
const TYPE: Record<SlotType, string> = { energy: 'energy', ballistic: 'ballistic', missile: 'missile' };
/** The menus between which the shoulder buttons switch. The middle three are the hangar. */
const TABS = ['Missions', 'Mech', 'Weapons', 'Systems', 'Settings'] as const;
const SECTION_ORDER = ['la', 'lt', 'ct', 'rt', 'ra'] as const;
const cycle = (v: number, by: number, n: number) => (v + by + n) % n;

/** Menus as plain HTML, operated by controller, keyboard or touch. */
export class Menus {
  readonly root = document.createElement('div');
  page: Page = 'title';
  mission: MissionId = 'canyon';
  /** Mech shown in the hangar; may be one that is not owned yet. */
  view: ChassisId;
  private tab = 0;
  /** Hardpoint or module socket for which a part is being chosen */
  private picking: Place | null = null;
  private returnTo = 0;
  /** Row of the picker to begin with */
  private start = -1;
  /** Finger movement over the mech since the last frame */
  readonly drag = { x: 0, y: 0 };
  /** Direction of the turn button that is held down */
  turning = 0;
  private focus = 0;
  private controls: Control[] = [];
  private actions: Action[] = [];
  /** Where B leads from the pages that can be opened from several places */
  private readonly parent = { lab: 'title' as Page, settings: 'title' as Page, controls: 'title' as Page };
  /** Mech whose price has to be confirmed by a second press */
  private confirming: ChassisId | null = null;
  /** A weapon is waiting for the button that should fire it in one of the sets. */
  mapping: { slot: string } | null = null;
  /** Weapon set that is being changed */
  private side = 0;
  private outcome: { settlement: Settlement; stats: string; weapons: readonly WeaponLine[] } | null = null;
  private copied = '';

  constructor(parent: HTMLElement, private readonly host: MenuHost) {
    this.root.id = 'menu';
    parent.append(this.root);
    this.view = host.save.current;
    this.watchDrag();
    this.root.addEventListener('click', (e) => {
      const other = (e.target as HTMLElement).closest<HTMLElement>('[data-a], [data-t]');
      if (other?.dataset.a) return this.run(this.actions[Number(other.dataset.a)]);
      if (other?.dataset.t) return this.go(Number(other.dataset.t));
      const target = (e.target as HTMLElement).closest<HTMLElement>('[data-c]');
      if (!target) return;
      const control = this.controls[Number(target.dataset.c)];
      if (!control) return;
      this.focus = Number(target.dataset.c);
      control.enter?.();
      const part = (e.target as HTMLElement).closest<HTMLElement>('[data-part]')?.dataset.part;
      if (part === 'extra') control.extra?.();
      else if (control.change) control.change(part === 'less' ? -1 : 1);
      else control.press?.();
      this.host.click('ok');
      this.render();
    });
  }

  /** Turn the mech with a finger or the mouse. */
  private watchDrag(): void {
    let last: { x: number; y: number } | null = null;
    this.root.addEventListener('pointerdown', (e) => {
      this.turning = Number((e.target as HTMLElement).closest<HTMLElement>('[data-turn]')?.dataset.turn ?? 0);
      last = (e.target as HTMLElement).closest('.stage') ? { x: e.clientX, y: e.clientY } : null;
    });
    window.addEventListener('pointermove', (e) => {
      if (!last) return;
      this.drag.x += e.clientX - last.x;
      this.drag.y += e.clientY - last.y;
      last = { x: e.clientX, y: e.clientY };
    });
    for (const type of ['pointerup', 'pointercancel'] as const) window.addEventListener(type, () => {
      last = null;
      this.turning = 0;
    });
  }

  open(page: Page, focus = 0): void {
    this.page = page;
    this.focus = focus;
    this.copied = '';
    this.render();
    this.root.querySelector('.scroll')?.scrollTo(0, 0);
  }

  showResult(settlement: Settlement, stats: string, weapons: readonly WeaponLine[]): void {
    this.outcome = { settlement, stats, weapons };
    this.open('result');
  }

  /** Whether the workshop view of the hangar is wanted. */
  get workshop(): boolean {
    return this.page === 'lab';
  }

  get loadout(): Loadout {
    return this.host.save.loadouts[this.view];
  }

  /** The mech to show, with the part that is highlighted in the picker. */
  get shown(): Loadout {
    return (this.page === 'lab' && this.controls[this.focus]?.trial?.()) || this.loadout;
  }

  // ---- Controller ----------------------------------------------------------------------------

  move(d: Direction): void {
    const control = this.controls[this.focus];
    if ((d === 'left' || d === 'right') && control?.change) {
      control.change(d === 'left' ? -1 : 1);
      this.host.click('move');
      this.render();
      return;
    }
    // Go to the nearest control in that direction as it lies on the screen, but never out of the menu.
    const items = [...this.root.querySelectorAll<HTMLElement>('[data-c]')];
    const here = items.find((i) => Number(i.dataset.c) === this.focus)?.getBoundingClientRect();
    if (!here) return;
    let best = -1;
    let score = Infinity;
    for (const item of items) {
      const r = item.getBoundingClientRect();
      const dx = r.left + r.width / 2 - here.left - here.width / 2;
      const dy = r.top + r.height / 2 - here.top - here.height / 2;
      const [along, across] = d === 'up' ? [-dy, dx] : d === 'down' ? [dy, dx] : d === 'left' ? [-dx, dy] : [dx, dy];
      if (along < 4) continue;
      // Up and down stay in the column.
      const vertical = d === 'up' || d === 'down';
      if (vertical && Math.min(r.right, here.right) - Math.max(r.left, here.left) < 4) continue;
      const s = along + Math.abs(across) * (vertical ? 1 : 2.5);
      if (s < score) {
        score = s;
        best = Number(item.dataset.c);
      }
    }
    if (best < 0) return;
    this.focus = best;
    this.host.click('move');
    const { enter } = this.controls[best]!;
    if (!enter) return this.mark();
    enter();
    this.render();
  }

  confirm(): void {
    const control = this.controls[this.focus];
    if (!control) return;
    if (control.press) control.press();
    else control.change?.(1);
    this.host.click('ok');
    this.render();
  }

  /** Any button other than A and the shoulders. */
  other(index: number): void {
    const action = this.actions.find((a) => a.button === index);
    if (action) this.run(action);
    else if (index === Btn.B) this.back();
  }

  private run(action: Action | undefined): void {
    if (!action) return;
    this.host.click(action.button === Btn.B ? 'move' : 'ok');
    action.press();
    this.render();
  }

  back(): void {
    const { page } = this;
    if (page === 'pause') this.host.resume();
    else if (page === 'brief') this.open('missions', Math.max(0, MISSION_IDS.indexOf(this.mission)));
    else if (page === 'lab') {
      if (this.picking) this.cancel();
      else this.leaveLab();
    } else if (page === 'settings' || page === 'controls') this.open(this.parent[page]);
    else if (page === 'result') this.open('missions');
    else if (page === 'missions') this.open('title');
    else if (page === 'test') this.openSettings('title');
  }

  /** The shoulder buttons switch between menus; while a part is being chosen, between the places for it. */
  shoulder(by: number): void {
    if (this.picking) {
      const { what, tool } = this.picking;
      const c = CHASSIS[this.view];
      const list = typeof what === 'string' ? this.bays().map((h) => h.id) : Array.from({ length: tool ? c.toolSlots : c.moduleSlots }, (_, i) => i);
      const i = cycle((list as (string | number)[]).indexOf(what), by, list.length);
      this.returnTo += i - (list as (string | number)[]).indexOf(what);
      this.picking = { what: list[i]!, tool };
      this.focus = 0;
      this.host.click('move');
      this.render();
      return;
    }
    const now = this.page === 'missions' ? 0 : this.page === 'lab' ? this.tab : this.page === 'settings' && this.parent.settings !== 'pause' ? 4 : -1;
    if (now >= 0) this.go(cycle(now, by, TABS.length));
  }

  /** Open one of the menus of the bar at the top. */
  private go(tab: number): void {
    this.host.click('move');
    this.confirming = null;
    this.picking = null;
    this.mapping = null;
    if (tab === 0) this.open('missions');
    else if (tab === 4) this.openSettings('title');
    else {
      if (this.page !== 'lab') {
        this.parent.lab = 'title';
        this.view = this.host.save.current;
      }
      this.tab = tab;
      this.open('lab', tab === 1 ? CHASSIS_IDS.indexOf(this.view) : 0);
    }
  }

  // ---- Pages ---------------------------------------------------------------------------------

  private add(c: Control): number {
    this.controls.push(c);
    return this.controls.length - 1;
  }

  private button(label: string, press: () => void, kind = ''): string {
    return `<button class="b ${kind}" data-c="${this.add({ press })}">${t(label)}</button>`;
  }

  private action(button: number, label: string, press: () => void, kind = ''): string {
    this.actions.push({ button, press });
    return `<button class="b act ${kind}" data-a="${this.actions.length - 1}"><kbd>${KEYS[button]}</kbd>${t(label)}</button>`;
  }

  private bar(active: number): string {
    return `<div class="tabs"><kbd>LT</kbd>${TABS.map((name, i) => `<button class="tab ${i === active ? 'active' : ''}" data-t="${i}">${t(name)}</button>`).join('')}<kbd>RT</kbd><span>${money(this.host.save.credits)}</span></div>`;
  }

  /** Row whose value changes with left and right. */
  private row(label: string, value: string, change: (by: number) => void, note = '', extra?: { label: string; run?: () => void }, info?: () => string): string {
    const id = this.add({ change, extra: extra?.run, info });
    return `<div class="row" data-c="${id}"><span class="l">${t(label)}</span><i data-part="less">◀</i><span class="v">${t(value)}</span><i data-part="more">▶</i>`
      + `<span class="n">${t(note)}</span>${extra ? `<em data-part="extra">${extra.label}</em>` : ''}</div>`;
  }

  private render(): void {
    this.controls = [];
    this.actions = [];
    this.start = -1;
    const { root } = this;
    root.className = this.page;
    const scroll = root.querySelector('.scroll')?.scrollTop ?? 0;
    root.innerHTML = this.page === 'none' ? '' : this.page === 'controls' ? this.controls_() : this[this.page]();
    if (this.start >= 0 && this.focus === 0) this.focus = this.start;
    this.focus = Math.max(0, Math.min(this.focus, this.controls.length - 1));
    const list = root.querySelector('.scroll');
    if (list) list.scrollTop = scroll;
    if (this.page === 'brief') this.drawMap();
    this.mark();
  }

  private mark(): void {
    for (const e of this.root.querySelectorAll<HTMLElement>('[data-c]')) {
      const on = Number(e.dataset.c) === this.focus;
      e.classList.toggle('on', on);
      if (on) e.scrollIntoView({ block: 'nearest' });
    }
    // The button of the weapon in focus stands out.
    const slot = this.controls[this.focus]?.slot;
    for (const e of this.root.querySelectorAll<HTMLElement>('[data-slot]')) e.classList.toggle('mine', !!slot && e.dataset.slot === slot);
    const hint = this.root.querySelector('.detail');
    if (hint) hint.innerHTML = (this.page === 'lab' && !this.picking && this.tried ? `${t('Last test, hits and damage:')} ${this.tried}<br>` : '') + (this.controls[this.focus]?.info?.() ?? '');
    const stats = this.root.querySelector('.stats');
    if (stats) stats.innerHTML = this.stats();
  }

  private title(): string {
    return `<h1>IRON<br>VANGUARD</h1><nav>${this.button('Missions', () => this.open('missions'), 'main')}`
      + `${this.button('Hangar', () => this.openLab())}${this.button('Controls', () => this.openControls('title'))}${this.button('Settings', () => this.openSettings('title'))}</nav>`
      + `<footer><b>${t(CHASSIS[this.host.save.current].name)}</b> · ${money(this.host.save.credits)}<span>${t('Connect a controller. The first tap on the screen turns on the sound.')}</span></footer><div class="version">${VERSION.join('<br>')}</div>`;
  }

  private missions(): string {
    const cards = MISSION_IDS.map((id) => {
      const m = MISSIONS[id];
      const done = this.host.save.completed[id] ?? 0;
      const press = () => {
        this.mission = id;
        this.open('brief');
      };
      return `<button class="card ${m.biome}" data-c="${this.add({ press })}"><small>${t(m.type)}</small><b>${t(m.name)}</b><span>${t(m.place)}</span>`
        + `<span class="threat">${'▮'.repeat(m.threat)}${'▯'.repeat(THREATS - m.threat)}</span><span>${id === 'arena' ? `${money(m.pay)} / mech` : money(m.pay)}</span>${done ? `<u>${t('done {0}×', done)}</u>` : ''}</button>`;
    }).join('');
    return `${this.bar(0)}<div class="cards">${cards}</div>`
      + `<div class="bottom">${this.action(Btn.B, 'Back', () => this.back())}${this.action(Btn.Y, 'Training', () => {
        this.mission = 'training';
        this.open('brief');
      })}</div>`;
  }

  private brief(): string {
    const m = MISSIONS[this.mission];
    const { save, settings } = this.host;
    const l = save.loadouts[save.current];
    const bad = problems(l);
    // First, so that it is highlighted when the page opens
    const start = this.button('Launch', () => (bad.length ? this.openLab() : this.host.launch(this.mission)), 'main');
    // The training needs one for its last lesson.
    const choice = m.wingman && this.mission !== 'training';
    const wingman = choice ? this.row('Wingman', settings.wingman ? CHASSIS[m.wingman!].name : 'Stays home', () => {
      settings.wingman = !settings.wingman;
      this.host.store();
    }, settings.wingman ? '' : 'you fight alone') : '';
    const level = this.row('Difficulty', DIFFICULTIES[save.difficulty]!.name, (by) => {
      save.difficulty = cycle(save.difficulty, by, DIFFICULTIES.length);
      this.host.store();
    }, t('pay ×{0}', DIFFICULTIES[save.difficulty]!.pay));
    const mech = this.row('Mech', CHASSIS[save.current].name, (by) => {
      save.current = this.view = save.owned[cycle(save.owned.indexOf(save.current), by, save.owned.length)]!;
      this.host.store();
    }, bad.length ? `<strong>${t(bad[0]!)}</strong>` : `${CHASSIS[save.current].tons} t`);
    return `<header><h2>${t(m.name)}</h2><span>${t(m.place)}</span></header><div class="plan"><canvas class="map" width="560" height="560"></canvas><div class="sheet"><div class="text"><p>${t(m.brief)}</p>${m.route ? `<ol>${m.goals.map((g, i) => (i < m.route!.length ? `<li>${t(g)}</li>` : `<p class="small">${t(g)}</p>`)).join('')}</ol>` : `<ul>${m.goals.map((g) => `<li>${t(g)}</li>`).join('')}</ul>`}</div>`
      + `${choice ? '' : `<p class="small">${m.lance ? `${t('Lance')}: ${m.lance.map((l) => `${l.name} (${t(CHASSIS[l.chassis].name)})`).join(', ')}` : `Wingman: ${t(m.wingman ? CHASSIS[m.wingman].name : 'none')}`}</p>`}${level}${mech}${wingman}</div></div>`
      + `<div class="bottom">${this.action(Btn.B, 'Back', () => this.back())}${this.action(Btn.Y, 'Edit mech', () => this.openLab())}${start}</div>`;
  }

  /** Map of the battlefield with the numbered goals, drawn once per mission. */
  private readonly maps = new Map<MissionId, HTMLCanvasElement>();
  private drawMap(): void {
    const canvas = this.root.querySelector<HTMLCanvasElement>('canvas.map');
    if (!canvas) return;
    const id = this.mission;
    const show = (from: HTMLCanvasElement) => canvas.getContext('2d')!.drawImage(from, 0, 0);
    const known = this.maps.get(id);
    if (known) return show(known);
    // After the page has appeared, since the relief takes a moment
    setTimeout(() => {
      if (!canvas.isConnected) return;
      const m = MISSIONS[id];
      const map = document.createElement('canvas');
      map.width = map.height = canvas.width;
      const c = map.getContext('2d')!;
      const arena = createArena(m);
      const spot = chart(c, arena, 0, 0, map.width);
      const badge = (x: number, y: number, color: string, text: string) => {
        c.fillStyle = 'rgba(4,10,7,.85)';
        c.beginPath();
        c.arc(x, y, 19, 0, 7);
        c.fill();
        c.strokeStyle = c.fillStyle = color;
        c.lineWidth = 3;
        c.stroke();
        c.font = 'bold 24px ui-monospace, Menlo, monospace';
        c.textAlign = 'center';
        c.textBaseline = 'middle';
        c.fillText(text, x, y + 1);
      };
      const way = [m.start, ...(m.route ?? [])].map(spot);
      c.strokeStyle = 'rgba(255,192,74,.8)';
      c.lineWidth = 3;
      c.setLineDash([10, 9]);
      c.beginPath();
      way.forEach(([x, y]) => c.lineTo(x, y));
      c.stroke();
      c.setLineDash([]);
      way.forEach(([x, y], i) => badge(x, y, i ? '#ffc04a' : '#7cc8ff', i ? String(i) : '▲'));
      this.maps.set(id, map);
      show(map);
    }, 60);
  }

  private openSettings(from: Page): void {
    this.parent.settings = from;
    this.open('settings');
  }

  private openControls(from: Page): void {
    this.parent.controls = from;
    this.open('controls');
  }

  private controls_(): string {
    return `<header><h2>${t('Controls')}</h2><span>${t('Press buttons to light them up. Back: Menu or a tap.')}</span></header>${controllerPicture(this.fired())}`
      + `<div class="bottom">${this.action(Btn.Menu, 'Back', () => this.back())}</div>`;
  }

  /** Weapons of the current mech by the name of their button */
  private fired(): Record<string, string> {
    const l = this.host.save.loadouts[this.host.save.current];
    const name = (slot: string | null) => (slot && l.weapons[slot] ? t(WEAPONS[l.weapons[slot]].short) : '—');
    return Object.fromEntries(GROUPS.map((g) => {
      const [near, far] = l.sets.map((s) => name(s[g]));
      return [groupLabel(g), near === far ? (near === '—' ? '' : near!) : `${near} / ${far}`];
    }));
  }

  /** Light up the buttons that are pressed on the picture of the controller. */
  lightUp(down: ReadonlySet<number>, axes: readonly number[]): void {
    if (this.page !== 'controls') return;
    for (const e of this.root.querySelectorAll<SVGElement>('[data-btn]')) e.classList.toggle('lit', down.has(Number(e.dataset.btn)));
    for (const e of this.root.querySelectorAll<SVGElement>('[data-stick]')) {
      const i = Number(e.dataset.stick);
      e.setAttribute('transform', `translate(${(axes[i] ?? 0) * 9} ${(axes[i + 1] ?? 0) * 9})`);
    }
  }

  private settings(): string {
    const { settings: s } = this.host;
    const flag = (key: 'vibration' | 'invert' | 'rightBumper' | 'music' | 'voice' | 'crt' | 'fps' | 'hints' | 'intro', label: string, note = '') => this.row(label, s[key] ? 'On' : 'Off', () => {
      s[key] = !s[key];
      this.host.store();
    }, note);
    const inside = this.parent.settings === 'pause';
    return `${inside ? `<header><h2>${t('Settings')}</h2></header>` : this.bar(4)}<div class="sheet scroll">`
      + this.row('Resolution', QUALITIES[s.quality]!, (by) => {
        s.quality = cycle(s.quality, by, QUALITIES.length);
        this.host.store();
      }, this.host.resolution())
      + this.row('Reticle', s.ownReticle ? 'Individual' : 'Default', () => {
        s.ownReticle = !s.ownReticle;
        this.host.store();
      }, s.ownReticle ? 'shape and colour by mech' : 'the same in every mech')
      + flag('hints', 'Show D-pad functions', 'on the right screen')
      + flag('fps', 'Show fps', 'and share of full resolution')
      + this.row('Aim sensitivity', `${s.sensitivity + 1} / ${SENSITIVITIES.length}`, (by) => {
        s.sensitivity = Math.max(0, Math.min(SENSITIVITIES.length - 1, s.sensitivity + by));
        this.host.store();
      })
      + this.row('Aim assist', ASSISTS[s.assist]!, (by) => {
        s.assist = cycle(s.assist, by, ASSISTS.length);
        this.host.store();
      }, 'pulls shots to the target')
      + flag('rightBumper', 'Right bumper (RB)', s.rightBumper ? 'switches weapon sets' : 'off: Y switches weapon sets')
      + flag('invert', 'Invert vertical axis') + flag('vibration', 'Vibration', 'if controller and browser support it') + flag('crt', 'Old monitor picture', 'scanlines, mask, lower resolution')
      + flag('music', 'Music') + flag('voice', 'Voices')
      + this.row('Computer voice', `${s.computer + 1} / ${COMPUTERS}`, (by) => {
        s.computer = cycle(s.computer, by, COMPUTERS);
        this.host.store();
        this.host.sample();
      }, 'plays a sample')
      + flag('intro', 'Opening scenes')
      + `</div><div class="bottom">${this.action(Btn.B, 'Back', () => this.back())}${inside ? '' : this.action(Btn.X, 'Performance test', () => this.host.test()) + this.action(Btn.Y, 'Controls', () => this.openControls('settings'))}</div>`;
  }

  private test(): string {
    const { results, verdicts } = this.host.tested()!;
    const rows = results.map((r) => `<tr><th>${t(r.name)}</th><td class="${r.fps >= SMOOTH ? '' : 'bad'}">${r.fps.toFixed(0)}</td><td>${r.code.toFixed(1)} ms</td><td>${r.calls}</td><td>${Math.round(r.triangles / 1000)} k</td></tr>`).join('');
    return `<header><h2>${t('Performance test')}</h2></header><div class="sheet scroll"><div class="two"><table class="guns"><tr><td></td><td>fps</td><td>${t('game code')}</td><td>${t('commands')}</td><td>${t('triangles')}</td></tr>${rows}</table>`
      + `<ul>${verdicts.map(([text, ...values]) => `<li>${t(text, ...values.map((v) => (typeof v === 'string' ? t(v) : v)))}</li>`).join('') || `<li>${t('The test was stopped too early.')}</li>`}</ul></div></div>`
      + `<div class="bottom">${this.action(Btn.B, 'Back', () => this.back())}${this.action(Btn.X, 'Repeat', () => this.host.test())}${this.copyButton()}</div>`;
  }

  private pause(): string {
    return `<h2>${t('Paused')}</h2><nav>${this.button('Continue', () => this.host.resume(), 'main')}${this.button('Settings', () => this.openSettings('pause'))}`
      + `${this.button('Controls', () => this.openControls('pause'))}${this.copyButton()}${this.button(this.mission === 'range' ? 'Back to the hangar' : 'Quit mission', () => this.host.leave())}</nav>`;
  }

  private copyButton(): string {
    return this.button(this.copied || 'Copy report', () => {
      const text = this.host.report();
      this.copied = 'Copied';
      navigator.clipboard?.writeText(text).catch(() => window.prompt(t('Copy the report:'), text));
    });
  }

  private loading(): string {
    const m = MISSIONS[this.mission];
    return `<h2>${t(m.name)}</h2><p>${t('Preparing the battlefield…')}</p>`;
  }

  private showLine(label: string, v: number): string {
    return v === 0 && label !== 'Total' ? '' : `<tr><th>${t(label)}</th><td>${v < 0 ? '−' : '+'}${money(Math.abs(v))}</td></tr>`;
  }

  private result(): string {
    const { settlement: s, stats, weapons } = this.outcome!;
    const list = weapons.length ? `<table class="guns"><tr><td></td><td>${t('hits')}</td><td>${t('damage')}</td></tr>${weapons.map((w) => `<tr><th>${t(WEAPONS[w.id].name)}</th><td>${w.shots ? Math.round((w.hits / w.shots) * 100) : 0} %</td><td>${Math.round(w.damage)}</td></tr>`).join('')}</table>` : '';
    return `<h2 class="${s.won ? 'won' : 'lost'}">${t(s.won ? 'Mission complete' : 'Mission failed')}</h2><div class="sheet"><div class="two"><table>`
      + this.showLine('Pay', s.pay) + this.showLine('Bonus objectives', s.bonus) + this.showLine('Enemies destroyed', s.kills)
      + this.showLine('Repairs', -s.repair) + this.showLine('Total', s.total) + `</table>${list}</div><p class="small">${stats}</p></div>`
      + `<div class="bottom">${this.button('Continue', () => this.open('missions'), 'main')}${this.button('Play again', () => this.host.launch(this.mission))}${this.button('Hangar', () => this.openLab())}${this.copyButton()}</div>`;
  }

  // ---- Workshop ------------------------------------------------------------------------------

  private openLab(): void {
    this.parent.lab = this.page === 'result' ? 'missions' : this.page;
    this.view = this.host.save.current;
    this.tab = 1;
    this.picking = null;
    this.open('lab', CHASSIS_IDS.indexOf(this.view));
  }

  /** Give the waiting weapon to a button; any other one ends the waiting. */
  map(button: number): void {
    const { mapping } = this;
    const i = (TRIGGERS as readonly number[]).indexOf(button);
    if (!mapping || (i < 0 && button !== Btn.X && button !== Btn.Menu)) return;
    this.mapping = null;
    if (i >= 0) {
      assign(this.loadout.sets[this.side]!, mapping.slot, (i + 1) as Group);
      this.host.store();
    }
    this.host.click(i >= 0 ? 'ok' : 'move');
    this.render();
  }

  otherSet(): void {
    this.side = 1 - this.side;
    this.host.click('move');
    this.render();
  }

  private leaveLab(): void {
    this.mapping = null;
    this.view = this.host.save.current;
    this.picking = null;
    this.confirming = null;
    this.open(this.parent.lab);
  }

  /** Results of the last visit to the test range, shown in the workshop. */
  private tried = '';

  backFromRange(weapons: readonly WeaponLine[]): void {
    this.tried = weapons.filter((w) => w.shots > 0).map((w) => `${t(WEAPONS[w.id].name)} ${Math.round((w.hits / w.shots) * 100)} %, ${Math.round(w.damage)}`).join(' · ');
    this.open('lab', this.tab === 1 ? CHASSIS_IDS.indexOf(this.view) : 0);
  }

  private testMech(): void {
    this.mapping = null;
    if (problems(this.loadout).length) {
      this.host.click('no');
      return;
    }
    this.mission = 'range';
    this.host.launch('range', this.loadout);
  }

  private lab(): string {
    const { save } = this.host;
    const c = CHASSIS[this.view];
    const l = this.loadout;
    const owned = save.owned.includes(this.view);
    const side = `${this.bar(this.tab)}<div class="stage"></div><div class="turn"><i data-turn="-1">◀</i><i data-turn="1">▶</i></div><div class="name"><b>${t(c.name)}</b><span>${t(c.role)} · ${c.tons} t</span></div><div class="stats"></div>`;
    const waiting = this.mapping && this.tab === 2;
    if (this.picking) return `${side}<section>${this.picker(this.picking)}<div class="detail"></div><div class="bottom">${this.action(Btn.B, 'Cancel', () => this.cancel())}<span class="hint"><kbd>A</kbd>${t('Install')}</span></div></section>`;
    const [body, below = ''] = [() => [this.labMech(l)], () => this.labWeapons(l), () => [this.labSystems(l)]][this.tab - 1]!();
    const bad = problems(l)[0];
    return `${side}<section><div class="scroll">${body}</div>${below}${bad ? `<strong class="bad-line">${t(bad)}</strong>` : ''}<div class="detail"></div>`
      + `<div class="bottom">${waiting ? this.action(Btn.X, 'Cancel', () => this.map(Btn.X)) : this.labActions(bad !== undefined, owned)}</div></section>`;
  }

  private labActions(bad: boolean, owned: boolean): string {
    const { save } = this.host;
    const l = this.loadout;
    return `${this.action(Btn.View, 'Default loadout', () => {
        save.loadouts[this.view] = { ...playerLoadout(this.view), paint: l.paint };
        this.host.store();
      })}${this.tab === 2 ? this.action(Btn.X, 'Button', () => this.controls[this.focus]?.extra?.()) : ''}`
      + `${this.action(Btn.Y, 'Test range', () => this.testMech(), bad ? 'bad' : '')}${this.action(Btn.B, owned ? 'Done' : 'Back', () => this.leaveLab())}`;
  }

  /** Weight and performance under the mech; while a part is being chosen, what it would change. */
  private stats(): string {
    const now = this.loadout;
    const next = this.controls[this.focus]?.trial?.() ?? now;
    const c = CHASSIS[this.view];
    const [a, b] = [mechStats(now), mechStats(next)];
    const cooling = (s: typeof a) => Math.min(1, s.cooling / Math.max(0.01, s.hps));
    const [was, used] = [usedTons(now), usedTons(next)];
    const line = (label: string, before: number, after: number, text: string) => {
      const [from, to] = [Math.min(1, before), Math.min(1, after)].map((v) => v * 100) as [number, number];
      const kind = after > before + 1e-6 ? 'up' : after < before - 1e-6 ? 'down' : '';
      return `<div class="meter ${kind}"><span>${t(label)}</span><i><u style="width:${Math.min(from, to)}%"></u><s style="left:${Math.min(from, to)}%;width:${Math.abs(to - from)}%"></s></i><b>${t(text)}</b></div>`;
    };
    return `<div class="tons ${used > c.tons ? 'over' : ''}"><i style="width:${Math.min(100, (used / c.tons) * 100)}%"></i><span>${used.toFixed(1)} / ${c.tons} t${used === was ? '' : ` (${used > was ? '+' : '−'}${Math.abs(used - was).toFixed(1)})`}</span></div>`
      + line('Armor', now.armor / 21, next.armor / 21, `${next.armor} t`) + line('Speed', a.speed / 36, b.speed / 36, `${Math.round(b.speed * 3.6)} km/h`)
      + line('Firepower', a.dps / 24, b.dps / 24, `${b.dps.toFixed(1)}/s`) + line('Cooling', cooling(a), cooling(b), `${Math.round(cooling(b) * 100)} %`)
      + line('Jump', a.jetTime / 5.1, b.jetTime / 5.1, b.jetTime ? `${b.jetTime.toFixed(1)} s` : 'none');
  }

  private labMech(l: Loadout): string {
    const { save } = this.host;
    const cards = CHASSIS_IDS.map((id) => {
      const c = CHASSIS[id];
      const owned = save.owned.includes(id);
      const control = this.add({
        // Whichever mech is highlighted stands in the hangar, and is the one that goes out if it is owned.
        enter: () => {
          if (this.confirming !== id) this.confirming = null;
          this.view = id;
          if (!owned) return;
          save.current = id;
          this.host.store();
        },
        press: () => {
          if (owned) return this.go(2);
          if (save.credits < c.price) return this.host.click('no');
          if (this.confirming !== id) {
            this.confirming = id;
            return;
          }
          this.confirming = null;
          if (buy(save, id)) save.current = id;
          this.host.store();
        },
        info: () => (owned ? t('Chosen for the next mission. A goes on to its weapons')
          : save.credits < c.price ? t('You need {0} more. You can already try it on the test range', money(c.price - save.credits))
            : this.confirming === id ? `<strong>${t('Press A again to buy it for {0}', money(c.price))}</strong>` : t('A buys this mech for {0}', money(c.price))),
      });
      const count = (type: SlotType) => c.hardpoints.filter((h) => h.type === type).length;
      const slots = (['energy', 'ballistic', 'missile'] as const).map((type) => `<q class="${type}">${count(type)}</q>`).join('');
      return `<button class="frame ${id === this.view ? 'chosen' : ''}" data-c="${control}"><b>${t(c.name)}</b><span>${c.tons} t · ${t(c.role)}</span><span class="slots">${slots}</span><small>${owned ? t('owned') : money(c.price)}</small></button>`;
    }).join('');
    const special = SPECIALS[this.view];
    return `<div class="frames">${cards}<div class="special"><b>${t('Special ability')}: ${t(special.name)}</b><span>${t(special.text)}. ${t('In battle: hold D-pad →')}</span></div></div>${this.row('Paint', PAINTS[l.paint]!.name, (by) => {
      l.paint = cycle(l.paint, by, PAINTS.length);
      this.host.store();
    })}<p class="legend"><q class="energy"></q>${t('energy')} <q class="ballistic"></q>${t('ballistic')} <q class="missile"></q>${t('missile')}</p>`;
  }

  /** The mech laid out in parts; every hardpoint is a bay as tall as the weapon that fits into it. */
  private labWeapons(l: Loadout): string[] {
    const { hardpoints } = CHASSIS[this.view];
    const { sets } = l;
    const key = (g: Group) => `<kbd>${groupLabel(g)}</kbd>`;
    const missing = unused(sets, l.weapons);
    const bay = (h: Hardpoint) => {
      const id = l.weapons[h.id] ?? null;
      const w = id && WEAPONS[id];
      const keys = [...new Set(sets.flatMap((s) => buttonOf(s, h.id) ?? []))];
      const control = this.add({
        press: () => {
          if (this.mapping) this.mapping = null;
          else this.pick(h.id);
        },
        extra: id ? () => (this.mapping = { slot: h.id }) : undefined,
        info: () => (this.mapping ? `<strong>${t('Press RT, LT, LB or B for {0}', t(SET_NAMES[this.side]!))}</strong><br>${t('D-pad ◀ ▶: the other set')}`
          : w ? `${t(w.name)}: ${describe(id)}<br>${missing.includes(h.id) ? `<strong>${t('No button fires it.')}</strong> ${t('X puts it on a button, A changes the weapon')}` : t(NOTES[id])}` : `${t(TYPE[h.type])}, ${t(SIZE[h.size]!)}<br>${t('A chooses a weapon')}`),
        slot: w ? h.id : undefined,
      });
      const cells = Array.from({ length: h.size }, (_, i) => `<i class="${w && i < w.size ? 'full' : ''}"></i>`).join('');
      return `<div class="bay ${h.type} s${h.size}" data-c="${control}"><span class="cells">${cells}</span><b>${w ? t(w.short) : t('empty')}</b>`
        + (w ? `<small>${w.tons} t</small><em data-part="extra">${keys.map(key).join('') || '<kbd class="none">?</kbd>'}</em>` : '') + '</div>';
    };
    const parts = `<div class="parts">${SECTION_ORDER.map((s) => `<div class="part ${s}"><h5>${t(SECTION_NAMES[s])}</h5>${hardpoints.filter((h) => h.section === s).map(bay).join('') || '<div class="bay none"></div>'}</div>`).join('')}</div>`;
    // Below: what each button fires in both sets
    const board = sets.map((set, side) => {
      const cells = GROUP_ORDER.map((g) => {
        const slot = set[g];
        const id = slot ? l.weapons[slot] : null;
        const control = this.add({
          slot: slot ?? undefined,
          press: () => {
            // With a finger: the waiting weapon goes where one taps.
            if (!this.mapping) return this.host.click('no');
            this.side = side;
            this.map(TRIGGERS[g - 1]!);
          },
          extra: () => {
            l.sets = defaultSets(l.weapons);
            this.host.store();
          },
          info: () => `${id ? `${t(SET_NAMES[side]!)}, ${key(g)}: ${t(WEAPONS[id].name)}` : t('{0} fires nothing', key(g))}. ${t('To change it, press X on a weapon')}<br>${t('X: default buttons for all weapons')}`,
        });
        return `<div class="trigger ${id ? '' : 'idle'}" data-c="${control}" data-slot="${slot ?? ''}">${key(g)}<span>${id ? t(WEAPONS[id].short) : '—'}</span></div>`;
      }).join('');
      return `<div class="triggers ${this.mapping && side === this.side ? 'waiting' : ''}"><b>${t(SET_NAMES[side]!)}</b>${cells}</div>`;
    }).join('');
    return [parts, `<div class="board"><h5>${t('{0} in battle switches the set', setLabel())}</h5>${board}</div>`];
  }

  /** Hardpoints from left to right, as they lie on the screen. */
  private bays(): Hardpoint[] {
    return SECTION_ORDER.flatMap((s) => CHASSIS[this.view].hardpoints.filter((h) => h.section === s));
  }

  private labSystems(l: Loadout): string {
    const c = CHASSIS[this.view];
    const step = (label: string, value: string, key: 'engine' | 'armor' | 'sinks' | 'jets', size: number, max: number, min: number, note: string) => {
      const level = Array.from({ length: Math.round((max - min) / size / (key === 'armor' ? 2 : 1)) }, (_, i) => `<i class="${(l[key] - min) / size / (key === 'armor' ? 2 : 1) > i ? 'full' : ''}"></i>`).join('');
      return this.row(`${t(label)}<span class="level">${level}</span>`, value, (by) => {
        l[key] = Math.max(min, Math.min(max, l[key] + by * size));
        this.host.store();
      }, note, undefined, () => t('Free: {0} t', freeTons(l).toFixed(1)));
    };
    const sockets = Array.from({ length: c.moduleSlots }, (_, i) => {
      const id = l.modules[i];
      const control = this.add({ press: () => this.pick(i), info: () => (id ? t(MODULES[id].text) : t('A chooses a module')) });
      return `<div class="bay module" data-c="${control}"><b>${id ? t(MODULES[id].name) : t('empty')}</b><small>${id ? `${MODULES[id].tons} t` : ''}</small></div>`;
    }).join('');
    const tools = Array.from({ length: c.toolSlots }, (_, i) => {
      const id = l.tools[i];
      const control = this.add({ press: () => this.pick(i, true), info: () => `${id ? t(GEAR[id].text) : t('A chooses a tool')}<br>${t('In battle: hold {0} for the tool wheel, D-pad ↓ uses the tool', setLabel())}` });
      return `<div class="bay module device" data-c="${control}"><b>${id ? t(GEAR[id].name) : t('empty')}</b><small>${id ? `${GEAR[id].tons} t` : ''}</small></div>`;
    }).join('');
    return step('Armor', `${l.armor} t`, 'armor', 0.5, c.maxArmor, 1, `max ${c.maxArmor} t`)
      + step('Engine', ENGINES[l.engine]!, 'engine', 1, ENGINES.length - 1, 0, `${Math.round(mechStats(l).speed * 3.6)} km/h`)
      + step('Heat sinks', `${BASE_SINKS} + ${l.sinks}`, 'sinks', 1, MAX_EXTRA_SINKS, 0, `${mechStats(l).cooling.toFixed(1)}/s`)
      + step('Jump jets', `${l.jets} / ${c.maxJets}`, 'jets', 1, c.maxJets, 0, l.jets ? `${mechStats(l).jetTime.toFixed(1)} s` : '')
      + `<h4>${t('Modules')} ${l.modules.length} / ${c.moduleSlots}</h4><div class="sockets">${sockets}</div><h4>${t('Tools')} ${l.tools.length} / ${c.toolSlots}</h4><div class="sockets tools">${tools}</div>`;
  }

  private pick(what: string | number, tool = false): void {
    this.returnTo = this.focus;
    this.picking = { what, tool };
    this.focus = 0;
  }

  private cancel(): void {
    this.picking = null;
    this.focus = this.returnTo;
  }

  private picked(): void {
    this.cancel();
    this.host.store();
  }

  /** Everything that fits into a bay; the mech and its values already show the highlighted part. */
  private picker({ what, tool }: Place): string {
    const l = this.loadout;
    const item = (name: string, cells: readonly string[], chosen: boolean, trial: () => Loadout, info: string, kind = '') => {
      const control = this.add({
        trial, info: () => info,
        press: () => {
          Object.assign(l, trial());
          this.picked();
        },
      });
      if (chosen) this.start = control;
      return `<tr class="part-row ${kind} ${chosen ? 'chosen' : ''}" data-c="${control}"><td>${t(name)}</td>${cells.map((x) => `<td>${x}</td>`).join('')}</tr>`;
    };
    let title: string;
    let head: string[];
    let rows: string;
    if (typeof what === 'string') {
      const h = CHASSIS[this.view].hardpoints.find((x) => x.id === what)!;
      const now = l.weapons[what] ?? null;
      title = `${t(SECTION_NAMES[h.section])} · ${t(TYPE[h.type])}, ${t(SIZE[h.size]!)}`;
      head = ['Damage', 'Heat', 'Reload', 'Range', 'Tons'];
      const fit = (id: WeaponId | null) => () => ({
        ...l, weapons: { ...l.weapons, [what]: id }, sets: refit(id),
      });
      const refit = (id: WeaponId | null) => {
        const sets = structuredClone(l.sets);
        // A changed weapon keeps the buttons of its place.
        if (id && !sets.some((s) => buttonOf(s, what))) place(sets, what, id);
        tidy(sets, { ...l.weapons, [what]: id });
        return sets;
      };
      const keys = (id: WeaponId) => [...new Set(refit(id).flatMap((s) => buttonOf(s, what) ?? []))].map((g) => `<kbd>${groupLabel(g)}</kbd>`).join(' ');
      rows = item('empty', ['', '', '', '', ''], now === null, fit(null), '')
        + weaponsFor(h).map((id) => {
          const w = WEAPONS[id];
          return item(w.name, [`${w.salvo > 1 ? `${w.salvo}×` : ''}${w.damage}`, `${w.heat}`, `${w.cooldown} s`, `${w.range} m`, `${w.tons}`], id === now, fit(id), `${keys(id) ? t('Fires with {0}', keys(id)) : t('No button is free; X puts it on one')}. ${t(NOTES[id])}`, h.type);
        }).join('');
    } else if (tool) {
      const now = l.tools[what];
      title = t('Tools');
      head = ['Tons'];
      const fit = (id: GearId | null) => () => ({ ...l, tools: replaced(l.tools, what, id) });
      rows = item('empty', [''], !now, fit(null), '') + GEAR_IDS.filter((id) => id === now || !l.tools.includes(id)).map((id) => item(GEAR[id].name, [`${GEAR[id].tons}`], id === now, fit(id), t(GEAR[id].text), 'device')).join('');
    } else {
      const now = l.modules[what];
      title = t('Modules');
      head = ['Tons'];
      const fit = (id: ModuleId | null) => () => ({ ...l, modules: replaced(l.modules, what, id) });
      rows = item('empty', [''], !now, fit(null), '') + MODULE_IDS.filter((id) => id === now || !l.modules.includes(id)).map((id) => item(MODULES[id].name, [`${MODULES[id].tons}`], id === now, fit(id), t(MODULES[id].text))).join('');
    }
    return `<header><b>${title}</b><span class="places"><kbd>LT</kbd>${t(typeof what === 'string' ? 'other place' : 'other socket')}<kbd>RT</kbd></span></header><div class="scroll"><table class="picker"><tr><th></th>${head.map((x) => `<th>${t(x)}</th>`).join('')}</tr>${rows}</table></div>`;
  }
}

/** A list with something else in one place, or with nothing there. */
function replaced<T>(list: readonly T[], at: number, by: T | null): T[] {
  const others = list.filter((x, i) => i !== at && x !== by);
  return by === null ? others : [...others.slice(0, at), by, ...others.slice(at)];
}

/** What the numbers do not say; every weapon needs a line. */
const NOTES: Record<WeaponId, string> = {
  laserS: 'Hits at once and weighs only a ton, but does not reach far',
  laserM: 'Hits at once, so there is no need to aim ahead',
  pulse: 'Three quick pulses; keep the reticle on one part until all have hit',
  laserL: 'Hits at once even far away, but runs hot',
  gun: 'Steady fire with hardly any heat; hold the trigger',
  gunH: 'Strong steady fire with little heat; hold the trigger and stay on the target',
  cannonL: 'Two shells that reach far; aim ahead of a moving target',
  cannonH: 'One heavy shell; aim well ahead of a moving target',
  buster: 'Nine times the damage to buildings, three times to gates; closed bunkers do not stop it',
  torpedo: 'Made for water, where it follows the selected target; on land it reaches only 110 m',
  cryo: 'Slows an enemy and its weapons down; turns water into ice that carries you',
  vortex: 'Draws all enemies around the hit together for three seconds, light ones the most',
  pulsar: 'Goes through walls, hits everybody in a narrow cone and shakes them',
  disc: 'Flies back from walls up to four times, so it reaches around corners',
  thermite: 'Sticks to whatever it hits and burns on for seven seconds',
  rifle: 'Hard to hear from afar and hides where you are',
  arc: 'Overheats its target; enough hits shut it down',
  scatter: 'Nine pellets at once, deadly up close',
  sniper: 'One very strong shot across the whole map; use the sniper mode',
  mortar: 'Fires over hills at the selected target, damages everything nearby',
  guided10: 'Needs a lock on the target', guided20: 'Needs a lock on the target',
  rockets6: 'Unguided, best at short range', gauss: 'Almost no heat',
  flame: 'Heats its target up; hold the trigger, pull it lightly to save heat',
  beam: 'Hold it on one spot: it grows hotter and cuts faster and faster',
  prism: 'Seven coloured rays side by side, all hit a big target up close',
  saber: 'Leaps at an enemy in front. Pull the trigger lightly for a quick cut, deep for a heavy one',
  plasma: 'The deeper the trigger, the stronger the shot, its heat and its reload',
  lance: 'Goes through everybody in line. The deeper the trigger, the stronger the shot',
  saw: 'Hold it into the enemy. The deeper the trigger, the faster it runs',
  hammer: 'Slow, but a full blow knocks the enemy off balance for two seconds',
  swarm: 'Twelve small missiles share out all marked enemies in front of you',
};
const describe = (id: WeaponId) => {
  const w = WEAPONS[id];
  return t('Damage {0} · heat {1} · {2} s · {3} m', `${w.salvo > 1 ? `${w.salvo}× ` : ''}${w.damage}`, w.heat, w.cooldown, w.range);
};
