import { PAINTS } from '../gfx/mechShapes';
import { DIFFICULTIES, buy, type Save, type Settlement } from '../sim/campaign';
import { CHASSIS, CHASSIS_IDS, SECTION_NAMES, type ChassisId } from '../sim/chassis';
import {
  BASE_SINKS, ENGINES, MAX_EXTRA_SINKS, MODULES, MODULE_IDS, defaultGroup, defaultLoadout, freeTons, mechStats, problems, usedTons, weaponsFor,
  type Group, type Loadout,
} from '../sim/loadout';
import { MISSIONS, MISSION_IDS, type MissionId } from '../sim/missions';
import { groupLabel } from '../sim/battle';
import { WEAPONS, type SlotType } from '../sim/weapons';
import type { Direction } from '../input/InputManager';
import { QUALITIES, SENSITIVITIES, type Settings } from './settings';

export type Page = 'title' | 'missions' | 'brief' | 'lab' | 'settings' | 'pause' | 'result' | 'loading' | 'none';

export interface MenuHost {
  save: Save;
  settings: Settings;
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

const money = (v: number) => `${Math.round(v).toLocaleString('sk-SK')} ₡`;
const SIZE = ['', 'malý', 'stredný', 'veľký'];
const TYPE: Record<SlotType, string> = { energy: 'energia', ballistic: 'balistika', missile: 'rakety' };
const TABS = ['Mech', 'Zbrane', 'Systémy'] as const;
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
  private outcome: { settlement: Settlement; stats: string } | null = null;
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

  showResult(settlement: Settlement, stats: string): void {
    this.outcome = { settlement, stats };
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
    else if (this.page === 'settings') this.open(this.from);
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
    return `<button class="b ${kind}" data-c="${this.add({ press })}">${label}</button>`;
  }

  /** Row whose value changes with left and right. */
  private row(label: string, value: string, change: (by: number) => void, note = '', extra?: { label: string; run: () => void }): string {
    const id = this.add({ change, extra: extra?.run });
    return `<div class="row" data-c="${id}"><span class="l">${label}</span><i data-part="less">◀</i><span class="v">${value}</span><i data-part="more">▶</i>`
      + `<span class="n">${note}</span>${extra ? `<em data-part="extra">${extra.label}</em>` : ''}</div>`;
  }

  private render(): void {
    this.controls = [];
    const { root } = this;
    root.className = this.page;
    const scroll = root.querySelector('.scroll')?.scrollTop ?? 0;
    root.innerHTML = this.page === 'none' ? '' : this[this.page]();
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
    return `<h1>IRON<br>VANGUARD</h1><nav>${this.button('Misie', () => this.open('missions'), 'main')}`
      + `${this.button('Hangár', () => this.openLab())}${this.button('Nastavenia', () => this.openSettings('title'))}</nav>`
      + `<footer><b>${CHASSIS[this.host.save.current].name}</b> · ${money(this.host.save.credits)}<span>Pripoj ovládač. Zvuk sa zapne prvým ťuknutím na displej.</span></footer>`;
  }

  private missions(): string {
    const cards = MISSION_IDS.map((id) => {
      const m = MISSIONS[id];
      const done = this.host.save.completed[id] ?? 0;
      const press = () => {
        this.mission = id;
        this.open('brief');
      };
      return `<button class="card ${m.biome}" data-c="${this.add({ press })}"><small>${m.type}</small><b>${m.name}</b><span>${m.place}</span>`
        + `<span class="threat">${'▮'.repeat(m.threat)}${'▯'.repeat(4 - m.threat)}</span><span>${id === 'arena' ? `${money(m.pay)} / mech` : money(m.pay)}</span>${done ? `<u>splnené ${done}×</u>` : ''}</button>`;
    }).join('');
    return `<header><h2>Misie</h2><span>${money(this.host.save.credits)}</span></header><div class="cards">${cards}</div>`
      + `<div class="bottom">${this.button('Späť', () => this.open('title'))}${this.button('Hangár', () => this.openLab())}</div>`;
  }

  private brief(): string {
    const m = MISSIONS[this.mission];
    const { save } = this.host;
    const l = save.loadouts[save.current];
    const bad = problems(l);
    const start = this.button('Štart', () => (bad.length ? this.openLab() : this.host.launch(this.mission)), 'main');
    const level = this.row('Obtiažnosť', DIFFICULTIES[save.difficulty]!.name, (by) => {
      save.difficulty = cycle(save.difficulty, by, DIFFICULTIES.length);
      this.host.store();
    }, `odmena ×${DIFFICULTIES[save.difficulty]!.pay}`);
    const mech = this.row('Mech', CHASSIS[save.current].name, (by) => {
      save.current = this.view = save.owned[cycle(save.owned.indexOf(save.current), by, save.owned.length)]!;
      this.host.store();
    }, bad.length ? `<strong>${bad[0]}</strong>` : `${CHASSIS[save.current].tons} t`);
    return `<header><h2>${m.name}</h2><span>${m.place}</span></header><div class="sheet"><p>${m.brief}</p><ul>${m.goals.map((g) => `<li>${g}</li>`).join('')}</ul>`
      + `<p class="small">Wingman: ${m.wingman ? CHASSIS[m.wingman].name : 'žiadny'}</p>${level}${mech}</div>`
      + `<div class="bottom">${this.button('Späť', () => this.back())}${this.button('Upraviť mecha', () => this.openLab())}${start}</div>`;
  }

