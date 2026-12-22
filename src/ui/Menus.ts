import { PAINTS } from '../gfx/mechShapes';
import { DIFFICULTIES, buy, type Save, type Settlement } from '../sim/campaign';
import { CHASSIS, CHASSIS_IDS, SECTION_NAMES, type ChassisId, type Hardpoint } from '../sim/chassis';
import {
  BASE_SINKS, ENGINES, MAX_EXTRA_SINKS, MODULES, MODULE_IDS, defaultGroup, defaultLoadout, freeTons, isDevice, mechStats, problems, usedTons, weaponsFor,
  type Group, type Loadout, type ModuleId,
} from '../sim/loadout';
import { t } from '../i18n';
import { controllerPicture } from './controller';
import { MISSIONS, MISSION_IDS, type MissionId } from '../sim/missions';
import { groupLabel, usesRightBumper } from '../input/layout';
import type { WeaponLine } from '../sim/battle';
import { WEAPONS, type SlotType, type WeaponId } from '../sim/weapons';
import type { Direction } from '../input/InputManager';
import { ASSISTS, COMPUTERS, QUALITIES, SENSITIVITIES, type Settings } from './settings';

export type Page = 'controls' | 'title' | 'missions' | 'brief' | 'lab' | 'settings' | 'pause' | 'result' | 'loading' | 'none';

export interface MenuHost {
  save: Save;
  settings: Settings;
  /** Picture size in use, for example 1748×804 */
  resolution(): string;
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
  /** The mech as it would be after choosing this part */
  trial?: () => Loadout;
}

