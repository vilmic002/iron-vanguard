import { PAINTS } from '../gfx/mechShapes';
import { DIFFICULTIES, buy, type Save, type Settlement } from '../sim/campaign';
import { CHASSIS, CHASSIS_IDS, SECTION_NAMES, type ChassisId } from '../sim/chassis';
import {
  BASE_SINKS, ENGINES, MAX_EXTRA_SINKS, MODULES, MODULE_IDS, defaultGroup, defaultLoadout, freeTons, mechStats, problems, usedTons, weaponsFor,
  type Group, type Loadout,
} from '../sim/loadout';
import { t } from '../i18n';
import { controllerPicture } from './controller';
import { MISSIONS, MISSION_IDS, type MissionId } from '../sim/missions';
import { groupLabel, usesRightBumper } from '../input/layout';
import type { WeaponLine } from '../sim/battle';
import { WEAPONS, type SlotType } from '../sim/weapons';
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
  launch(id: MissionId): void;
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
  private focus = 0;
  private controls: Control[] = [];
  private from: Page = 'title';
  private outcome: { settlement: Settlement; stats: string; weapons: readonly WeaponLine[] } | null = null;
  private copied = '';

  constructor(parent: HTMLElement, private readonly host: MenuHost) {
    this.root.id = 'menu';
    parent.append(this.root);
    this.view = host.save.current;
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
    else if (this.page === 'lab') this.leaveLab();
    else if (this.page === 'settings' || this.page === 'controls') this.open(this.from);
    else if (this.page === 'result') this.open('missions');
    else this.open('title');
  }

  shoulder(by: number): void {
    if (this.page !== 'lab') return;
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
  private row(label: string, value: string, change: (by: number) => void, note = '', extra?: { label: string; run?: () => void }): string {
    const id = this.add({ change, extra: extra?.run });
    return `<div class="row" data-c="${id}"><span class="l">${t(label)}</span><i data-part="less">◀</i><span class="v">${t(value)}</span><i data-part="more">▶</i>`
      + `<span class="n">${t(note)}</span>${extra ? `<em data-part="extra">${extra.label}</em>` : ''}</div>`;
  }

  private render(): void {
    this.controls = [];
    const { root } = this;
    root.className = this.page;
    const scroll = root.querySelector('.scroll')?.scrollTop ?? 0;
    root.innerHTML = this.page === 'none' ? '' : this.page === 'controls' ? this.controls_() : this[this.page]();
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
    if (hint) hint.innerHTML = this.detail();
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
    return `<header><h2>${t(m.name)}</h2><span>${t(m.place)}</span></header><div class="sheet"><p>${t(m.brief)}</p><ul>${m.goals.map((g) => `<li>${t(g)}</li>`).join('')}</ul>`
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
      + `${this.button('Controls', () => this.openControls('pause'))}${this.copyButton()}${this.button('Quit mission', () => this.host.leave())}</nav>`;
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
    this.open('lab', TABS.length);
  }

  private leaveLab(): void {
    this.view = this.host.save.current;
    this.open(this.from === 'lab' ? 'title' : this.from);
  }

  private lab(): string {
    const { save } = this.host;
    const c = CHASSIS[this.view];
    const l = this.loadout;
    const owned = save.owned.includes(this.view);
    const tabs = TABS.map((tab, i) => {
      const id = this.add({ press: () => { this.tab = i; } });
      return `<button class="tab ${i === this.tab ? 'active' : ''}" data-c="${id}">${t(tab)}</button>`;
    }).join('');
    const body = [() => this.labMech(l, owned), () => this.labWeapons(l), () => this.labSystems(l)][this.tab]!();
    const used = usedTons(l);
    const over = used > c.tons;
    const bad = problems(l);
    const ready = owned
      ? this.button(bad.length ? bad[0]! : 'Done', () => (bad.length ? this.host.click('no') : this.leaveLab()), bad.length ? 'bad' : 'main')
      : this.button(t('Buy for {0}', money(c.price)), () => {
        if (buy(save, this.view)) {
          save.current = this.view;
          this.host.store();
        } else this.host.click('no');
      }, save.credits >= c.price ? 'main' : 'bad');
    return `<div class="name"><b>${t(c.name)}</b><span>${t(c.role)} · ${c.tons} t</span></div><section><header>${tabs}<span>${money(save.credits)}</span></header>`
      + `<div class="scroll">${body}</div><div class="detail"></div>`
      + `<div class="tons ${over ? 'over' : ''}"><i style="width:${Math.min(100, (used / c.tons) * 100)}%"></i><span>${used.toFixed(1)} / ${c.tons} t</span></div>`
      + `<div class="bottom">${this.button('Back', () => this.leaveLab())}${owned ? this.button('Default loadout', () => {
        save.loadouts[this.view] = { ...defaultLoadout(this.view), paint: l.paint };
        this.host.store();
      }) : ''}${ready}</div></section>`;
  }

  private labMech(l: Loadout, owned: boolean): string {
    const { save } = this.host;
    const c = CHASSIS[this.view];
    const s = mechStats(l);
    const meter = (label: string, v: number, text: string) => `<div class="meter"><span>${t(label)}</span><i><u style="width:${Math.min(100, v * 100)}%"></u></i><b>${t(text)}</b></div>`;
    return this.row('Mech', c.name, (by) => {
      this.view = CHASSIS_IDS[cycle(CHASSIS_IDS.indexOf(this.view), by, CHASSIS_IDS.length)]!;
      if (save.owned.includes(this.view)) {
        save.current = this.view;
        this.host.store();
      }
    }, owned ? 'owned' : money(c.price))
      + this.row('Paint', PAINTS[l.paint]!.name, (by) => {
        l.paint = cycle(l.paint, by, PAINTS.length);
        this.host.store();
      })
      + meter('Speed', s.speed / 36, `${Math.round(s.speed * 3.6)} km/h`) + meter('Armor', l.armor / 21, `${l.armor} t`)
      + meter('Firepower', s.dps / 24, `${s.dps.toFixed(1)}/s`) + meter('Cooling', s.cooling / Math.max(s.hps, s.cooling), `${Math.round(Math.min(1, s.cooling / Math.max(0.01, s.hps)) * 100)} %`)
      + meter('Jump', s.jetTime / 5.1, s.jetTime ? `${s.jetTime.toFixed(1)} s` : 'none');
  }

  private labWeapons(l: Loadout): string {
    return CHASSIS[this.view].hardpoints.map((h) => {
      const options = [null, ...weaponsFor(h)];
      const id = l.weapons[h.id] ?? null;
      const change = (by: number) => {
        const next = options[cycle(options.indexOf(id), by, options.length)]!;
        l.weapons[h.id] = next;
        if (next) l.groups[h.id] = id ? (l.groups[h.id] ?? defaultGroup(next)) : defaultGroup(next);
        this.host.store();
      };
      const group = l.groups[h.id] ?? (id ? defaultGroup(id) : 1);
      return this.row(`${t(SECTION_NAMES[h.section])}<small>${t(TYPE[h.type])}, ${t(SIZE[h.size]!)}</small>`, id ? WEAPONS[id].name : `<s>${t('empty')}</s>`, change, id ? `${WEAPONS[id].tons} t` : '', id ? {
        label: groupLabel(group) + (l.chain?.includes(group) ? ' 1×1' : ''),
        run: () => {
          // All at once, one by one, then the next trigger
          const chain = l.chain ?? [];
          if (chain.includes(group)) {
            l.chain = chain.filter((g) => g !== group);
            l.groups[h.id] = ((group % 4) + 1) as Group;
          } else l.chain = [...chain, group];
          this.host.store();
        },
      } : { label: '' });
    }).join('');
  }

  private labSystems(l: Loadout): string {
    const c = CHASSIS[this.view];
    const step = (key: 'engine' | 'armor' | 'sinks' | 'jets', size: number, max: number, min = 0) => (by: number) => {
      l[key] = Math.max(min, Math.min(max, l[key] + by * size));
      this.host.store();
    };
    const modules = MODULE_IDS.map((id) => {
      const on = l.modules.includes(id);
      return this.row(MODULES[id].name, on ? 'Installed' : '–', () => {
        if (on) l.modules = l.modules.filter((m) => m !== id);
        else if (l.modules.length < c.moduleSlots) l.modules = [...l.modules, id];
        else this.host.click('no');
        this.host.store();
      }, `${MODULES[id].tons} t`);
    }).join('');
    return this.row('Armor', `${l.armor} t`, step('armor', 0.5, c.maxArmor, 1), `max ${c.maxArmor} t`)
      + this.row('Engine', ENGINES[l.engine]!, step('engine', 1, ENGINES.length - 1), `${Math.round(mechStats(l).speed * 3.6)} km/h`)
      + this.row('Heat sinks', `${BASE_SINKS} + ${l.sinks}`, step('sinks', 1, MAX_EXTRA_SINKS), `${mechStats(l).cooling.toFixed(1)}/s`)
      + this.row('Jump jets', `${l.jets} / ${c.maxJets}`, step('jets', 1, c.maxJets), l.jets ? `${mechStats(l).jetTime.toFixed(1)} s` : '')
      + `<h4>${t('Modules')} ${l.modules.length} / ${c.moduleSlots}</h4>${modules}`;
  }

  /** Line that explains the focused row. */
  private detail(): string {
    const index = this.focus - TABS.length;
    if (this.page !== 'lab' || index < 0) return '';
    const l = this.loadout;
    if (this.tab === 1) {
      const h = CHASSIS[this.view].hardpoints[index];
      const id = h && l.weapons[h.id];
      if (!id) return h ? t('Left and right choose a weapon') : '';
      const w = WEAPONS[id];
      return t('Damage {0} · heat {1} · {2} s · {3} m · X: trigger, 1×1 one by one', `${w.salvo > 1 ? `${w.salvo}× ` : ''}${w.damage}`, w.heat, w.cooldown, w.range);
    }
    if (this.tab === 2) return index >= 4 && MODULE_IDS[index - 4] ? t(MODULES[MODULE_IDS[index - 4]!].text) : t('Free: {0} t', freeTons(l).toFixed(1));
    return t(usesRightBumper() ? 'LB and RB switch tabs' : 'LT and RT switch tabs');
  }
}