  private openSettings(from: Page): void {
    this.from = from;
    this.open('settings');
  }

  private settings(): string {
    const { settings: s } = this.host;
    const flag = (key: 'invert' | 'music' | 'voice' | 'crt' | 'intro', label: string, note = '') => this.row(label, s[key] ? 'Zapnuté' : 'Vypnuté', () => {
      s[key] = !s[key];
      this.host.store();
    }, note);
    return `<header><h2>Nastavenia</h2></header><div class="sheet scroll">`
      + this.row('Citlivosť mierenia', `${s.sensitivity + 1} / ${SENSITIVITIES.length}`, (by) => {
        s.sensitivity = Math.max(0, Math.min(SENSITIVITIES.length - 1, s.sensitivity + by));
        this.host.store();
      })
      + flag('invert', 'Prevrátiť zvislú os') + flag('crt', 'Obraz starého monitora', 'riadky, maska, nižšie rozlíšenie')
      + flag('music', 'Hudba') + flag('voice', 'Hlas počítača', 'ak má zariadenie slovenský alebo český hlas') + flag('intro', 'Úvodné scény')
      + this.row('Ostrosť obrazu', QUALITIES[s.quality]!, (by) => {
        s.quality = cycle(s.quality, by, QUALITIES.length);
        this.host.store();
      })
      + `</div><div class="bottom">${this.button('Späť', () => this.back())}</div>`;
  }

  private pause(): string {
    return `<h2>Pauza</h2><nav>${this.button('Pokračovať', () => this.host.resume(), 'main')}${this.button('Nastavenia', () => this.openSettings('pause'))}`
      + `${this.copyButton()}${this.button('Ukončiť misiu', () => this.host.leave())}</nav>`
      + `<table>${[
        ['Ľavá páčka', 'chôdza a otáčanie'], ['Pravá páčka', 'mierenie trupom'], ['RT LT RB LB', 'zbraňové skupiny'], ['A', 'skokové motory (držať)'],
        ['B', 'vypustiť chladivo'], ['X', 'vybrať cieľ'], ['Y', 'kokpit alebo pohľad zvonka'], ['L3 / R3', 'priblíženie / vycentrovať trup'],
        ['D-pad ↑ ↓ ← →', 'wingman: útoč, za mnou, stoj, voľne'], ['View', 'výkon'],
      ].map(([a, b]) => `<tr><th>${a}</th><td>${b}</td></tr>`).join('')}</table>`;
  }

  private copyButton(): string {
    return this.button(this.copied || 'Kopírovať správu', () => {
      const text = this.host.report();
      this.copied = 'Skopírované';
      navigator.clipboard?.writeText(text).catch(() => window.prompt('Skopíruj správu:', text));
    });
  }

  private loading(): string {
    const m = MISSIONS[this.mission];
    return `<h2>${m.name}</h2><p>Pripravujem bojisko…</p>`;
  }

  private showLine(label: string, v: number): string {
    return v === 0 && label !== 'Spolu' ? '' : `<tr><th>${label}</th><td>${v < 0 ? '−' : '+'}${money(Math.abs(v))}</td></tr>`;
  }

  private result(): string {
    const { settlement: s, stats } = this.outcome!;
    return `<h2 class="${s.won ? 'won' : 'lost'}">${s.won ? 'Misia splnená' : 'Misia nesplnená'}</h2><div class="sheet"><table>`
      + this.showLine('Odmena', s.pay) + this.showLine('Bonusové ciele', s.bonus) + this.showLine('Zničení nepriatelia', s.kills)
      + this.showLine('Opravy', -s.repair) + this.showLine('Spolu', s.total) + `</table><p class="small">${stats}</p></div>`
      + `<div class="bottom">${this.button('Pokračovať', () => this.open('missions'), 'main')}${this.button('Zopakovať', () => this.host.launch(this.mission))}${this.button('Hangár', () => this.openLab())}${this.copyButton()}</div>`;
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
    const tabs = TABS.map((t, i) => {
      const id = this.add({ press: () => { this.tab = i; } });
      return `<button class="tab ${i === this.tab ? 'active' : ''}" data-c="${id}">${t}</button>`;
    }).join('');
    const body = [() => this.labMech(l, owned), () => this.labWeapons(l), () => this.labSystems(l)][this.tab]!();
    const used = usedTons(l);
    const over = used > c.tons;
    const bad = problems(l);
    const ready = owned
      ? this.button(bad.length ? bad[0]! : 'Hotovo', () => (bad.length ? this.host.click('no') : this.leaveLab()), bad.length ? 'bad' : 'main')
      : this.button(`Kúpiť za ${money(c.price)}`, () => {
        if (buy(save, this.view)) {
          save.current = this.view;
          this.host.store();
        } else this.host.click('no');
      }, save.credits >= c.price ? 'main' : 'bad');
    return `<div class="name"><b>${c.name}</b><span>${c.role} · ${c.tons} t</span></div><section><header>${tabs}<span>${money(save.credits)}</span></header>`
      + `<div class="scroll">${body}</div><div class="detail"></div>`
      + `<div class="tons ${over ? 'over' : ''}"><i style="width:${Math.min(100, (used / c.tons) * 100)}%"></i><span>${used.toFixed(1)} / ${c.tons} t</span></div>`
      + `<div class="bottom">${this.button('Späť', () => this.leaveLab())}${owned ? this.button('Pôvodná výbava', () => {
        save.loadouts[this.view] = { ...defaultLoadout(this.view), paint: l.paint };
        this.host.store();
      }) : ''}${ready}</div></section>`;
  }

