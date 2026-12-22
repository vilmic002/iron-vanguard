import type { MechControls } from '../sim/mech';
import { Btn, aimCurve, applyDeadzone, isDown } from './gamepad';

export type Action = 'camera' | 'diagnostics' | 'moreMechs' | 'fewerMechs';

const PAD_ACTIONS: readonly [number, Action][] = [
  [Btn.Y, 'camera'],
  [Btn.Menu, 'diagnostics'],
  [Btn.Up, 'moreMechs'],
  [Btn.Down, 'fewerMechs'],
];

const KEY_ACTIONS: Record<string, Action> = {
  KeyC: 'camera',
  KeyP: 'diagnostics',
  Equal: 'moreMechs',
  Minus: 'fewerMechs',
};

export interface InputFrame {
  controls: MechControls;
  actions: Action[];
}

const clamp1 = (v: number) => Math.max(-1, Math.min(1, v));

export class InputManager {
  private keys = new Set<string>();
  private keyActions: Action[] = [];
  private previous = new Set<number>();
  private padIndex: number | null = null;
  /** Every button seen pressed since the controller connected. */
  readonly seenButtons = new Set<number>();
  pad: Gamepad | null = null;

  constructor(target: Window = window) {
    target.addEventListener('keydown', (e) => {
      if (e.repeat) return;
      this.keys.add(e.code);
      const action = KEY_ACTIONS[e.code];
      if (action) this.keyActions.push(action);
      if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault();
    });
    target.addEventListener('keyup', (e) => this.keys.delete(e.code));
    target.addEventListener('blur', () => this.keys.clear());
  }

  /** Read devices once per rendered frame. Gamepad objects must not be cached between frames. */
  poll(): InputFrame {
    const actions = this.keyActions;
    this.keyActions = [];
    const axis = (minus: string, plus: string) =>
      (this.keys.has(plus) ? 1 : 0) - (this.keys.has(minus) ? 1 : 0);

    const controls: MechControls = {
      throttle: axis('KeyS', 'KeyW'),
      turn: axis('KeyA', 'KeyD'),
      torsoYaw: axis('ArrowLeft', 'ArrowRight'),
      torsoPitch: axis('ArrowDown', 'ArrowUp'),
      centerTorso: this.keys.has('KeyX'),
    };

    const pad = this.pickPad();
    if (pad?.index !== this.padIndex || !pad) {
      this.previous.clear();
      if (pad) this.seenButtons.clear();
    }
    this.padIndex = pad?.index ?? null;
    this.pad = pad;

    if (pad) {
      const [lx, ly] = applyDeadzone(pad.axes[0] ?? 0, pad.axes[1] ?? 0);
      const [rx, ry] = applyDeadzone(pad.axes[2] ?? 0, pad.axes[3] ?? 0);
      controls.throttle = clamp1(controls.throttle - ly);
      controls.turn = clamp1(controls.turn + lx);
      controls.torsoYaw = clamp1(controls.torsoYaw + aimCurve(rx));
      controls.torsoPitch = clamp1(controls.torsoPitch - aimCurve(ry));
      controls.centerTorso ||= isDown(pad, Btn.R3);

      const now = new Set<number>();
      for (let i = 0; i < pad.buttons.length; i++) {
        if (isDown(pad, i)) {
          now.add(i);
          this.seenButtons.add(i);
        }
      }
      for (const [button, action] of PAD_ACTIONS) {
        if (now.has(button) && !this.previous.has(button)) actions.push(action);
      }
      this.previous = now;
    }
    return { controls, actions };
  }

  private pickPad(): Gamepad | null {
    const pads = Array.from(navigator.getGamepads?.() ?? []).filter((p) => p?.connected);
    return pads.find((p) => p!.mapping === 'standard') ?? pads[0] ?? null;
  }
}
