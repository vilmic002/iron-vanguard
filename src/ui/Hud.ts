import { BUTTON_NAMES, isDown } from '../input/gamepad';
import type { InputManager } from '../input/InputManager';
import { WAVES, type Battle, type BattleEvent } from '../sim/battle';
import { distance2d } from '../sim/geometry';
import { HEAT, WEAPONS, WEAPON_IDS, type WeaponId } from '../sim/weapons';
import type { FrameSummary } from './FrameStats';

export type Screen = 'title' | 'playing' | 'paused' | 'ended';

export interface HudInfo {
  battle: Battle;
  input: InputManager;
  screen: Screen;
  soundOn: boolean;
  frame: FrameSummary;
  drawCalls: number;
  triangles: number;
  resolution: string;
}

const WEAPON_LABELS: Record<WeaponId, [name: string, button: string]> = {
  laser: ['Laser', 'RT'],
  cannon: ['Kanón', 'LT'],
  missiles: ['Rakety', 'RB'],
};
const RADAR_RANGE = 220;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = cls;
  node.textContent = text;
  return node;
}

class Bar {
  readonly root = el('div', 'meter');
  private readonly fill = el('i');
  private readonly value = el('b');

  constructor(label: string, cls: string) {
    const track = el('div', `track ${cls}`);
    track.append(this.fill);
    this.root.append(el('span', '', label), track, this.value);
  }

  set(fraction: number, text: string, alert: boolean): void {
    this.fill.style.transform = `scaleX(${Math.max(0, Math.min(1, fraction))})`;
    if (this.value.textContent !== text) this.value.textContent = text;
    this.root.classList.toggle('alert', alert);
  }
}

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

export class Hud {
  private readonly armor = new Bar('Pancier', 'armor');
  private readonly heat = new Bar('Teplo', 'heat');
  private readonly weapons = WEAPON_IDS.map((id) => {
    const root = el('div', 'weapon');
    const fill = el('i');
    root.append(fill, el('span', '', WEAPON_LABELS[id][0]), el('b', '', WEAPON_LABELS[id][1]));
    return { id, root, fill };
  });
  private readonly wave = el('div', 'wave');
  private readonly targetBox = el('div', 'target');
  private readonly targetText = el('span');
  private readonly targetFill = el('i');
  private readonly message = el('div', 'message');
  private readonly speed = el('div', 'speed');
  private readonly reticle = el('div', 'reticle');
  private readonly damage = el('div', 'damage');
  private readonly radar = el('canvas', 'radar');
  private readonly menu = el('div', 'menu');
  private readonly menuTitle = el('h1');
  private readonly menuText = el('p');
  private readonly menuHint = el('p', 'hint');
  private readonly combat = el('div', 'combat');

  private readonly panel = el('div', 'panel hidden');
  private readonly perf = el('div', 'perf');
  private readonly padTitle = el('div', 'pad-title');
  private readonly buttons = BUTTON_NAMES.map((name) => el('span', 'btn', name));
  private readonly report = el('button', '', 'Kopírovať report');

  private hitFlash = 0;
  private damageFlash = 0;
  private last: HudInfo | null = null;
  /** Results of finished battles, newest last; part of the report. */
  private readonly history: string[] = [];

  constructor(root: HTMLElement) {
    const bars = el('div', 'bars');
    bars.append(this.armor.root, this.heat.root);
    const weapons = el('div', 'weapons');
    weapons.append(...this.weapons.map((w) => w.root));
    const track = el('div', 'track');
    track.append(this.targetFill);
    this.targetBox.append(this.targetText, track);
    this.radar.width = this.radar.height = 220;
    this.combat.append(bars, weapons, this.wave, this.targetBox, this.message, this.speed, this.radar);

    this.menu.append(this.menuTitle, this.menuText, this.menuHint);
    this.report.addEventListener('click', (e) => {
      e.stopPropagation();
      void this.copyReport();
    });
    const grid = el('div', 'grid');
    grid.append(...this.buttons);
    this.panel.append(this.perf, this.padTitle, grid, this.report);

    root.before(this.damage, this.reticle);
    root.append(this.combat, this.menu, this.panel, el('div', 'rotate', 'Otoč telefón na šírku'));
  }

  toggleDiagnostics(): void {
    this.panel.classList.toggle('hidden');
  }

