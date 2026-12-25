import type { HangarView } from '../gfx/Hangar';
import { PAINTS } from '../gfx/mechShapes';
import { SPECIALS } from '../sim/abilities';
import { SMOOTH, type Measured, type Verdict } from './Benchmark';
import { DIFFICULTIES, buy, type Save, type Settlement } from '../sim/campaign';
import type { Checkpoint } from '../sim/checkpoint';
import { CHASSIS, CHASSIS_IDS, SECTION_NAMES, type ChassisId, type Hardpoint } from '../sim/chassis';
import {
  BASE_SINKS, ENGINES, GEAR, GEAR_IDS, MAX_EXTRA_SINKS, MODULES, MODULE_IDS, freeTons, install, mechStats, playerLoadout, problems, roomAt, sameKit, usedTons, weaponsFor,
  type GearId, type Loadout, type ModuleId,
} from '../sim/loadout';
import { t } from '../i18n';
import { NOTES, figures, icon } from './arsenal';
import { controllerPicture } from './controller';
import { block, room, sign, tighten } from './pictograms';
import { AREAS, CAMPAIGN_IDS, MISSIONS, MISSION_IDS, THREATS, createArena, type MissionId } from '../sim/missions';
import { MAX_PRESETS, NAME_LENGTH, cleanName, freeName, fromPreset, presetNamed, presetsOf, storePreset } from '../sim/presets';
import { SEATS, SQUAD_GEAR, SQUAD_MODULES, companions, going, loadoutOf, memberLoadout, pressure, resize, seats, type Member } from '../sim/squad';
import { Btn } from '../input/gamepad';
import { GROUP_ORDER, TRIGGERS, groupLabel, setLabel } from '../input/layout';
import { GROUPS, SET_NAMES, assign, buttonOf, inside, lead, placesOf, slotOf, together, unused, type Group } from '../sim/sets';
import { stamp, type Chapter } from '../sim/journal';
import { chart } from './chart';
import { nameOf, stateOf } from './MissionLog';
import { sourceName, type WeaponLine } from '../sim/battle';
import { WEAPONS, type SlotType, type WeaponId } from '../sim/weapons';
import type { Direction } from '../input/InputManager';
import { ASSISTS, COMPUTERS, QUALITIES, SENSITIVITIES, type Settings } from './settings';
import { VERSION } from '../version';

export type Page = 'title' | 'campaign' | 'missions' | 'brief' | 'squad' | 'arms' | 'systems' | 'settings' | 'controls' | 'pause' | 'result' | 'log' | 'loading' | 'test' | 'none';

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
  launch(id: MissionId, loadout?: Loadout, from?: Checkpoint): void;
  resume(): void;
  /** Read the goals and the radio messages beside the map. */
  log(): void;
  leave(): void;
  click(kind: 'move' | 'ok' | 'no'): void;
  report(): string;
  /** Picture of a mech, or null until it has been taken */
  mechPicture(l: Loadout): HTMLCanvasElement | null;
}

/**
 * The same buttons do the same thing on every page:
 * the D-pad moves the highlight and changes the value between the two arrows, A confirms, B goes one step back,
 * the shoulder buttons switch between the menus at the top, X and Y do what the bottom line says.
 * Every page fits on the screen as a whole; nothing scrolls.
 */
interface Control {
  press?: () => void;
  /** Left and right change its value */
  change?: (by: number) => void;
  /** What A does, for the bottom line */
  does?: string;
  /** Explanation shown while the control is highlighted */
  info?: () => string;
  /** Place of a weapon in the mech, to show it there and on the buttons */
  slot?: string;
  /** The mech as it would be after choosing this part */
  trial?: () => Loadout;
  /** Runs when the highlight arrives here */
  enter?: () => void;
  /** The first tap only highlights it, the second one confirms. */
  gentle?: boolean;
}

/** Where a part is being put: a place for a weapon by its name, or a socket for a module or a tool by its number */
interface Place {
  what: string | number;
  tool: boolean;
}

/** What a button of the controller does on a page. Shown in the bottom line; the D-pad never goes there. */
interface Action {
  button: number;
  press: () => void;
}
const KEYS: Record<number, string> = { [Btn.A]: 'A', [Btn.B]: 'B', [Btn.X]: 'X', [Btn.Y]: 'Y', [Btn.View]: 'VIEW', [Btn.Menu]: 'MENU' };

/** The order for a goal and the last messages about it, as many as fit on the page. Null stands for those left out. */
function gist(said: Chapter['said']): (Chapter['said'][number] | null)[] {
  const last: (typeof said)[number][] = [];
  let room = 620 - (said[0]?.text.length ?? 0);
  for (const e of said.slice(1).reverse()) {
    room -= Math.max(90, e.text.length);
    if (room < 0) break;
    last.unshift(e);
  }
  return said.length ? [said[0]!, ...(last.length < said.length - 1 ? [null] : []), ...last] : [];
}

const money = (v: number) => `${Math.round(v).toLocaleString('en-US').replaceAll(',', ' ')} ₡`;
const SIZE = ['', 'small', 'medium', 'large'];
/** Names over the slots */
const PLACE = { ra: 'R. arm', rt: 'R. torso', ct: 'Centre', lt: 'L. torso', la: 'L. arm' } as const;
const TYPE: Record<SlotType, string> = { energy: 'energy', ballistic: 'ballistic', missile: 'missile' };
/** The menus between which the shoulder buttons switch */
const TABS = [['missions', 'Missions'], ['squad', 'Squad'], ['arms', 'Weapons'], ['systems', 'Systems'], ['settings', 'Settings']] as const;
const cycle = (v: number, by: number, n: number) => (v + by + n) % n;
/** The space that every page is laid out for: an iPhone on its side without its rounded corners. Other screens show it larger or smaller. */
const DESIGN = { w: 750, h: 371 };

const PICTURES = import.meta.glob<string>('./missions/*.jpg', { eager: true, query: '?url', import: 'default' });
const photo = (id: MissionId) => PICTURES[`./missions/${id === 'range' ? 'training' : id}.jpg`] ?? '';

/** Menus as plain HTML, operated by controller, keyboard or touch. */
export class Menus {
  readonly root = document.createElement('div');
  page: Page = 'title';
  mission: MissionId = 'canyon';
  /** Whose mech is being fitted out: 0 is the player, then the pilots of the squad */
  who = 0;
  /** A mech is being chosen for somebody. */
  private choosing = false;
  /** Hardpoint or socket for which a part is being chosen */
  private picking: Place | null = null;
  private returnTo = 0;
  /** The stored loadouts of this mech are listed in place of the weapons. */
  private shelf = false;
  /** Name under which the loadout is about to be stored, while it is being typed */
  private naming: string | null = null;
  /** Control to begin with on a new page */
  private start = -1;
  /** Finger movement over the mech since the last frame */
  readonly drag = { x: 0, y: 0 };
  private focus = 0;
  private controls: Control[] = [];
  private actions: Action[] = [];
  /** Pictures on the page that have not been taken yet */
  private pictures: (() => HTMLCanvasElement | null)[] = [];
  /** Where B leads from the menus at the top, and from the pages that can be opened from several places */
  private home: 'title' | 'brief' = 'title';
  private readonly parent = { settings: 'title' as Page, controls: 'title' as Page };
  /** A second press is needed: to buy this mech, or to throw away a loadout */
  private confirming: string | null = null;
  /** A weapon is waiting for the button that should fire it in one of the sets. */
  mapping: { slot: string } | null = null;
  /** Weapon set that is being changed */
  private side = 0;
  private outcome: { settlement: Settlement; stats: string; weapons: readonly WeaponLine[]; log: readonly Chapter[]; from: Checkpoint | null } | null = null;
  private copied = '';
  private scale = 1;

  constructor(parent: HTMLElement, private readonly host: MenuHost) {
    this.root.id = 'menu';
    parent.append(this.root);
    this.watchDrag();
    this.watchTyping();
    this.root.addEventListener('click', (e) => {
      const at = (name: string) => (e.target as HTMLElement).closest<HTMLElement>(`[data-${name}]`)?.dataset[name];
      const [action, tab, id] = [at('a'), at('t'), at('c')];
      if (action === 'ok') return this.confirm();
      if (action) return this.run(this.actions[Number(action)]);
      if (tab) return this.go(Number(tab));
      const control = this.controls[Number(id ?? -1)];
      if (!control) return;
      const known = this.focus === Number(id);
      this.focus = Number(id);
      const part = at('part');
      if (!known) control.enter?.();
      if (known || !control.gentle) {
        if (control.change) control.change(part === 'less' ? -1 : 1);
        else control.press?.();
      }
      this.host.click('ok');
      this.render();
    });
  }

