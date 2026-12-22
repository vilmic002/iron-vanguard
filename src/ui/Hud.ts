import { BUTTON_NAMES, isDown } from '../input/gamepad';
import type { InputManager } from '../input/InputManager';
import type { MechState } from '../sim/mech';
import type { FrameSummary } from './FrameStats';

export interface HudInfo {
  input: InputManager;
  player: MechState;
  mechCount: number;
  frame: FrameSummary;
  drawCalls: number;
  triangles: number;
  resolution: string;
}

export interface HudHandlers {
  onMechs(delta: number): void;
  onCamera(): void;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = cls;
  node.textContent = text;
  return node;
}

export class Hud {
  private readonly perf = el('div', 'perf');
  private readonly speed = el('div', 'speed');
  private readonly prompt = el('div', 'prompt', 'Pripoj ovládač cez Bluetooth a stlač na ňom ľubovoľné tlačidlo');
  private readonly panel = el('div', 'panel');
  private readonly padTitle = el('div', 'pad-title');
  private readonly buttons = BUTTON_NAMES.map((name) => el('span', 'btn', name));
  private readonly dots = [el('i'), el('i')];
  private readonly report = el('button', '', 'Kopírovať report');
  private last: HudInfo | null = null;

  constructor(root: HTMLElement, handlers: HudHandlers) {
    const bar = el('div', 'bar');
    const button = (text: string, onClick: () => void) => {
      const b = el('button', '', text);
      b.addEventListener('click', onClick);
      return b;
    };
    this.report.addEventListener('click', () => void this.copyReport());
    bar.append(
      button('− mech', () => handlers.onMechs(-1)),
      button('+ mech', () => handlers.onMechs(1)),
      button('Kamera', handlers.onCamera),
      button('Diagnostika', () => this.toggle()),
      this.report,
    );

    const sticks = el('div', 'sticks');
    for (const dot of this.dots) {
      const stick = el('div', 'stick');
      stick.append(dot);
      sticks.append(stick);
    }
    const grid = el('div', 'grid');
    grid.append(...this.buttons);
    this.panel.append(this.padTitle, sticks, grid);
    // Outside the safe-area box, so that it marks the true centre of the view.
    root.before(el('div', 'reticle'));
    root.append(
      this.perf, bar, this.panel, this.speed, this.prompt,
      el('div', 'rotate', 'Otoč telefón na šírku'),
    );
  }

  toggle(): void {
    this.panel.classList.toggle('hidden');
  }

  /** Text values change a few times a second; stick and button state changes every frame. */
  update(info: HudInfo, refreshText: boolean): void {
    this.last = info;
    const pad = info.input.pad;
    this.prompt.classList.toggle('hidden', pad !== null);
    if (!this.panel.classList.contains('hidden')) {
      this.dots.forEach((dot, i) => {
        const x = pad?.axes[i * 2] ?? 0;
        const y = pad?.axes[i * 2 + 1] ?? 0;
        dot.style.transform = `translate(${x * 20}px, ${y * 20}px)`;
      });
      this.buttons.forEach((b, i) => {
        b.classList.toggle('seen', info.input.seenButtons.has(i));
        b.classList.toggle('down', pad !== null && isDown(pad, i));
      });
    }
    if (!refreshText) return;

    const { frame } = info;
    this.perf.textContent =
      `${frame.fps.toFixed(0)} fps · 1 % min ${frame.low.toFixed(0)} · mechy ${info.mechCount}\n`
      + `${info.drawCalls} draw calls · ${(info.triangles / 1000).toFixed(0)}k trojuh.\n${info.resolution}`;
    this.perf.classList.toggle('bad', frame.seconds > 2 && frame.fps < 55);
    const torso = Math.round((-info.player.torsoYaw * 180) / Math.PI);
    this.speed.textContent = `${Math.round(info.player.speed * 3.6)} km/h · torzo ${torso}°`;
    this.padTitle.textContent = pad
      ? `${pad.id}\nmapovanie: ${pad.mapping || 'NEŠTANDARDNÉ'} · tlačidlá ${info.input.seenButtons.size}/${pad.buttons.length}`
      : 'Ovládač nepripojený';
  }

  private reportText(): string {
    const i = this.last!;
    const pad = i.input.pad;
    const missing = pad
      ? BUTTON_NAMES.filter((_, k) => k < pad.buttons.length && !i.input.seenButtons.has(k)).join(', ') || 'žiadne'
      : '-';
    return [
      `Iron Vanguard, fáza 0`,
      `UA: ${navigator.userAgent}`,
      `Z plochy: ${matchMedia('(display-mode: standalone)').matches ? 'áno' : 'nie'}`,
      `Výkon: ${i.frame.fps.toFixed(1)} fps, 1 % min ${i.frame.low.toFixed(1)} (${i.frame.seconds.toFixed(0)} s)`,
      `Scéna: ${i.mechCount} mechov, ${i.drawCalls} draw calls, ${i.triangles} trojuholníkov, ${i.resolution}`,
      `Displej: ${screen.width}×${screen.height}, okno ${innerWidth}×${innerHeight}, stránka ${document.documentElement.clientWidth}×${document.documentElement.clientHeight}`,
      `Ovládač: ${pad ? `${pad.id}, mapovanie ${pad.mapping || 'neštandardné'}, ${pad.axes.length} osí` : 'nepripojený'}`,
      `Nestlačené tlačidlá: ${missing}`,
    ].join('\n');
  }

  private async copyReport(): Promise<void> {
    if (!this.last) return;
    const text = this.reportText();
    let ok = true;
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      ok = false;
      window.prompt('Skopíruj report:', text);
    }
    if (ok) {
      this.report.textContent = 'Skopírované';
      setTimeout(() => (this.report.textContent = 'Kopírovať report'), 1500);
    }
  }
}