  handle(events: readonly BattleEvent[], battle: Battle): void {
    for (const e of events) {
      if (e.type === 'impact' && e.target?.player) this.damageFlash = Math.min(1, this.damageFlash + (e.weapon === 'missiles' ? 0.25 : 0.6));
      if (e.type === 'impact' && e.target && e.owner.player) this.hitFlash = 0.15;
      if (e.type === 'won' || e.type === 'lost') {
        const { shots, hits, kills, shutdowns } = battle.record;
        const weapon = (id: WeaponId) => `${id} ${hits[id]}/${shots[id]}`;
        this.history.push(
          `${e.type === 'won' ? 'výhra' : 'prehra'}, vlna ${battle.wave}, ${clock(battle.time)}, zničení ${kills}, `
          + `pancier ${Math.round(battle.player.armor)}, vypnutia ${shutdowns}, ${WEAPON_IDS.map(weapon).join(', ')}`,
        );
      }
    }
  }

  /** `refreshText` is true a few times a second, for values that need not change every frame. */
  update(info: HudInfo, dt: number, refreshText: boolean): void {
    this.last = info;
    const { battle, screen } = info;
    const { player, target } = battle;
    const fighting = screen === 'playing' || screen === 'paused';
    this.combat.classList.toggle('hidden', !fighting);
    this.reticle.classList.toggle('hidden', !fighting);

    this.hitFlash = Math.max(0, this.hitFlash - dt);
    this.damageFlash = Math.max(0, this.damageFlash - dt * 2);
    this.damage.style.opacity = String(this.damageFlash);
    this.reticle.classList.toggle('hit', this.hitFlash > 0);
    this.reticle.classList.toggle('on', target !== null);

    const armor = player.armor / player.maxArmor;
    this.armor.set(armor, `${Math.ceil(armor * 100)} %`, armor < 0.3);
    const heat = player.heat / HEAT.max;
    this.heat.set(heat, `${Math.round(heat * 100)} %`, heat > 0.75 || player.shutdown);
    for (const w of this.weapons) {
      const left = player.cooldowns[w.id] / WEAPONS[w.id].cooldown;
      w.fill.style.transform = `scaleX(${1 - left})`;
      w.root.classList.toggle('ready', left <= 0 && !player.shutdown);
    }
    this.targetBox.classList.toggle('hidden', target === null);
    if (target) {
      this.targetText.textContent = `Nepriateľ · ${Math.round(distance2d(player.mech, target.mech))} m`;
      this.targetFill.style.transform = `scaleX(${target.armor / target.maxArmor})`;
    }
    if (fighting) this.drawRadar(battle);
    this.updateMessage(battle);
    this.message.classList.toggle('hidden', screen !== 'playing');
    if (!this.panel.classList.contains('hidden')) this.updatePad(info.input);
    if (refreshText) this.updateText(info);
  }

  private updateMessage(battle: Battle): void {
    const { player, wave, waveTimer, enemiesLeft } = battle;
    let text = '';
    if (player.shutdown) text = 'PREHRIATIE · REAKTOR VYPNUTÝ';
    else if (enemiesLeft === 0 && wave < WAVES.length && battle.phase === 'fighting') {
      const repaired = wave > 0 ? 'Vlna zničená, pancier čiastočne opravený\n' : '';
      text = `${repaired}Vlna ${wave + 1} o ${Math.max(1, Math.ceil(waveTimer))}`;
    } else if (player.heat > HEAT.max * 0.75) text = 'POZOR, TEPLO';
    if (this.message.textContent !== text) this.message.textContent = text;
    this.message.classList.toggle('danger', player.shutdown || player.heat > HEAT.max * 0.75);
  }

  private updateText(info: HudInfo): void {
    const { battle, input, frame, screen } = info;
    const { mech } = battle.player;
    this.speed.textContent = `${Math.abs(Math.round(mech.speed * 3.6))} km/h`;
    this.wave.textContent = `Vlna ${Math.max(1, battle.wave)}/${WAVES.length} · nepriatelia ${battle.enemiesLeft}`;

    this.menu.classList.toggle('hidden', screen === 'playing');
    const pad = input.pad;
    const start = pad ? 'Stlač A / ✕' : 'Pripoj ovládač cez Bluetooth a stlač A / ✕';
    // iOS starts sound only after a touch, not after a controller button.
    const sound = info.soundOn ? '' : '\nŤukni na displej, aby hral zvuk';
    const { record } = battle;
    const result = `Čas ${clock(battle.time)} · zničení ${record.kills} · prehriatia ${record.shutdowns}`;
    const [title, text, hint] = {
      title: ['IRON VANGUARD', 'RT laser · LT kanón · RB rakety\nĽavá páčka chôdza · pravá páčka mierenie\nR3 vycentrovať · Y / △ kamera · Menu pauza', start + sound],
      paused: ['PAUZA', pad ? '' : 'Ovládač sa odpojil', 'Menu alebo A / ✕ pokračovať' + sound],
      ended: [battle.phase === 'won' ? 'VÍŤAZSTVO' : 'MECH ZNIČENÝ', result, 'A / ✕ hrať znova'],
      playing: ['', '', ''],
    }[screen] as [string, string, string];
    this.menuTitle.textContent = title;
    this.menuText.textContent = text;
    this.menuHint.textContent = hint;

    this.perf.textContent = `${frame.fps.toFixed(0)} fps · 1 % min ${frame.low.toFixed(0)}\n`
      + `${info.drawCalls} draw calls · ${(info.triangles / 1000).toFixed(0)}k trojuh.\n${info.resolution}`;
    this.padTitle.textContent = pad
      ? `${pad.id}\nmapovanie: ${pad.mapping || 'NEŠTANDARDNÉ'}`
      : 'Ovládač nepripojený';
  }