  /** What is typed belongs to the name alone and must not reach the game. */
  private watchTyping(): void {
    const typed = (e: Event) => (e.target instanceof HTMLInputElement ? e.target : null);
    this.root.addEventListener('keydown', (e) => {
      if (!typed(e)) return;
      e.stopPropagation();
      if (e.repeat || e.isComposing || (e.key !== 'Enter' && e.key !== 'Escape')) return;
      e.preventDefault();
      if (e.key === 'Enter') this.confirm();
      else this.other(Btn.B);
    });
    this.root.addEventListener('input', (e) => {
      const field = typed(e);
      if (!field || this.naming === null) return;
      this.naming = field.value;
      this.root.querySelector('.naming p')!.innerHTML = this.nameNote();
    });
    // The keyboard of a phone may have pushed the page up.
    this.root.addEventListener('focusout', (e) => typed(e) && window.scrollTo(0, 0));
  }

  /** Turn the mech with a finger or the mouse. */
  private watchDrag(): void {
    let last: { x: number; y: number } | null = null;
    this.root.addEventListener('pointerdown', (e) => {
      last = (e.target as HTMLElement).closest('.stage') ? { x: e.clientX, y: e.clientY } : null;
    });
    window.addEventListener('pointermove', (e) => {
      if (!last) return;
      this.drag.x += e.clientX - last.x;
      this.drag.y += e.clientY - last.y;
      last = { x: e.clientX, y: e.clientY };
    });
    for (const type of ['pointerup', 'pointercancel'] as const) window.addEventListener(type, () => (last = null));
  }

  /** Fit the pages into the space beside the notch, whatever the size of the screen. */
  resize(w: number, h: number): void {
    this.scale = Math.min(w / DESIGN.w, h / DESIGN.h) || 1;
    Object.assign(this.root.style, { width: `${w / this.scale}px`, height: `${h / this.scale}px`, transform: `scale(${this.scale})` });
  }

  open(page: Page, focus = page === 'brief' ? -1 : 0): void {
    if (page === 'title') this.home = 'title';
    this.page = page;
    this.focus = focus;
    this.copied = '';
    this.confirming = null;
    this.choosing = false;
    this.picking = null;
    this.shelf = false;
    this.naming = null;
    this.mapping = null;
    this.render();
  }

  showResult(settlement: Settlement, stats: string, weapons: readonly WeaponLine[], log: readonly Chapter[], from: Checkpoint | null): void {
    this.outcome = { settlement, stats, weapons, log, from };
    this.open('result');
  }

  // ---- Whose mech ----------------------------------------------------------------------------

  private get member(): Member | null {
    return this.host.save.squad[this.who - 1] ?? null;
  }

  private loadoutFor(who: number): Loadout {
    const { save } = this.host;
    return who ? loadoutOf(save.squad[who - 1]!) : save.loadouts[save.current];
  }

  get loadout(): Loadout {
    return this.loadoutFor(this.who);
  }

  /** The loadout with whatever is highlighted already in it */
  private get tried(): Loadout {
    return this.controls[this.focus]?.trial?.() ?? this.loadout;
  }

  private get nameOf(): string {
    return this.member?.name ?? t('YOU');
  }

  /** What the hangar behind the menus shows. `w` and `h` are the size of the whole picture, `left` and `top` where the menus begin in it. */
  view(w: number, h: number, left: number, top: number): HangarView {
    const { save } = this.host;
    const x = (v: number) => (left + v * this.scale) / w;
    const y = (v: number) => (top + v * this.scale) / h;
    const width = this.root.clientWidth;
    const height = this.root.clientHeight;
    const tall = (v: number) => (v * this.scale) / h;
    if (this.page === 'squad') {
      const mechs = [0, ...save.squad.keys()].map((_, i) => (i === this.who ? this.tried : this.loadoutFor(i)));
      const cell = width / (SEATS + 1);
      return { mode: 'row', mechs, across: mechs.map((_, i) => x(cell * (i + 0.5))), down: y((66 + height - 132) / 2 + 4), tall: tall(height - 222), chosen: this.who, out: mechs.map((_, i) => i > 0 && !save.squad[i - 1]!.on) };
    }
    // Behind its slots the mech stands still and faces the player.
    if (this.page === 'arms') return { mode: 'plan', mechs: [this.tried], across: [x((248 + width) / 2)], down: y((height + 2) / 2), tall: tall(height - 142) };
    if (this.page === 'systems') return { mode: 'bench', mechs: [this.tried], across: [x(118)], down: y(height * 0.54), tall: tall(height - 158) };
    return { mode: 'front', mechs: [0, 1, 2, 3].filter((i) => !i || save.squad[i - 1]!.on).map((i) => this.loadoutFor(i)), across: [x(width * 0.6)], down: y(height * 0.52), tall: tall(height * 0.68) };
  }

  // ---- Controller ----------------------------------------------------------------------------

  move(d: Direction): void {
    if (this.naming !== null) return;
    const control = this.controls[this.focus];
    if ((d === 'left' || d === 'right') && control?.change) {
      control.change(d === 'left' ? -1 : 1);
      this.host.click('move');
      this.render();
      return;
    }
    const best = this.next(d);
    if (best < 0) return;
    this.focus = best;
    this.confirming = null;
    this.host.click('move');
    this.controls[best]!.enter?.();
    this.render();
  }

  /** The nearest control in a direction as it lies on the screen */
  private next(d: Direction): number {
    const items = [...this.root.querySelectorAll<HTMLElement>('[data-c]')];
    const vertical = d === 'up' || d === 'down';
    // Lists in columns are read like a newspaper: below the last line of a column comes the next column.
    if (vertical && this.page === 'settings') {
      const to = this.focus + (d === 'up' ? -1 : 1);
      return to < this.controls.length ? to : -1;
    }
    const here = items.find((i) => Number(i.dataset.c) === this.focus)?.getBoundingClientRect();
    if (!here) return -1;
    let best = -1;
    let score = Infinity;
    for (const item of items) {
      const r = item.getBoundingClientRect();
      const dx = r.left + r.width / 2 - here.left - here.width / 2;
      const dy = r.top + r.height / 2 - here.top - here.height / 2;
      const [along, across] = d === 'up' ? [-dy, dx] : d === 'down' ? [dy, dx] : d === 'left' ? [-dx, dy] : [dx, dy];
      if (along < 4) continue;
      // Up and down stay in the column, left and right in the line where there is one.
      const apart = vertical ? Math.max(r.left, here.left) - Math.min(r.right, here.right) : Math.max(r.top, here.top) - Math.min(r.bottom, here.bottom);
      if (vertical && apart > -4) continue;
      const s = along + Math.abs(across) * (vertical ? 1 : 2.5) + (apart > -4 ? 500 : 0);
      if (s < score) {
        score = s;
        best = Number(item.dataset.c);
      }
    }
    return best;
  }