const money = (v: number) => `${Math.round(v).toLocaleString('en-US').replaceAll(',', ' ')} ₡`;
const SIZE = ['', 'small', 'medium', 'large'];
const TYPE: Record<SlotType, string> = { energy: 'energy', ballistic: 'ballistic', missile: 'missile' };
const TABS = ['Mech', 'Weapons', 'Systems'] as const;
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
  private picking: { what: string | number } | null = null;
  private returnTo = 0;
  /** Row of the picker to begin with */
  private start = -1;
  /** Finger movement over the mech since the last frame */
  readonly drag = { x: 0, y: 0 };
  /** Direction of the turn button that is held down */
  turning = 0;
  private focus = 0;
  private controls: Control[] = [];
  private from: Page = 'title';
  private outcome: { settlement: Settlement; stats: string; weapons: readonly WeaponLine[] } | null = null;
  private copied = '';

  constructor(parent: HTMLElement, private readonly host: MenuHost) {
    this.root.id = 'menu';
    parent.append(this.root);
    this.view = host.save.current;
    this.watchDrag();
    this.root.addEventListener('click', (e) => {
      const target = (e.target as HTMLElement).closest<HTMLElement>('[data-c]');
      if (!target) return;
      const control = this.controls[Number(target.dataset.c)];
      if (!control) return;
      this.focus = Number(target.dataset.c);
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
    // Go to the nearest control in that direction as it lies on the screen.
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
      const s = along + Math.abs(across) * 2.5;
      if (s < score) {
        score = s;
        best = Number(item.dataset.c);
      }
    }
    if (best < 0) return;
    this.focus = best;
    this.host.click('move');
    this.mark();
  }

  confirm(): void {
    const control = this.controls[this.focus];
    if (!control) return;
    if (control.press) control.press();
    else control.change?.(1);
    this.host.click('ok');
    this.render();
  }

  extra(): void {
    const control = this.controls[this.focus];
    if (!control?.extra) return;
    control.extra();
    this.host.click('ok');
    this.render();
  }

  back(): void {
    if (this.page === 'title' || this.page === 'loading' || this.page === 'none') return;
    this.host.click('move');
    if (this.page === 'pause') this.host.resume();
    else if (this.page === 'brief') this.open('missions', MISSION_IDS.indexOf(this.mission));
    else if (this.page === 'lab' && this.picking) {
      this.cancel();
      this.render();
    } else if (this.page === 'lab') this.leaveLab();
    else if (this.page === 'settings' || this.page === 'controls') this.open(this.from);
    else if (this.page === 'result') this.open('missions');
    else this.open('title');
  }

  shoulder(by: number): void {
    if (this.page !== 'lab' || this.picking) return;
    this.tab = cycle(this.tab, by, TABS.length);
    this.focus = TABS.length;
    this.host.click('move');
    this.render();
  }

  // ---- Pages ---------------------------------------------------------------------------------

  private add(c: Control): number {
    this.controls.push(c);
    return this.controls.length - 1;
  }

  private button(label: string, press: () => void, kind = ''): string {
    return `<button class="b ${kind}" data-c="${this.add({ press })}">${t(label)}</button>`;
  }

  /** Row whose value changes with left and right. */
  private row(label: string, value: string, change: (by: number) => void, note = '', extra?: { label: string; run?: () => void }, info?: () => string): string {
    const id = this.add({ change, extra: extra?.run, info });
    return `<div class="row" data-c="${id}"><span class="l">${t(label)}</span><i data-part="less">◀</i><span class="v">${t(value)}</span><i data-part="more">▶</i>`
      + `<span class="n">${t(note)}</span>${extra ? `<em data-part="extra">${extra.label}</em>` : ''}</div>`;
  }

  private render(): void {
    this.controls = [];
    this.start = -1;
    const { root } = this;
    root.className = this.page;
    const scroll = root.querySelector('.scroll')?.scrollTop ?? 0;
    root.innerHTML = this.page === 'none' ? '' : this.page === 'controls' ? this.controls_() : this[this.page]();
    if (this.start >= 0 && this.focus === 0) this.focus = this.start;
    this.focus = Math.max(0, Math.min(this.focus, this.controls.length - 1));
    const list = root.querySelector('.scroll');
    if (list) list.scrollTop = scroll;
    this.mark();
  }

  private mark(): void {
    for (const e of this.root.querySelectorAll<HTMLElement>('[data-c]')) {
      const on = Number(e.dataset.c) === this.focus;
      e.classList.toggle('on', on);
      if (on) e.scrollIntoView({ block: 'nearest' });
    }
    const hint = this.root.querySelector('.detail');
    if (hint) hint.innerHTML = (this.page === 'lab' && !this.picking && this.tried ? `${t('Last test, hits and damage:')} ${this.tried}<br>` : '') + (this.controls[this.focus]?.info?.() ?? '') || t(this.picking ? '' : usesRightBumper() ? 'LB and RB switch tabs, the right stick turns the mech' : 'LT and RT switch tabs, the right stick turns the mech');
    const stats = this.root.querySelector('.stats');
    if (stats) stats.innerHTML = this.stats();
  }

  private title(): string {
    return `<h1>IRON<br>VANGUARD</h1><nav>${this.button('Missions', () => this.open('missions'), 'main')}`
      + `${this.button('Hangar', () => this.openLab())}${this.button('Controls', () => this.openControls('title'))}${this.button('Settings', () => this.openSettings('title'))}</nav>`
      + `<footer><b>${t(CHASSIS[this.host.save.current].name)}</b> · ${money(this.host.save.credits)}<span>${t('Connect a controller. The first tap on the screen turns on the sound.')}</span></footer>`;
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
        + `<span class="threat">${'▮'.repeat(m.threat)}${'▯'.repeat(4 - m.threat)}</span><span>${id === 'arena' ? `${money(m.pay)} / mech` : money(m.pay)}</span>${done ? `<u>${t('done {0}×', done)}</u>` : ''}</button>`;
    }).join('');
    return `<header><h2>${t('Missions')}</h2><span>${money(this.host.save.credits)}</span></header><div class="cards">${cards}</div>`
      + `<div class="bottom">${this.button('Back', () => this.open('title'))}${this.button('Training', () => {
        this.mission = 'training';
        this.open('brief');
      })}${this.button('Hangar', () => this.openLab())}</div>`;
  }

  private brief(): string {
    const m = MISSIONS[this.mission];
    const { save, settings } = this.host;
    const l = save.loadouts[save.current];
    const bad = problems(l);
    // The training needs one for its last lesson.
    const choice = m.wingman && this.mission !== 'training';
    const wingman = choice ? this.row('Wingman', settings.wingman ? CHASSIS[m.wingman!].name : 'Stays home', () => {
      settings.wingman = !settings.wingman;
      this.host.store();
    }, settings.wingman ? '' : 'you fight alone') : '';
    const start = this.button('Launch', () => (bad.length ? this.openLab() : this.host.launch(this.mission)), 'main');
    const level = this.row('Difficulty', DIFFICULTIES[save.difficulty]!.name, (by) => {
      save.difficulty = cycle(save.difficulty, by, DIFFICULTIES.length);
      this.host.store();
    }, t('pay ×{0}', DIFFICULTIES[save.difficulty]!.pay));
    const mech = this.row('Mech', CHASSIS[save.current].name, (by) => {
      save.current = this.view = save.owned[cycle(save.owned.indexOf(save.current), by, save.owned.length)]!;
      this.host.store();
    }, bad.length ? `<strong>${t(bad[0]!)}</strong>` : `${CHASSIS[save.current].tons} t`);
    return `<header><h2>${t(m.name)}</h2><span>${t(m.place)}</span></header><div class="sheet"><div class="text"><p>${t(m.brief)}</p><ul>${m.goals.map((g) => `<li>${t(g)}</li>`).join('')}</ul></div>`
      + `${choice ? '' : `<p class="small">Wingman: ${t(m.wingman ? CHASSIS[m.wingman].name : 'none')}</p>`}${level}${mech}${wingman}</div>`
      + `<div class="bottom">${this.button('Back', () => this.back())}${this.button('Edit mech', () => this.openLab())}${start}</div>`;
  }

  private openSettings(from: Page): void {
    this.from = from;
    this.open('settings');
  }

  private openControls(from: Page): void {
    this.from = from;
    this.open('controls');
  }

  private controls_(): string {
    return `<header><h2>${t('Controls')}</h2><span>${t('Press buttons to light them up. Back: Menu or a tap.')}</span></header>${controllerPicture()}`
      + `<div class="bottom">${this.button('Back', () => this.back())}</div>`;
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
    const flag = (key: 'vibration' | 'invert' | 'rightBumper' | 'music' | 'voice' | 'crt' | 'fps' | 'intro', label: string, note = '') => this.row(label, s[key] ? 'On' : 'Off', () => {
      s[key] = !s[key];
      this.host.store();
    }, note);
    return `<header><h2>${t('Settings')}</h2></header><div class="sheet scroll">`
      + this.row('Resolution', QUALITIES[s.quality]!, (by) => {
        s.quality = cycle(s.quality, by, QUALITIES.length);
        this.host.store();
      }, this.host.resolution())
      + flag('fps', 'Show fps', 'and share of full resolution')
      + this.row('Language', s.language === 'sk' ? 'Slovenčina' : 'English', () => {
        s.language = s.language === 'sk' ? 'en' : 'sk';
        this.host.store();
      }, s.language === 'sk' ? 'English' : 'Slovenčina')
      + this.row('Aim sensitivity', `${s.sensitivity + 1} / ${SENSITIVITIES.length}`, (by) => {
        s.sensitivity = Math.max(0, Math.min(SENSITIVITIES.length - 1, s.sensitivity + by));
        this.host.store();
      })
      + this.row('Aim assist', ASSISTS[s.assist]!, (by) => {
        s.assist = cycle(s.assist, by, ASSISTS.length);
        this.host.store();
      }, 'pulls shots to the target')
      + flag('rightBumper', 'Right bumper (RB)', s.rightBumper ? 'fires group 3' : 'off: RT LT LB B fire')
      + flag('invert', 'Invert vertical axis') + flag('vibration', 'Vibration', 'if controller and browser support it') + flag('crt', 'Old monitor picture', 'scanlines, mask, lower resolution')
      + flag('music', 'Music') + flag('voice', 'Voices')
      + this.row('Computer voice', `${s.computer + 1} / ${COMPUTERS}`, (by) => {
        s.computer = cycle(s.computer, by, COMPUTERS);
        this.host.store();
        this.host.sample();
      }, 'plays a sample')
      + flag('intro', 'Opening scenes')
      + `</div><div class="bottom">${this.button('Back', () => this.back())}</div>`;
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
    this.from = this.page === 'result' ? 'missions' : this.page;
    this.view = this.host.save.current;
    this.tab = 0;
    this.picking = null;
    this.open('lab', TABS.length);
  }

  private leaveLab(): void {
    this.view = this.host.save.current;
    this.picking = null;
    this.open(this.from === 'lab' ? 'title' : this.from);
  }

  /** Results of the last visit to the test range, shown in the workshop. */
  private tried = '';

  backFromRange(weapons: readonly WeaponLine[]): void {
    this.tried = weapons.filter((w) => w.shots > 0).map((w) => `${t(WEAPONS[w.id].name)} ${Math.round((w.hits / w.shots) * 100)} %, ${Math.round(w.damage)}`).join(' · ');
    this.open('lab', TABS.length);
  }

  private testMech(): void {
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
    const side = `<div class="stage"></div><div class="turn"><i data-turn="-1">◀</i><i data-turn="1">▶</i></div><div class="name"><b>${t(c.name)}</b><span>${t(c.role)} · ${c.tons} t</span></div><div class="stats"></div>`;
    if (this.picking) return `${side}<section>${this.picker(this.picking)}<div class="detail"></div><div class="bottom">${this.button('Cancel', () => this.cancel())}</div></section>`;
    const tabs = TABS.map((tab, i) => {
      const id = this.add({ press: () => { this.tab = i; } });
      return `<button class="tab ${i === this.tab ? 'active' : ''}" data-c="${id}">${t(tab)}</button>`;
    }).join('');
    const body = [() => this.labMech(l), () => this.labWeapons(l), () => this.labSystems(l)][this.tab]!();
    const bad = problems(l);
    const ready = owned
      ? this.button(bad.length ? bad[0]! : 'Done', () => (bad.length ? this.host.click('no') : this.leaveLab()), bad.length ? 'bad' : 'main')
      : this.button(t('Buy for {0}', money(c.price)), () => {
        if (buy(save, this.view)) {
          save.current = this.view;
          this.host.store();
        } else this.host.click('no');
      }, save.credits >= c.price ? 'main' : 'bad');
    return `${side}<section><header>${tabs}<span>${money(save.credits)}</span></header>`
      + `<div class="scroll">${body}</div><div class="detail"></div>`
      + `<div class="bottom">${this.button('Back', () => this.leaveLab())}${owned ? this.button('Default loadout', () => {
        save.loadouts[this.view] = { ...defaultLoadout(this.view), paint: l.paint };
        this.host.store();
      }) : ''}${this.button('Test range', () => this.testMech())}${ready}</div></section>`;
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
        press: () => {
          this.view = id;
          if (!owned) return;
          save.current = id;
          this.host.store();
        },
        info: () => (owned ? t('A takes this mech') : t('A shows this mech, then you can buy it')),
      });
      const count = (type: SlotType) => c.hardpoints.filter((h) => h.type === type).length;
      const slots = (['energy', 'ballistic', 'missile'] as const).map((type) => `<q class="${type}">${count(type)}</q>`).join('');
      return `<button class="frame ${id === this.view ? 'chosen' : ''}" data-c="${control}"><b>${t(c.name)}</b><span>${c.tons} t · ${t(c.role)}</span><span class="slots">${slots}</span><small>${owned ? t('owned') : money(c.price)}</small></button>`;
    }).join('');
    return `<div class="frames">${cards}</div>${this.row('Paint', PAINTS[l.paint]!.name, (by) => {
      l.paint = cycle(l.paint, by, PAINTS.length);
      this.host.store();
    })}<p class="legend"><q class="energy"></q>${t('energy')} <q class="ballistic"></q>${t('ballistic')} <q class="missile"></q>${t('missile')}</p>`;
  }

  /** The mech laid out in parts; every hardpoint is a bay as tall as the weapon that fits into it. */
  private labWeapons(l: Loadout): string {
    const { hardpoints } = CHASSIS[this.view];
    const bay = (h: Hardpoint) => {
      const id = l.weapons[h.id] ?? null;
      const group = l.groups[h.id] ?? (id ? defaultGroup(id) : 1);
      const w = id && WEAPONS[id];
      const control = this.add({
        press: () => this.pick(h.id),
        extra: id ? () => {
          // All at once, one by one, then the next trigger
          const chain = l.chain ?? [];
          if (chain.includes(group)) {
            l.chain = chain.filter((g) => g !== group);
            l.groups[h.id] = ((group % 4) + 1) as Group;
          } else l.chain = [...chain, group];
          this.host.store();
        } : undefined,
        info: () => (w ? `${t(w.name)}: ${describe(id)}<br>${t('A changes the weapon, X its trigger (1×1 fires one by one)')}` : `${t(TYPE[h.type])}, ${t(SIZE[h.size]!)}<br>${t('A chooses a weapon')}`),
      });
      const cells = Array.from({ length: h.size }, (_, i) => `<i class="${w && i < w.size ? 'full' : ''}"></i>`).join('');
      return `<div class="bay ${h.type} s${h.size}" data-c="${control}"><span class="cells">${cells}</span><b>${w ? t(w.short) : t('empty')}</b>`
        + (w ? `<small>${w.tons} t</small><em data-part="extra">${groupLabel(group)}${l.chain?.includes(group) ? ' 1×1' : ''}</em>` : '') + '</div>';
    };
    return `<div class="parts">${(['la', 'lt', 'ct', 'rt', 'ra'] as const).map((s) => `<div class="part ${s}"><h5>${t(SECTION_NAMES[s])}</h5>${hardpoints.filter((h) => h.section === s).map(bay).join('') || '<div class="bay none"></div>'}</div>`).join('')}</div>`;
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
      return `<div class="bay module ${id && isDevice(id) ? 'device' : ''}" data-c="${control}"><b>${id ? t(MODULES[id].name) : t('empty')}</b><small>${id ? `${MODULES[id].tons} t` : ''}</small></div>`;
    }).join('');
    return step('Armor', `${l.armor} t`, 'armor', 0.5, c.maxArmor, 1, `max ${c.maxArmor} t`)
      + step('Engine', ENGINES[l.engine]!, 'engine', 1, ENGINES.length - 1, 0, `${Math.round(mechStats(l).speed * 3.6)} km/h`)
      + step('Heat sinks', `${BASE_SINKS} + ${l.sinks}`, 'sinks', 1, MAX_EXTRA_SINKS, 0, `${mechStats(l).cooling.toFixed(1)}/s`)
      + step('Jump jets', `${l.jets} / ${c.maxJets}`, 'jets', 1, c.maxJets, 0, l.jets ? `${mechStats(l).jetTime.toFixed(1)} s` : '')
      + `<h4>${t('Modules')} ${l.modules.length} / ${c.moduleSlots}</h4><div class="sockets">${sockets}</div>`;
  }

  private pick(what: string | number): void {
    this.returnTo = this.focus;
    this.picking = { what };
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
  private picker({ what }: { what: string | number }): string {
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
        ...l, weapons: { ...l.weapons, [what]: id }, groups: id ? { ...l.groups, [what]: now ? (l.groups[what] ?? defaultGroup(id)) : defaultGroup(id) } : l.groups,
      });
      rows = item('empty', ['', '', '', '', ''], now === null, fit(null), '')
        + weaponsFor(h).map((id) => {
          const w = WEAPONS[id];
          return item(w.name, [`${w.salvo > 1 ? `${w.salvo}×` : ''}${w.damage}`, `${w.heat}`, `${w.cooldown} s`, `${w.range} m`, `${w.tons}`], id === now, fit(id), t(NOTES[id] ?? ''), h.type);
        }).join('');
    } else {
      const now = l.modules[what];
      title = t('Modules');
      head = ['Tons'];
      const fit = (id: ModuleId | null) => () => {
        const others = l.modules.filter((m, i) => i !== what && m !== id && !(id && isDevice(id) && isDevice(m)));
        return { ...l, modules: id ? [...others.slice(0, what), id, ...others.slice(what)] : others };
      };
      rows = item('empty', [''], !now, fit(null), '') + MODULE_IDS.filter((id) => id === now || !l.modules.includes(id)).map((id) => item(MODULES[id].name, [`${MODULES[id].tons}`], id === now, fit(id), t(MODULES[id].text), isDevice(id) ? 'device' : '')).join('');
    }
    return `<header><b>${title}</b><span>${t('A installs, B goes back')}</span></header><div class="scroll"><table class="picker"><tr><th></th>${head.map((x) => `<th>${t(x)}</th>`).join('')}</tr>${rows}</table></div>`;
  }
}

/** What the numbers do not say */
const NOTES: Partial<Record<WeaponId, string>> = {
  rifle: 'Hard to hear from afar and hides where you are',
  arc: 'Overheats its target; enough hits shut it down',
  scatter: 'Nine pellets at once, deadly up close',
  sniper: 'One very strong shot across the whole map; use the sniper mode',
  mortar: 'Fires over hills at the selected target, damages everything nearby',
  guided10: 'Needs a lock on the target', guided20: 'Needs a lock on the target',
  rockets6: 'Unguided, best at short range', gauss: 'Almost no heat',
};
const describe = (id: WeaponId) => {
  const w = WEAPONS[id];
  return t('Damage {0} · heat {1} · {2} s · {3} m', `${w.salvo > 1 ? `${w.salvo}× ` : ''}${w.damage}`, w.heat, w.cooldown, w.range);
};