  private updatePad(input: InputManager): void {
    this.buttons.forEach((b, i) => {
      b.classList.toggle('seen', input.seenButtons.has(i));
      b.classList.toggle('down', input.pad !== null && isDown(input.pad, i));
    });
  }

  /** The top of the radar is where the torso faces; the line shows where the legs go. */
  private drawRadar(battle: Battle): void {
    const g = this.radar.getContext('2d')!;
    const r = this.radar.width / 2;
    const { mech } = battle.player;
    const yaw = mech.heading + mech.torsoYaw;
    g.clearRect(0, 0, r * 2, r * 2);
    g.save();
    g.translate(r, r);
    g.beginPath();
    g.arc(0, 0, r - 3, 0, Math.PI * 2);
    g.fillStyle = 'rgba(20, 14, 9, .72)';
    g.fill();
    g.lineWidth = 2;
    g.strokeStyle = 'rgba(255, 190, 110, .45)';
    g.stroke();
    g.beginPath();
    g.arc(0, 0, r / 2, 0, Math.PI * 2);
    g.stroke();
    // Field of view
    g.beginPath();
    g.moveTo(-r * 0.62, -r * 0.62);
    g.lineTo(0, 0);
    g.lineTo(r * 0.62, -r * 0.62);
    g.stroke();
    g.strokeStyle = '#7fd06a';
    g.lineWidth = 5;
    g.beginPath();
    g.moveTo(0, 0);
    g.lineTo(Math.sin(mech.torsoYaw) * r * 0.4, -Math.cos(mech.torsoYaw) * r * 0.4);
    g.stroke();
    for (const u of battle.units) {
      if (u.player || u.deadFor !== null) continue;
      const dx = u.mech.x - mech.x;
      const dz = u.mech.z - mech.z;
      let x = (dx * Math.cos(yaw) - dz * Math.sin(yaw)) / RADAR_RANGE;
      let y = (dx * Math.sin(yaw) + dz * Math.cos(yaw)) / RADAR_RANGE;
      const length = Math.hypot(x, y);
      if (length > 0.9) {
        x *= 0.9 / length;
        y *= 0.9 / length;
      }
      g.fillStyle = u === battle.target ? '#ffe08a' : '#ff5a3c';
      g.beginPath();
      g.arc(x * r, y * r, 9, 0, Math.PI * 2);
      g.fill();
    }
    g.restore();
  }

  private reportText(): string {
    const i = this.last!;
    const pad = i.input.pad;
    return [
      'Iron Vanguard, fáza 1',
      `UA: ${navigator.userAgent}`,
      `Z plochy: ${matchMedia('(display-mode: standalone)').matches ? 'áno' : 'nie'}`,
      `Výkon: ${i.frame.fps.toFixed(1)} fps, 1 % min ${i.frame.low.toFixed(1)} (${i.frame.seconds.toFixed(0)} s)`,
      `Scéna: ${i.drawCalls} draw calls, ${i.triangles} trojuholníkov, ${i.resolution}`,
      `Displej: ${screen.width}×${screen.height}, okno ${innerWidth}×${innerHeight}`,
      `Ovládač: ${pad ? `${pad.id}, mapovanie ${pad.mapping || 'neštandardné'}` : 'nepripojený'}`,
      `Zvuk: ${i.soundOn ? 'beží' : 'nebeží'}`,
      ...(this.history.length ? this.history.map((h, k) => `Súboj ${k + 1}: ${h}`) : ['Zatiaľ žiadny dohraný súboj']),
    ].join('\n');
  }

  private async copyReport(): Promise<void> {
    if (!this.last) return;
    const text = this.reportText();
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      window.prompt('Skopíruj report:', text);
      return;
    }
    this.report.textContent = 'Skopírované';
    setTimeout(() => (this.report.textContent = 'Kopírovať report'), 1500);
  }
}