  confirm(): void {
    if (this.naming !== null) {
      this.storeNamed();
      return this.render();
    }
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

  /** One step back */
  back(): void {
    const { page } = this;
    if (page === 'pause') this.host.resume();
    else if (this.naming !== null) this.naming = null;
    else if (this.shelf) {
      this.shelf = false;
      this.focus = this.returnTo;
      this.confirming = null;
    } else if (this.picking) this.cancel();
    else if (this.choosing) this.open('squad', this.who);
    else if (page === 'brief') this.atlas();
    else if (page === 'missions' || page === 'campaign') this.open('title');
    else if (page === 'squad' || page === 'arms' || page === 'systems') this.open(this.home);
    else if (page === 'settings') this.open(this.parent.settings === 'pause' ? 'pause' : this.home);
    else if (page === 'controls') this.open(this.parent.controls);
    else if (page === 'log') this.open('result', 1);
    else if (page === 'result') this.atlas();
    else if (page === 'test') this.openSettings('title');
  }

  /** The shoulder buttons always switch between the menus at the top. */
  shoulder(by: number): void {
    if (this.naming !== null) return;
    const now = TABS.findIndex(([page]) => page === (this.page === 'brief' || this.page === 'campaign' ? 'missions' : this.page));
    if (now >= 0 && !(this.page === 'settings' && this.parent.settings === 'pause')) this.go(cycle(now, by, TABS.length));
  }

  /** Open one of the menus at the top. */
  private go(tab: number): void {
    this.host.click('move');
    if (this.page === 'brief') this.home = 'brief';
    const [page] = TABS[tab]!;
    if (page === 'settings') this.openSettings('title');
    else if (page === 'missions') this.atlas();
    else this.open(page, page === 'squad' ? this.who : 0);
  }

  // ---- Parts of pages ------------------------------------------------------------------------

  private add(c: Control): number {
    this.controls.push(c);
    return this.controls.length - 1;
  }

  /** Something that only a finger uses */
  private touch(press: () => void): number {
    return this.actions.push({ button: -1, press }) - 1;
  }

  private button(label: string, press: () => void, kind = '', note = ''): string {
    return `<button class="b ${kind}" data-c="${this.add({ press })}">${t(label)}${note ? `<small>${note}</small>` : ''}</button>`;
  }

  /** The bottom line: what the buttons do here. B is always first and A always last. */
  private keys(list: readonly (readonly [button: number, label: string, press: () => void, kind?: string] | null)[], confirm = true): string {
    const order = [Btn.B, Btn.Menu, Btn.View, Btn.X, Btn.Y] as number[];
    const items = list.filter((x) => x !== null).sort((a, b) => order.indexOf(a[0]) - order.indexOf(b[0])).map(([button, label, press, kind]) => {
      this.actions.push({ button, press });
      return `<button class="key ${kind ?? ''}" data-a="${this.actions.length - 1}"><kbd class="k${KEYS[button]}">${KEYS[button]}</kbd>${t(label)}</button>`;
    });
    return `<div class="keys">${items.join('')}${confirm ? '<button class="key main" data-a="ok"><kbd class="kA">A</kbd><span class="does"></span></button>' : ''}</div>`;
  }

  private tabs(active: Page): string {
    return `<div class="tabs"><kbd>LB</kbd>${TABS.map(([page, name], i) => `<button class="tab ${page === active ? 'active' : ''}" data-t="${i}">${t(name)}</button>`).join('')}<kbd>RB</kbd><span>${money(this.host.save.credits)}</span></div>`;
  }

  /** Row whose value changes with left and right. */
  private row(label: string, value: string, change: (by: number) => void, note = '', more: Partial<Control> = {}): string {
    return `<div class="row" data-c="${this.add({ change, does: 'Change', ...more })}"><span class="l">${label}</span><i data-part="less"></i><span class="v">${value}</span><i data-part="more"></i><span class="n">${note}</span></div>`;
  }

  private picture(of: () => HTMLCanvasElement | null): string {
    this.pictures.push(of);
    return `<canvas class="pic" width="224" height="104" data-pic="${this.pictures.length - 1}"></canvas>`;
  }

  /** Put pictures that are ready into their places. */
  paint(): void {
    for (const e of this.root.querySelectorAll<HTMLCanvasElement>('canvas[data-pic]')) {
      const from = this.pictures[Number(e.dataset.pic)]?.();
      if (!from) continue;
      delete e.dataset.pic;
      e.getContext('2d')!.drawImage(from, 0, 0, e.width, e.height);
    }
  }

  private render(): void {
    this.controls = [];
    this.actions = [];
    this.pictures = [];
    this.start = -1;
    const { root } = this;
    root.className = `${this.page}${this.picking ? ' picking' : ''}${this.page === 'settings' && this.parent.settings === 'pause' ? ' over' : ''}`;
    root.innerHTML = this.page === 'none' ? '' : this.page === 'controls' ? this.controls_() : this[this.page]();
    if (this.start >= 0 && this.focus < 0) this.focus = this.start;
    this.focus = Math.max(0, Math.min(this.focus, this.controls.length - 1));
    if (this.page === 'brief') this.drawMap();
    this.paint();
    tighten(root);
    this.mark();
    // A phone opens its keyboard only if this happens during a tap; after a button of the controller one taps the field.
    const field = root.querySelector('input');
    field?.focus({ preventScroll: true });
    field?.select();
  }

  /** Show what is highlighted and what belongs to it. */
  private mark(): void {
    const control = this.controls[this.focus];
    const put = (where: string, html: () => string) => {
      const e = this.root.querySelector(where);
      if (e) e.innerHTML = html();
    };
    for (const e of this.root.querySelectorAll<HTMLElement>('[data-c]')) e.classList.toggle('on', Number(e.dataset.c) === this.focus);
    for (const e of this.root.querySelectorAll<HTMLElement>('[data-slot]')) e.classList.toggle('mine', !!control?.slot && e.dataset.slot === (e.matches('.trigger') ? lead(this.loadout.weapons, control.slot) : control.slot));
    put('.does', () => t(control?.does ?? 'Select'));
    put('.detail', () => control?.info?.() ?? '');
    put('.strip', () => this.stats());
  }

  // ---- Title and missions --------------------------------------------------------------------

  private title(): string {
    const { save } = this.host;
    const along = save.squad.filter((m) => m.on);
    const next = CAMPAIGN_IDS.find((id) => !save.completed[id]) ?? CAMPAIGN_IDS[0]!;
    const items = this.button('Campaign', () => this.atlas(next), 'main', t(AREAS.find((a) => a.missions.includes(next))!.name))
      + this.button('Missions', () => this.atlas(CAMPAIGN_IDS.includes(this.mission) ? MISSION_IDS[0]! : this.mission), '', t('{0} battlefields', MISSION_IDS.length))
      + this.button('Squad', () => this.open('squad', (this.who = 0)), '', along.length ? t('you and {0}', along.map((m) => m.name).join(', ')) : t('you go alone'))
      + this.button('Weapons', () => ((this.who = 0), this.open('arms')), '', t(CHASSIS[save.current].name))
      + this.button('Settings', () => this.openSettings('title')) + this.button('Controls', () => this.openControls('title'));
    return `<div class="hero"><h1>IRON<br>VANGUARD</h1><nav>${items}</nav></div><div class="version">${VERSION.join('<br>')}</div>`
      + `<p class="tip">${t('Connect a controller. The first tap on the screen turns on the sound.')}</p>${this.keys([])}`;
  }

  private readonly tiles: readonly MissionId[] = [...MISSION_IDS, 'training', 'proving', 'range'];

  /** Open the page on which a mission stands. */
  private atlas(id = this.mission): void {
    this.mission = id;
    const part = CAMPAIGN_IDS.indexOf(id);
    this.open(part < 0 ? 'missions' : 'campaign', Math.max(0, part < 0 ? this.tiles.indexOf(id) : part));
  }

  private campaign(): string {
    return this.missions(CAMPAIGN_IDS);
  }

  private missions(tiles = this.tiles): string {
    const { save } = this.host;
    let cards = tiles.map((id) => {
      const m = MISSIONS[id];
      const done = save.completed[id] ?? 0;
      const control = this.add({ gentle: true, does: 'Briefing', enter: () => (this.mission = id), press: () => ((this.mission = id), this.open('brief')) });
      return `<button class="tile" data-c="${control}" style="background-image:url(${photo(id)})"><b>${t(m.name)}</b>${m.threat ? `<span class="threat">${'▮'.repeat(m.threat)}</span>` : ''}${done ? '<u>✓</u>' : ''}</button>`;
    }).join('');
    const area = AREAS.find((a) => a.missions.includes(tiles[Math.max(0, Math.min(this.focus, tiles.length - 1))]!));
    if (area) cards = `<h3>${t(area.name)}<small>${t(area.text)}</small></h3>${cards}${area.ahead.map((name) => `<div class="tile ahead"><b>${t(name)}</b><small>${t('in preparation')}</small></div>`).join('')}`;
    // The highlight decides what is shown at the side.
    this.mission = tiles[Math.max(0, Math.min(this.focus, tiles.length - 1))]!;
    const m = MISSIONS[this.mission];
    const done = save.completed[this.mission] ?? 0;
    const { min, max } = seats(m);
    const facts = [
      ['Threat', m.threat ? `<span class="threat">${'▮'.repeat(m.threat)}${'▯'.repeat(THREATS - m.threat)}</span>` : t('none')],
      ['Pay', this.mission === 'arena' ? t('{0} per mech', money(m.pay)) : m.pay ? money(m.pay) : '–'],
      ['Squad', this.mission === 'training' ? t('one wingman') : max === 0 ? t('you go alone') : min ? t('all {0}', min) : t('up to {0}', max)],
      ['Won', done ? `${done}×` : t('not yet')],
    ].map(([k, v]) => `<span><small>${t(k!)}</small>${v}</span>`).join('');
    return `${this.tabs('missions')}<div class="atlas"><div class="tiles${area ? ' area' : ''}">${cards}</div><article><div class="photo" style="background-image:url(${photo(this.mission)})"><small>${t(m.type)}</small><h2>${t(m.name)}</h2><span>${t(m.place)}</span></div>`
      + `<div class="facts">${facts}</div><p>${t(m.brief)}</p>${(m.echo?.(save.choices) ?? []).map((line) => `<p class="echo">${t(line)}</p>`).join('')}</article></div>${this.keys([[Btn.B, 'Back', () => this.back()]])}`;
  }

  private brief(): string {
    const m = MISSIONS[this.mission];
    const { save } = this.host;
    const l = save.loadouts[save.current];
    const { min, max } = seats(m);
    const along = going(save.squad, m);
    const bad = [t(problems(l)[0] ?? ''), ...along.map((x) => (problems(loadoutOf(x)).length ? `${x.name}: ${t(problems(loadoutOf(x))[0]!)}` : ''))].find(Boolean);
    const level = DIFFICULTIES[save.difficulty]!;
    const rows = this.row(t('Difficulty'), t(level.name), (by) => {
      save.difficulty = cycle(save.difficulty, by, DIFFICULTIES.length);
      this.host.store();
    }, m.pay ? t('pay ×{0}', level.pay) : '')
      + this.row(t('Your mech'), t(CHASSIS[save.current].name), (by) => {
        save.current = save.owned[cycle(save.owned.indexOf(save.current), by, save.owned.length)]!;
        this.host.store();
      }, `${CHASSIS[save.current].tons} t`, { does: 'Weapons', press: () => ((this.home = 'brief'), (this.who = 0), this.open('arms')) });
    const more = Math.round((pressure(m, companions(along)) - 1) * 100);
    const names = along.map((x) => `${x.name} · ${t(CHASSIS[x.chassis].name)}`).join(', ');
    const party = this.mission === 'training' || max === 0
      ? `<div class="row still"><span class="l">${t('Squad')}</span><span class="v">${t(this.mission === 'training' ? 'one wingman' : 'you go alone')}</span></div>`
      : this.row(t('Squad'), min ? t('all {0} are needed', min) : along.length ? t('you + {0}', along.length) : t('you go alone'), (by) => {
        if (min) return this.host.click('no');
        resize(save.squad, Math.max(0, Math.min(max, along.length + by)));
        this.host.store();
      }, more ? t('enemy +{0} %', more) : '', { does: 'Squad', press: () => ((this.home = 'brief'), this.open('squad', this.who)) });
    this.start = this.add({ does: bad ? 'Repair loadout' : 'Launch', press: () => (bad ? this.open('systems') : ((this.rig = save.current), this.host.launch(this.mission))) });
    if (bad) this.who = problems(l).length ? 0 : save.squad.indexOf(along.find((x) => problems(loadoutOf(x)).length)!) + 1;
    const goals = m.goals.map((g, i) => `<li class="${g.startsWith('Bonus') ? 'bonus' : ''}">${m.route && i < m.route.length ? `<i>${i + 1}</i>` : '<i>·</i>'}${t(g)}</li>`).join('');
    return `${this.tabs('missions')}<div class="plan"><canvas class="map" width="560" height="560"></canvas><div class="sheet"><header><h2>${t(m.name)}</h2><span>${t(m.type)} · ${t(m.place)}</span></header>`
      + `<ol>${goals}</ol><div class="rows">${rows}${party}<p class="names">${names}</p></div><button class="b go ${bad ? 'bad' : ''}" data-c="${this.start}">${bad ? bad : t('Launch')}</button></div></div>`
      + this.keys([[Btn.B, 'Missions', () => this.back()], this.mission === 'training' ? null : [Btn.Y, 'Squad', () => ((this.home = 'brief'), this.open('squad', this.who))]]);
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

  // ---- Squad ---------------------------------------------------------------------------------

  private squad(): string {
    const { save } = this.host;
    if (this.choosing) return this.chooser();
    const list = [null, ...save.squad];
    const cards = list.map((m, who) => {
      const l = this.loadoutFor(who);
      const c = CHASSIS[l.chassis];
      const out = m !== null && !m.on;
      const control = this.add({ gentle: true, does: 'Change mech', enter: () => (this.who = who), press: () => this.choose() });
      const bad = problems(l)[0];
      return `<div class="seat ${out ? 'out' : ''}" data-c="${control}"><div class="who"><b>${m ? m.name : t('YOU')}</b><span>${t(out ? 'stays home' : m ? 'goes along' : 'commander')}</span></div><div class="what"><b>${t(c.name)}</b><span>${c.tons} t</span></div><div class="arms">${bad ? `<strong>${t(bad)}</strong>` : armament(l)}</div></div>`;
    }).join('');
    return `${this.tabs('squad')}<div class="strip"></div><div class="squadron">${cards}</div>`
      + this.keys([[Btn.B, 'Back', () => this.back()], this.member ? [Btn.X, this.member.on ? 'Leave home' : 'Take along', () => this.toggle(this.who)] : null, [Btn.Y, 'Weapons', () => this.open('arms')]]);
  }

  private toggle(who: number): void {
    const m = this.host.save.squad[who - 1];
    if (!m) return;
    m.on = !m.on;
    this.host.store();
  }

  private choose(): void {
    this.choosing = true;
    this.focus = CHASSIS_IDS.indexOf(this.loadout.chassis);
  }

  /** Mechs from which one is chosen for the player or a pilot. It already stands in the row while it is highlighted. */
  private chooser(): string {
    const { save } = this.host;
    const { member } = this;
    const cards = CHASSIS_IDS.map((id) => {
      const c = CHASSIS[id];
      const owned = save.owned.includes(id);
      const l = member ? (member.loadouts[id] ?? memberLoadout(id)) : save.loadouts[id];
      const count = (type: SlotType) => c.hardpoints.filter((h) => h.type === type).length;
      const control = this.add({
        gentle: true, does: owned ? 'Choose' : 'Buy', trial: () => l,
        press: () => {
          if (!owned) {
            if (save.credits < c.price) return this.host.click('no');
            if (this.confirming !== id) return void (this.confirming = id);
            buy(save, id);
          }
          if (member) member.chassis = id;
          else save.current = id;
          this.host.store();
          this.open('squad', this.who);
        },
        info: () => {
          const special = SPECIALS[id];
          if (!owned) return save.credits < c.price ? t('You need {0} more', money(c.price - save.credits)) : this.confirming === id ? `<strong>${t('Press A again to buy it for {0}', money(c.price))}</strong>` : t('A buys this mech for {0}', money(c.price));
          return member ? armament(l) : `<b>${t(special.name)}</b> · ${t(special.text)} · ${t('In battle: hold D-pad →')}`;
        },
      });
      const now = l === this.loadout;
      return `<div class="seat pick ${now ? 'now' : ''}" data-c="${control}"><div class="what"><b>${t(c.name)}</b><span>${c.tons} t</span></div>${this.picture(() => this.host.mechPicture(l))}<div class="slots">${(['energy', 'ballistic', 'missile'] as const).map((type) => `<q class="${type}">${count(type)}</q>`).join('')}<span>${owned ? t(c.role) : money(c.price)}</span></div></div>`;
    }).join('');
    return `${this.tabs('squad')}<div class="strip"></div><div class="squadron choosing">${cards}</div><div class="detail over"></div>${this.keys([[Btn.B, 'Cancel', () => this.back()]])}`;
  }

  /** Whose mech it is, its weight and what it can do. While a part is highlighted, what it would change. */
  private stats(): string {
    const now = this.loadout;
    const next = this.tried;
    const c = CHASSIS[next.chassis];
    const [a, b] = [mechStats(now), mechStats(next)];
    const cooling = (s: typeof a) => Math.min(1, s.cooling / Math.max(0.01, s.hps));
    const [was, used] = [usedTons(now), usedTons(next)];
    const cell = (label: string, before: number, after: number, text: string) => {
      const [from, to] = [Math.min(1, before), Math.min(1, after)].map((v) => v * 100) as [number, number];
      const kind = after > before + 1e-6 ? 'up' : after < before - 1e-6 ? 'down' : '';
      return `<div class="cell ${kind}"><span>${t(label)}</span><b>${t(text)}</b><i><u style="width:${Math.min(from, to)}%"></u><s style="left:${Math.min(from, to)}%;width:${Math.abs(to - from)}%"></s></i></div>`;
    };
    const change = next.chassis === now.chassis && used !== was ? ` <em>${used > was ? '+' : '−'}${Math.abs(used - was).toFixed(1)}</em>` : '';
    return `<div class="owner"><b>${this.nameOf}</b><span>${t(c.name)}</span></div>`
      + `<div class="cell weight ${used > c.tons ? 'over' : ''}"><span>${t('Weight')}</span><b>${used.toFixed(1)}${change} / ${c.tons} t</b><i><u style="width:${Math.min(100, (used / c.tons) * 100)}%"></u></i></div>`
      + cell('Armor', now.armor / 21, next.armor / 21, `${next.armor} t`) + cell('Speed', a.speed / 45, b.speed / 45, `${Math.round(b.speed * 3.6)} km/h`)
      + cell('Firepower', a.dps / 45, b.dps / 45, `${b.dps.toFixed(1)}/s`) + cell('Cooling', cooling(a), cooling(b), `${Math.round(cooling(b) * 100)} %`)
      + cell('Jump', a.jetTime / 5.8, b.jetTime / 5.8, b.jetTime ? `${b.jetTime.toFixed(1)} s` : 'none');
  }

  // ---- Weapons -------------------------------------------------------------------------------

  /** The hardpoint to which a place belongs */
  private bay(at: string): Hardpoint | null {
    return CHASSIS[this.loadout.chassis].hardpoints.find((h) => h.id === slotOf(at)) ?? null;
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

  /** Hits and damage of each weapon at the last visit to the test range */
  private practice: { who: number; chassis: ChassisId; lines: readonly WeaponLine[] } | null = null;

  backFromRange(weapons: readonly WeaponLine[]): void {
    this.practice = { who: this.who, chassis: this.loadout.chassis, lines: weapons };
    this.open('arms');
  }

  private testMech(): void {
    if (problems(this.loadout).length) return this.host.click('no');
    this.mission = 'range';
    this.host.launch('range', this.loadout);
  }

  /** The slots over the mech, where they sit on it, and beside them the list of what fits into the highlighted one */
  private arms(): string {
    // Listed first, because the slots already show what is highlighted in the list.
    const picking = this.picking ? String(this.picking.what) : null;
    const list = this.shelf ? this.presets() : picking ? this.arsenal(picking, true) : '';
    const l = this.tried;
    const { hardpoints } = CHASSIS[l.chassis];
    const { sets, weapons } = l;
    const mine = this.who === 0;
    const missing = unused(sets, weapons);
    const { practice } = this;
    const about = (h: Hardpoint, at: string): string => {
      const id = weapons[at] ?? null;
      const line = practice?.who === this.who && practice.chassis === l.chassis ? practice.lines.find((x) => x.id === id && x.shots > 0) : undefined;
      const text = this.mapping ? `<strong>${t('Press RT, LT, LB or B for {0}', t(WEAPONS[weapons[this.mapping.slot]!].name))}</strong> · ${t(SET_NAMES[this.side]!)}, ${t('← → other set')}`
        : !id ? t('Room for a {0} {1} weapon', t(SIZE[roomAt(h, weapons, at)]!), t(TYPE[h.type])) : mine && missing.includes(lead(weapons, at)) ? `<strong>${t('No button fires it.')}</strong> ${t('X puts it on a button')}`
          : line ? t('On the test range: {0} % hits, {1} damage', Math.round((line.hits / line.shots) * 100), Math.round(line.damage))
            : together(weapons, at) > 1 ? t('{0} of them here fire together; the figures are for one', together(weapons, at)) : t(NOTES[id]);
      return `<p>${text}</p>${figures(id, id)}`;
    };
    // The mech faces the player, so its right arm is on the left.
    const sections = ['ra', 'rt', 'ct', 'lt', 'la'] as const;
    /** Places of the weapons in a hardpoint, and the next one if there is room for more */
    const places = (h: Hardpoint) => placesOf(h.id).filter((p, i, all) => weapons[p] || ((!i || weapons[all[i - 1]!]) && roomAt(h, weapons, p) > 0));
    const order = sections.flatMap((section) => hardpoints.filter((h) => h.section === section).flatMap(places));
    const slots = sections.map((section) => {
      const points = hardpoints.filter((h) => h.section === section).map((h) => `<div class="point">${places(h).map((at) => {
        const id = weapons[at] ?? null;
        const gun = lead(weapons, at);
        // While a weapon is being chosen the D-pad stays in the list; a finger may still go to another place.
        const tie = this.shelf ? '' : picking ? `data-a="${this.touch(() => this.pickAt(at))}"`
          : `data-c="${this.add({ slot: at, gentle: true, does: id ? 'Change weapon' : 'Choose weapon', press: () => this.pick(at), info: () => about(h, at) })}"`;
        const keys = !id || !mine ? '' : missing.includes(gun) ? '<kbd class="none">?</kbd>' : sets.map((s) => {
          const g = buttonOf(s, gun);
          return `<kbd class="${g ? '' : 'no'}">${g ? groupLabel(g) : ''}</kbd>`;
        }).join('');
        return `<div class="bay ${h.type}" data-slot="${at}" ${tie}><span class="art">${id ? block(id) : room(roomAt(h, weapons, at))}</span><em>${keys}</em></div>`;
      }).join('')}</div>`).join('');
      return `<div class="place ${section}">${points ? `<h5>${t(PLACE[section])}</h5>${points}` : ''}</div>`;
    }).join('');
    const bad = problems(l)[0];
    const legend = `<div class="legend">${(['energy', 'ballistic', 'missile'] as const).map((type) => `<span class="${type}"><i></i>${t(TYPE[type])}</span>`).join('')}${bad ? `<strong>${t(bad)}</strong>` : mine ? `<span class="sides">${t('Buttons: close above, long range below')}</span>` : ''}</div>`;
    // The slots of the largest mech need the whole height.
    const full = (['rt', 'lt'] as const).some((section) => hardpoints.filter((h) => h.section === section).reduce((n, h) => n + h.size, 0) > 4);
    const board = this.mapping ? `<div class="board">${sets.map((set, side) => `<div class="triggers ${side === this.side ? 'waiting' : ''}"><b>${t(SET_NAMES[side]!)}</b>${GROUP_ORDER.map((g) => {
      const slot = set[g];
      const id = slot ? weapons[slot] : null;
      // With a finger the waiting weapon goes where one taps.
      return `<button class="trigger ${id ? '' : 'idle'}" data-slot="${slot ?? ''}" data-a="${this.touch(() => ((this.side = side), this.map(TRIGGERS[g - 1]!)))}"><kbd>${groupLabel(g)}</kbd>${id ? label(l, slot!) : '—'}</button>`;
    }).join('')}</div>`).join('')}</div>` : '';
    const keys = this.shelf ? this.shelfKeys() : picking ? this.keys([[Btn.B, 'Cancel', () => this.back()]])
      // While a weapon waits for its button, B is one of those buttons.
      : this.mapping ? this.keys([[Btn.X, 'Cancel', () => this.map(Btn.X)]], false) : this.keys([[Btn.B, 'Back', () => this.back()], [Btn.Y, 'Test range', () => this.testMech(), bad ? 'bad' : ''],
        [Btn.View, 'Next pilot', () => this.nextPilot()], [Btn.Menu, 'Presets', () => this.openShelf()], mine ? [Btn.X, 'Set button', () => this.beginMapping()] : null]);
    const at = order[Math.max(0, Math.min(this.focus, order.length - 1))]!;
    return `${this.tabs('arms')}<div class="strip"></div>${list || this.arsenal(at, false)}<div class="scheme"><div class="slots ${full ? 'full' : ''}">${slots}</div>${legend}${board}<div class="detail"></div></div>${keys}${this.naming === null ? '' : this.nameField()}`;
  }

  // ---- Presets ---------------------------------------------------------------------------------

  private openShelf(): void {
    this.returnTo = this.focus;
    this.shelf = true;
    const at = presetsOf(this.host.save.presets, this.loadout.chassis).findIndex((p) => sameKit(p.loadout, this.loadout));
    this.focus = at + 1;
  }

  /** The stored loadouts of this mech. The highlighted one is already in the slots and in the values above. */
  private presets(): string {
    const { save } = this.host;
    const now = this.loadout;
    const list = presetsOf(save.presets, now.chassis);
    const stored = list.some((p) => sameKit(p.loadout, now));
    const first = this.add({
      does: 'Save', press: () => this.beginNaming(),
      info: () => `<p>${t('Weapons, buttons, armor, engine, modules and tools under a name of your own')}</p><p class="dim">${t('{0} of {1} places taken', list.length, MAX_PRESETS)}</p>`,
    });
    const rows = list.map((p) => {
      const trial = () => fromPreset(p, now, this.who > 0);
      const used = sameKit(trial(), now);
      const [load, remove] = [`load ${p.name}`, `delete ${p.name}`];
      const control = this.add({
        trial, gentle: true, does: this.confirming === load ? 'Load anyway' : used ? 'Keep' : 'Load',
        press: () => {
          // What is not stored anywhere would be lost.
          if (!stored && !used && this.confirming !== load) return void (this.confirming = load);
          this.confirming = null;
          if (!used) {
            Object.assign(now, trial());
            this.host.store();
          }
          this.back();
        },
        info: () => {
          const parts = [...trial().modules.map((x) => MODULES[x].name), ...trial().tools.map((x) => GEAR[x].name)].map((x) => t(x)).join(', ');
          const text = this.confirming === load ? `<strong>${t('The present loadout is not saved and would be lost.')}</strong>` : this.confirming === remove ? `<strong>${t('Press again to delete it.')}</strong>` : used ? t('This is what the mech carries now.') : '';
          return `<p>${text || t('Loads everything except the paint')}</p><p class="dim">${parts || t('No modules or tools')}</p>`;
        },
      });
      return `<div class="gun ${used ? 'now' : ''} ${freeTons(p.loadout) < 0 ? 'heavy' : ''}" data-c="${control}"><b>${escape(p.name)}</b><small>${usedTons(trial()).toFixed(1)}</small></div>`;
    });
    return `<section class="arsenal shelf live"><header><b>${t('Presets')}</b>${CHASSIS[now.chassis].name}</header><div class="heads"><span>${t('Name')}</span><span>${t('Tons')}</span></div><div class="gun new" data-c="${first}"><b>+ ${t('Save this loadout')}</b></div>${rows.join('')}</section>`;
  }

  private shelfKeys(): string {
    if (this.naming !== null) return this.keys([[Btn.B, 'Cancel', () => this.back()]]);
    const { presets } = this.host.save;
    const p = presetsOf(presets, this.loadout.chassis)[this.focus - 1];
    return this.keys([[Btn.B, 'Back', () => this.back()], p ? [Btn.Y, this.confirming === `delete ${p.name}` ? 'Press again to delete' : 'Delete', () => {
      if (this.confirming !== `delete ${p.name}`) return void (this.confirming = `delete ${p.name}`);
      this.confirming = null;
      presets.splice(presets.indexOf(p), 1);
      this.host.store();
    }, this.confirming === `delete ${p.name}` ? 'bad' : ''] : null]);
  }

  private beginNaming(): void {
    this.naming = freeName(this.host.save.presets, this.loadout.chassis);
  }

  /** What storing under the typed name would do */
  private nameNote(): string {
    const { presets } = this.host.save;
    const { chassis } = this.loadout;
    if (!cleanName(this.naming ?? '')) return `<strong>${t('It needs a name.')}</strong>`;
    if (presetNamed(presets, chassis, this.naming!)) return `<strong>${t('Replaces the preset of this name.')}</strong>`;
    if (presetsOf(presets, chassis).length >= MAX_PRESETS) return `<strong>${t('All places are taken. Use the name of one to replace it.')}</strong>`;
    return t('Type a name, or keep this one.');
  }

  /** It stands at the top, because the keyboard of a phone covers the lower half. */
  private nameField(): string {
    return `<div class="naming"><h4>${t('Name of the preset')}</h4><div><input type="text" value="${escape(this.naming!)}" maxlength="${NAME_LENGTH}" autocomplete="off" autocorrect="off" autocapitalize="words" spellcheck="false" enterkeyhint="done" aria-label="${t('Name of the preset')}">`
      + `<button class="b" data-a="${this.touch(() => this.back())}">${t('Cancel')}</button><button class="b on" data-a="ok">${t('Save')}</button></div><p>${this.nameNote()}</p></div>`;
  }

  private storeNamed(): void {
    const { presets } = this.host.save;
    if (!storePreset(presets, this.naming!, this.loadout)) return this.host.click('no');
    this.host.click('ok');
    this.focus = presetsOf(presets, this.loadout.chassis).indexOf(presetNamed(presets, this.loadout.chassis, this.naming!)!) + 1;
    this.naming = null;
    this.host.store();
  }

  /** Everything that fits into a place, as a list. It is only read until a weapon is being chosen. */
  private arsenal(at: string, choosing: boolean): string {
    const l = this.loadout;
    const h = this.bay(at)!;
    const now = l.weapons[at] ?? null;
    const row = (id: WeaponId | null, i: number) => {
      const w = id && WEAPONS[id];
      const trial = () => install(l, at, id);
      const tie = choosing ? `data-c="${this.add({
        // Without its weapon the place is taken by the next one, and the free cells follow.
        slot: id || !now ? at : placesOf(h.id)[inside(l.weapons, h.id).length - 1]!, trial, gentle: true, does: id === now ? 'Keep' : id ? 'Install' : 'Remove',
        press: () => {
          Object.assign(l, trial());
          this.cancel();
          this.host.store();
        },
        info: () => `<p>${id ? t(NOTES[id]) : t('Leaves this place free and saves weight')}</p>${figures(id, now)}`,
      })}"` : `data-a="${this.touch(() => (this.pick(at), (this.focus = i)))}"`;
      if (choosing && id === now) this.start = this.controls.length - 1;
      return `<div class="gun ${id === now ? 'now' : ''} ${freeTons(trial()) < 0 ? 'heavy' : ''}" ${tie}><span class="size">${id ? `<i>${'<u></u>'.repeat(w!.size)}</i>${sign(id)}` : ''}</span><b>${t(w ? w.name : 'empty')}</b><small>${w ? w.tons.toFixed(1) : ''}</small></div>`;
    };
    const size = roomAt(h, l.weapons, at);
    return `<section class="arsenal ${h.type} ${choosing ? 'live' : ''}" data-of="${at}"><header><b>${t(SECTION_NAMES[h.section])}</b>${t(SIZE[size]!)} · ${t(TYPE[h.type])}</header><div class="heads"><span>${t('Slots')}</span><span>${t('Name')}</span><span>${t('Tons')}</span></div>${[null, ...weaponsFor(h, size)].map(row).join('')}</section>`;
  }

  private beginMapping(): void {
    const { slot } = this.controls[this.focus] ?? {};
    if (slot && this.loadout.weapons[slot]) this.mapping = { slot: lead(this.loadout.weapons, slot) };
    else this.host.click('no');
  }

  private nextPilot(): void {
    this.who = cycle(this.who, 1, SEATS + 1);
    this.focus = 0;
    this.confirming = null;
  }

  private pick(what: string | number, tool = false): void {
    this.returnTo = this.focus;
    this.picking = { what, tool };
    this.focus = -1;
  }

  /** A finger goes to another place while a weapon is being chosen. */
  private pickAt(at: string): void {
    this.picking = null;
    this.render();
    const i = this.controls.findIndex((c) => c.slot === at);
    this.focus = Math.max(0, i);
    this.pick(this.controls[this.focus]!.slot!);
  }

  private cancel(): void {
    this.picking = null;
    this.focus = this.returnTo;
  }

  /** Modules or tools that fit into a socket. The mech and its values already show the highlighted one. */
  private picker(what: number, tool: boolean): string {
    const l = this.loadout;
    const mine = this.who === 0;
    const tiles = <T extends ModuleId | GearId>(key: 'modules' | 'tools', all: readonly T[], from: Record<T, { name: string; tons: number; text: string }>, kind: string) => {
      const list = l[key] as readonly (ModuleId | GearId)[] as readonly T[];
      const now = list[what] ?? null;
      return [null, ...all.filter((id) => id === now || !list.includes(id))].map((id) => {
        const trial = () => ({ ...l, [key]: replaced(list, what, id) });
        const control = this.add({
          trial, gentle: true, does: id === now ? 'Keep' : 'Install',
          press: () => {
            Object.assign(l, trial());
            this.cancel();
            this.host.store();
          },
          info: () => `<h3>${t(id ? from[id].name : 'empty')}</h3><p>${t(id ? from[id].text : 'Leaves this place free and saves weight')}</p>`,
        });
        if (id === now) this.start = control;
        return `<div class="item ${id ? kind : 'none'} ${id === now ? 'chosen' : ''} ${freeTons(trial()) < 0 ? 'heavy' : ''}" data-c="${control}">${id ? icon(id) : '<span class="nothing">–</span>'}<b>${t(id ? from[id].name : 'empty')}</b>${id ? `<small>${from[id].tons} t</small>` : ''}</div>`;
      }).join('');
    };
    const items = tool ? tiles('tools', mine ? GEAR_IDS : SQUAD_GEAR, GEAR, 'device') : tiles('modules', mine ? MODULE_IDS : SQUAD_MODULES, MODULES, 'module');
    return `${this.tabs('systems')}<div class="strip"></div><div class="stage half"></div><section class="panel"><header><b>${t(tool ? 'Tools' : 'Modules')}</b> ${mine ? '' : t('what {0} can use', this.nameOf)}</header><div class="grid">${items}</div><div class="detail about"></div></section>${this.keys([[Btn.B, 'Cancel', () => this.back()]])}`;
  }

  // ---- Systems -------------------------------------------------------------------------------

  private systems(): string {
    if (this.picking) return this.picker(Number(this.picking.what), this.picking.tool);
    const { save } = this.host;
    const l = this.loadout;
    const c = CHASSIS[l.chassis];
    const mine = this.who === 0;
    const step = (label: string, value: string, key: 'engine' | 'armor' | 'sinks' | 'jets', size: number, max: number, min: number, note: string, about: string) => {
      const per = size * (key === 'armor' ? 2 : 1);
      const level = Array.from({ length: Math.round((max - min) / per) }, (_, i) => `<i class="${(l[key] - min) / per > i ? 'full' : ''}"></i>`).join('');
      return this.row(`${t(label)}<span class="level">${level}</span>`, value, (by) => {
        l[key] = Math.max(min, Math.min(max, l[key] + by * size));
        this.host.store();
      }, note, { info: () => `${t(about)} · ${freeTons(l) < 0 ? `<strong>${t('Overweight by {0} t', (-freeTons(l)).toFixed(1))}</strong>` : t('Free: {0} t', freeTons(l).toFixed(1))}` });
    };
    const sockets = (label: string, n: number, list: readonly (ModuleId | GearId)[], from: Record<string, { name: string; tons: number; text: string }>, tool: boolean) =>
      `<div class="sockets"><h4>${t(label)}<small>${list.length} / ${n}</small></h4>${Array.from({ length: n }, (_, i) => {
        const id = list[i];
        const control = this.add({ press: () => this.pick(i, tool), does: id ? 'Change' : 'Choose', info: () => (id ? `<b>${t(from[id]!.name)}</b> · ${t(from[id]!.text)}` : tool && mine ? t('In battle: hold {0} for the tool wheel. A uses a tool, D-pad ↓ or Y puts it on that button', setLabel()) : t('Room for one more')) });
        return `<div class="socket ${tool ? 'device' : 'module'} ${id ? '' : 'empty'}" data-c="${control}">${id ? icon(id) : ''}<b>${id ? t(from[id]!.name) : t('empty')}</b><small>${id ? `${from[id]!.tons} t` : ''}</small></div>`;
      }).join('')}</div>`;
    const bad = problems(l)[0];
    const rows = step('Armor', `${l.armor} t`, 'armor', 0.5, c.maxArmor, 1, `max ${c.maxArmor} t`, 'Every ton makes each part last longer')
      + step('Engine', t(ENGINES[l.engine]!), 'engine', 1, ENGINES.length - 1, 0, `${Math.round(mechStats(l).speed * 3.6)} km/h`, 'A stronger one is faster and heavier')
      + step('Heat sinks', `${BASE_SINKS} + ${l.sinks}`, 'sinks', 1, MAX_EXTRA_SINKS, 0, `${mechStats(l).cooling.toFixed(1)}/s`, 'They cool the weapons; one ton each')
      + step('Jump jets', `${l.jets} / ${c.maxJets}`, 'jets', 1, c.maxJets, 0, l.jets ? `${mechStats(l).jetTime.toFixed(1)} s` : '', 'More jets carry the mech longer')
      + this.row(`${t('Paint')}<span class="level paint">${[PAINTS[l.paint]!.main, PAINTS[l.paint]!.second, PAINTS[l.paint]!.accent].map((x) => `<i style="background:#${x.toString(16).padStart(6, '0')}"></i>`).join('')}</span>`, t(PAINTS[l.paint]!.name), (by) => {
        l.paint = cycle(l.paint, by, PAINTS.length);
        this.host.store();
      });
    return `${this.tabs('systems')}<div class="strip"></div><div class="stage half"></div><section class="panel"><div class="rows">${rows}</div>${sockets('Modules', c.moduleSlots, l.modules, MODULES, false)}${sockets('Tools', c.toolSlots, l.tools, GEAR, true)}<div class="detail"></div></section>`
      + this.keys([[Btn.B, 'Back', () => this.back()], [Btn.View, 'Next pilot', () => this.nextPilot()], [Btn.Y, 'Test range', () => this.testMech(), bad ? 'bad' : ''],
        [Btn.X, this.confirming === 'reset' ? 'Press again to reset' : 'Usual loadout', () => {
          if (this.confirming !== 'reset') return void (this.confirming = 'reset');
          this.confirming = null;
          const usual = { ...(mine ? playerLoadout(l.chassis) : memberLoadout(l.chassis)), paint: l.paint };
          if (this.member) this.member.loadouts[l.chassis] = usual;
          else save.loadouts[l.chassis] = usual;
          this.host.store();
        }, this.confirming === 'reset' ? 'bad' : '']]);
  }

  // ---- Settings and the rest -----------------------------------------------------------------

  private openSettings(from: Page): void {
    this.parent.settings = from;
    this.open('settings');
  }

  private openControls(from: Page): void {
    this.parent.controls = from;
    this.open('controls');
  }

  private controls_(): string {
    return `<header><h2>${t('Controls')}</h2><span>${t('Press buttons to light them up.')}</span></header>${controllerPicture(this.fired())}${this.keys([[Btn.Menu, 'Back', () => this.back()]], false)}`;
  }

  /** Weapons of the player's mech by the name of their button */
  private fired(): Record<string, string> {
    const l = this.loadoutFor(0);
    const name = (slot: string | null) => (slot && l.weapons[slot] ? label(l, slot) : '—');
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
    const set = (label: string, value: string, change: (by: number) => void, about = '') => this.row(t(label), t(value), (by) => {
      change(by);
      this.host.store();
    }, '', { info: () => t(about) });
    const flag = (key: 'vibration' | 'invert' | 'music' | 'voice' | 'crt' | 'fps' | 'hints' | 'intro', label: string, about: string) => set(label, s[key] ? 'On' : 'Off', () => (s[key] = !s[key]), about);
    const inside = this.parent.settings === 'pause';
    const picture = set('Resolution', QUALITIES[s.quality]!, (by) => (s.quality = cycle(s.quality, by, QUALITIES.length)), t('Automatic lowers it when the battle would stutter. Now {0}', this.host.resolution()))
      + set('Reticle', s.ownReticle ? 'Individual' : 'Default', () => (s.ownReticle = !s.ownReticle), s.ownReticle ? 'Shape and colour by mech' : 'The same in every mech')
      + flag('fps', 'Show fps', 'Frames per second in the corner of the display') + flag('hints', 'D-pad help', 'What the D-pad does, on the display in battle')
      + flag('intro', 'Opening scenes', 'Flight over the battlefield and the landing before a mission') + flag('crt', 'Old monitor', 'Scanlines and rounded glass');
    const control = set('Aim speed', `${s.sensitivity + 1} / ${SENSITIVITIES.length}`, (by) => (s.sensitivity = Math.max(0, Math.min(SENSITIVITIES.length - 1, s.sensitivity + by))), 'How fast the right stick turns the torso')
      + set('Aim assist', ASSISTS[s.assist]!, (by) => (s.assist = cycle(s.assist, by, ASSISTS.length)), 'Slows the reticle down over an enemy and pulls it closer')
      + set('Weapon sets', s.rightBumper ? 'RB' : 'Y', () => (s.rightBumper = !s.rightBumper), 'Button that switches between close and long range weapons. Choose Y if RB does not work on your controller.')
      + flag('invert', 'Inverted aim', 'Pushing the right stick up looks down') + flag('vibration', 'Vibration', 'Not every phone passes it on to the controller');
    const audio = flag('music', 'Music', 'Music in the menus and in battle') + flag('voice', 'Voices', 'Radio and the computer of the mech') + set('Computer', `${s.computer + 1} / ${COMPUTERS}`, (by) => {
      s.computer = cycle(s.computer, by, COMPUTERS);
      this.host.store();
      this.host.sample();
    }, 'Voice of the computer; it speaks when you change it');
    const sheet = (name: string, rows: string) => `<div class="sheet"><h4>${t(name)}</h4>${rows}</div>`;
    return `${inside ? `<header><h2>${t('Settings')}</h2></header>` : this.tabs('settings')}<div class="columns">${sheet('Picture', picture)}${sheet('Controller', control)}${sheet('Sound', audio)}</div><div class="detail foot"></div>`
      + this.keys([[Btn.B, 'Back', () => this.back()], inside ? null : [Btn.X, 'Performance test', () => this.host.test()], [Btn.Y, 'Controls', () => this.openControls('settings')]]);
  }

  private test(): string {
    const { results, verdicts } = this.host.tested()!;
    const half = Math.ceil(results.length / 2);
    const table = (list: readonly Measured[]) => `<table class="guns"><tr><td></td><td>fps</td><td>${t('code')}</td><td>${t('commands')}</td><td>${t('triangles')}</td></tr>${list.map((r) => `<tr><th>${t(r.name)}</th><td class="${r.fps >= SMOOTH ? '' : 'bad'}">${r.fps.toFixed(0)}</td><td>${r.code.toFixed(1)} ms</td><td>${r.calls}</td><td>${Math.round(r.triangles / 1000)} k</td></tr>`).join('')}</table>`;
    return `<header><h2>${t('Performance test')}</h2></header><div class="sheet"><div class="two">${table(results.slice(0, half))}${table(results.slice(half))}</div>`
      + `<ul>${verdicts.map(([text, ...values]) => `<li>${t(text, ...values.map((v) => (typeof v === 'string' ? t(v) : v)))}</li>`).join('') || `<li>${t('The test was stopped too early.')}</li>`}</ul></div>`
      + this.keys([[Btn.B, 'Back', () => this.back()], [Btn.X, 'Repeat', () => this.host.test()], [Btn.Y, this.copied || 'Copy report', () => this.copy()]], false);
  }

  /** The mech on the proving ground, and the one to start again with */
  private rig: ChassisId = 'kondor';

  /** On the proving ground another mech can be chosen on the spot; A starts again with it, and everything stands as before. */
  private swap(): string {
    const { save } = this.host;
    const l = () => save.loadouts[this.rig];
    return this.row(t('Mech'), t(CHASSIS[this.rig].name), (by) => (this.rig = save.owned[cycle(save.owned.indexOf(this.rig), by, save.owned.length)]!), `${CHASSIS[this.rig].tons} t`,
      { does: 'Start again', press: () => (problems(l()).length ? this.host.click('no') : this.host.launch('proving', l())) });
  }

  private pause(): string {
    const proving = this.mission === 'proving';
    return `<div class="hero"><h2>${t('Paused')}</h2><nav>${this.button('Continue', () => this.host.resume(), 'main')}${this.mission === 'range' ? '' : this.button('Mission log', () => this.host.log())}${proving ? this.swap() : ''}${this.button('Settings', () => this.openSettings('pause'))}`
      + `${this.button('Controls', () => this.openControls('pause'))}${proving ? '' : this.button(this.copied || 'Copy report', () => this.copy())}${this.button(this.mission === 'range' ? 'Back to the hangar' : 'Quit mission', () => this.host.leave())}</nav></div>${this.keys([[Btn.B, 'Continue', () => this.host.resume()]])}`;
  }

  private copy(): void {
    const text = this.host.report();
    this.copied = 'Copied';
    navigator.clipboard?.writeText(text).catch(() => window.prompt(t('Copy the report:'), text));
  }

  private loading(): string {
    const m = MISSIONS[this.mission];
    return `<div class="photo" style="background-image:url(${photo(this.mission)})"></div><div class="hero"><h2>${t(m.name)}</h2><p>${t('Preparing the battlefield…')}</p></div>`;
  }

  private showLine(label: string, v: number): string {
    return v === 0 && label !== 'Total' ? '' : `<tr><th>${t(label)}</th><td>${v < 0 ? '−' : '+'}${money(Math.abs(v))}</td></tr>`;
  }

  /** The goals of the last mission and what was said about each of them */
  private log(): string {
    const list = this.outcome!.log;
    const rows = list.map((c, i) => {
      const info = () => (c.state === 'ahead' ? `<p>${t('The mission ended before.')}</p>` : `<h3>${t(c.title)}</h3><small>${stateOf(c)}</small>${c.how ? `<p><b>${t(c.how)}</b></p>` : ''}${gist(c.said).map((e) => (e ? `<p>${stamp(e.at)} ${t(e.text)}</p>` : '<p>…</p>')).join('')}`);
      return `<button class="goal ${c.state} ${c.bonus ? 'bonus' : ''}" data-c="${this.add({ gentle: true, does: 'Back', press: () => this.back(), info })}">${nameOf(c, i)}</button>`;
    }).join('');
    return `<header><h2>${t('Mission log')}</h2><span>${t(MISSIONS[this.mission].name)}</span></header><div class="chronicle"><div class="goals">${rows}</div><div class="detail"></div></div>${this.keys([[Btn.B, 'Back', () => this.back()]], false)}`;
  }

  private result(): string {
    const { settlement: s, stats, weapons, from } = this.outcome!;
    const list = weapons.length ? `<table class="guns"><tr><td></td><td>${t('hits')}</td><td>${t('damage')}</td></tr>${weapons.map((w) => `<tr><th>${t(sourceName(w.id))}</th><td>${w.shots ? Math.round((w.hits / w.shots) * 100) : 0} %</td><td>${Math.round(w.damage)}</td></tr>`).join('')}</table>` : '';
    return `<header><h2 class="${s.won ? 'won' : 'lost'}">${t(s.won ? 'Mission complete' : 'Mission failed')}</h2><span>${t(MISSIONS[this.mission].name)}</span></header><div class="sheet"><div class="two"><table class="pay">`
      + this.showLine('Pay', s.pay) + this.showLine('Bonus objectives', s.bonus) + this.showLine('Enemies destroyed', s.kills)
      + this.showLine('Repairs', -s.repair) + this.showLine('Total', s.total) + `</table>${list}</div><p class="small">${stats}</p></div>`
      + `<div class="choices">${from ? this.button('Go on from the last checkpoint', () => this.host.launch(this.mission, undefined, from), 'main') : ''}${this.button('Continue', () => this.atlas(), from ? '' : 'main')}${this.outcome!.log.length ? this.button('Mission log', () => this.open('log', Math.max(0, this.outcome!.log.filter((c) => !c.bonus && c.state !== 'ahead').length - 1))) : ''}${this.button(from ? 'Start again' : 'Play again', () => this.host.launch(this.mission))}${this.button('Briefing', () => this.open('brief'))}${this.button(this.copied || 'Copy report', () => this.copy())}</div>`
      + this.keys([[Btn.B, 'Missions', () => this.back()]]);
  }
}

/** Text typed by the player, made safe for the page */
const escape = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** A list with something else in one place, or with nothing there. */
function replaced<T>(list: readonly T[], at: number, by: T | null): T[] {
  const others = list.filter((x, i) => i !== at && x !== by);
  return by === null ? others : [...others.slice(0, at), by, ...others.slice(at)];
}

/** Short name of what a button fires; several of the same kind in one hardpoint fire together */
const label = (l: Loadout, at: string): string => `${together(l.weapons, at) > 1 ? `${together(l.weapons, at)}× ` : ''}${t(WEAPONS[l.weapons[at]!].short)}`;

/** All weapons of a mech in one line, in the colours of their types */
function armament(l: Loadout): string {
  const arms = CHASSIS[l.chassis].hardpoints.flatMap((h) => inside(l.weapons, h.id));
  return [...new Set(arms)].map((id) => {
    const n = arms.filter((x) => x === id).length;
    return `<q class="${WEAPONS[id].type}">${n > 1 ? `${n}× ` : ''}${t(WEAPONS[id].short)}</q>`;
  }).join('');
}