  private labMech(l: Loadout, owned: boolean): string {
    const { save } = this.host;
    const c = CHASSIS[this.view];
    const s = mechStats(l);
    const meter = (label: string, v: number, text: string) => `<div class="meter"><span>${label}</span><i><u style="width:${Math.min(100, v * 100)}%"></u></i><b>${text}</b></div>`;
    return this.row('Mech', c.name, (by) => {
      this.view = CHASSIS_IDS[cycle(CHASSIS_IDS.indexOf(this.view), by, CHASSIS_IDS.length)]!;
      if (save.owned.includes(this.view)) {
        save.current = this.view;
        this.host.store();
      }
    }, owned ? 'vlastníš' : money(c.price))
      + this.row('Farba', PAINTS[l.paint]!.name, (by) => {
        l.paint = cycle(l.paint, by, PAINTS.length);
        this.host.store();
      })
      + meter('Rýchlosť', s.speed / 36, `${Math.round(s.speed * 3.6)} km/h`) + meter('Pancier', l.armor / 21, `${l.armor} t`)
      + meter('Palebná sila', s.dps / 24, `${s.dps.toFixed(1)}/s`) + meter('Chladenie', s.cooling / Math.max(s.hps, s.cooling), `${Math.round(Math.min(1, s.cooling / Math.max(0.01, s.hps)) * 100)} %`)
      + meter('Skok', s.jetTime / 5.1, s.jetTime ? `${s.jetTime.toFixed(1)} s` : 'žiadny');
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
      return this.row(`${SECTION_NAMES[h.section]}<small>${TYPE[h.type]}, ${SIZE[h.size]}</small>`, id ? WEAPONS[id].name : '<s>prázdne</s>', change, id ? `${WEAPONS[id].tons} t` : '', id ? {
        label: groupLabel[group],
        run: () => {
          l.groups[h.id] = ((group % 4) + 1) as Group;
          this.host.store();
        },
      } : undefined);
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
      return this.row(MODULES[id].name, on ? 'Namontované' : '<s>nie</s>', () => {
        if (on) l.modules = l.modules.filter((m) => m !== id);
        else if (l.modules.length < c.moduleSlots) l.modules = [...l.modules, id];
        else this.host.click('no');
        this.host.store();
      }, `${MODULES[id].tons} t`);
    }).join('');
    return this.row('Pancier', `${l.armor} t`, step('armor', 0.5, c.maxArmor, 1), `max ${c.maxArmor} t`)
      + this.row('Motor', ENGINES[l.engine]!, step('engine', 1, ENGINES.length - 1), `${Math.round(mechStats(l).speed * 3.6)} km/h`)
      + this.row('Chladiče', `${BASE_SINKS} + ${l.sinks}`, step('sinks', 1, MAX_EXTRA_SINKS), `${mechStats(l).cooling.toFixed(1)}/s`)
      + this.row('Skokové motory', `${l.jets} / ${c.maxJets}`, step('jets', 1, c.maxJets), l.jets ? `${mechStats(l).jetTime.toFixed(1)} s` : '')
      + `<h4>Moduly ${l.modules.length} / ${c.moduleSlots}</h4>${modules}`;
  }

  /** Line that explains the focused row. */
  private detail(): string {
    const index = this.focus - TABS.length;
    if (this.page !== 'lab' || index < 0) return '';
    const l = this.loadout;
    if (this.tab === 1) {
      const h = CHASSIS[this.view].hardpoints[index];
      const id = h && l.weapons[h.id];
      if (!id) return h ? 'Vľavo a vpravo vyberieš zbraň' : '';
      const w = WEAPONS[id];
      return `Škoda ${w.salvo > 1 ? `${w.salvo}× ` : ''}${w.damage} · teplo ${w.heat} · nabíjanie ${w.cooldown} s · dosah ${w.range} m · X mení spúšť`;
    }
    if (this.tab === 2) return index >= 4 && MODULE_IDS[index - 4] ? MODULES[MODULE_IDS[index - 4]!].text : `Voľné: ${freeTons(l).toFixed(1)} t`;
    return 'LB a RB prepínajú záložky';
  }
}
