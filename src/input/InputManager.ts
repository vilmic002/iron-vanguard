import type { PlayerInput } from '../sim/battle';
import type { MechControls } from '../sim/mech';
import { Btn, aimCurve, applyDeadzone, isDown } from './gamepad';

export type Direction = 'up' | 'down' | 'left' | 'right';

/** Weapon groups 1 to 4 */
const TRIGGERS = [Btn.RT, Btn.LT, Btn.RB, Btn.LB] as const;
const TRIGGER_KEYS = ['KeyJ', 'KeyK', 'KeyL', 'KeyU'] as const;
/** Keys that act as controller buttons. */
const KEY_BUTTONS: Record<string, number> = {
  Enter: Btn.A, Backspace: Btn.B, KeyT: Btn.X, KeyC: Btn.Y, KeyZ: Btn.L3, KeyP: Btn.View, Escape: Btn.Menu,
  Digit1: Btn.Up, Digit2: Btn.Down, Digit3: Btn.Left, Digit4: Btn.Right, KeyQ: Btn.LB, KeyE: Btn.RB,
};
const ARROWS: Record<string, Direction> = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' };
const PAD_ARROWS: readonly [number, Direction][] = [[Btn.Up, 'up'], [Btn.Down, 'down'], [Btn.Left, 'left'], [Btn.Right, 'right']];
const REPEAT_DELAY = 380;
const REPEAT_EVERY = 110;

export interface InputFrame {
  player: PlayerInput;
  /** Buttons pressed since the last frame, as indices from `Btn`. */
  pressed: Set<number>;
  /** Menu movement, repeating while held. */
  move: Direction | null;
}

const clamp1 = (v: number) => Math.max(-1, Math.min(1, v));

export class InputManager {
  private keys = new Set<string>();
  private queue: number[] = [];
  private previous = new Set<number>();
  private padIndex: number | null = null;
  private held: { direction: Direction; next: number } | null = null;
  pad: Gamepad | null = null;
  /** Settings */
  sensitivity = 1;
  invert = false;

  constructor(target: Window = window) {
    target.addEventListener('keydown', (e) => {
      if (e.code in ARROWS || e.code === 'Space' || e.code === 'Enter' || e.code === 'Backspace') e.preventDefault();
      if (e.repeat) return;
      this.keys.add(e.code);
      const button = KEY_BUTTONS[e.code];
      if (button !== undefined) this.queue.push(button);
    });
    target.addEventListener('keyup', (e) => this.keys.delete(e.code));
    target.addEventListener('blur', () => this.keys.clear());
  }

  /** Read devices once per rendered frame. Gamepad objects must not be cached between frames. */
  poll(now: number): InputFrame {
    const pressed = new Set(this.queue);
    this.queue = [];
    const key = (code: string) => this.keys.has(code);
    const axis = (minus: string, plus: string) => (key(plus) ? 1 : 0) - (key(minus) ? 1 : 0);
    const controls: MechControls = {
      throttle: axis('KeyS', 'KeyW'), turn: axis('KeyA', 'KeyD'), torsoYaw: axis('ArrowLeft', 'ArrowRight'),
      torsoPitch: axis('ArrowDown', 'ArrowUp'), centerTorso: key('KeyX'), jets: key('Space'),
    };
    let direction = (Object.keys(ARROWS).find(key) ?? null) as string | null;
    let move: Direction | null = direction ? ARROWS[direction]! : null;
    direction = null;

    const pad = this.pickPad();
    // Buttons held while a controller connects do not count as pressed.
    const fresh = pad !== null && pad.index !== this.padIndex;
    this.padIndex = pad?.index ?? null;
    this.pad = pad;
    if (pad) {
      const [lx, ly] = applyDeadzone(pad.axes[0] ?? 0, pad.axes[1] ?? 0);
      const [rx, ry] = applyDeadzone(pad.axes[2] ?? 0, pad.axes[3] ?? 0);
      controls.throttle = clamp1(controls.throttle - ly);
      controls.turn = clamp1(controls.turn + lx);
      const pitch = aimCurve(ry) * (this.invert ? -1 : 1);
      controls.torsoYaw = clamp1(controls.torsoYaw + aimCurve(rx) * this.sensitivity);
      controls.torsoPitch = clamp1(controls.torsoPitch - pitch * this.sensitivity);
      controls.centerTorso ||= isDown(pad, Btn.R3);
      controls.jets ||= isDown(pad, Btn.A);

      const down = new Set<number>();
      for (let i = 0; i < pad.buttons.length; i++) if (isDown(pad, i)) down.add(i);
      if (!fresh) for (const i of down) if (!this.previous.has(i)) pressed.add(i);
      this.previous = down;
      move ??= PAD_ARROWS.find(([b]) => down.has(b))?.[1] ?? null;
      if (!move && Math.hypot(lx, ly) > 0.55) move = Math.abs(lx) > Math.abs(ly) ? (lx > 0 ? 'right' : 'left') : ly > 0 ? 'down' : 'up';
    } else this.previous.clear();

    const fire = TRIGGERS.map((b, i) => key(TRIGGER_KEYS[i]!) || (pad !== null && isDown(pad, b))) as [boolean, boolean, boolean, boolean];
    const flush = key('KeyF') || (pad !== null && isDown(pad, Btn.B));
    return { player: { controls, fire, flush }, pressed, move: this.repeat(move, now) };
  }

  private repeat(direction: Direction | null, now: number): Direction | null {
    if (!direction) {
      this.held = null;
      return null;
    }
    if (this.held?.direction !== direction) {
      this.held = { direction, next: now + REPEAT_DELAY };
      return direction;
    }
    if (now < this.held.next) return null;
    this.held.next = now + REPEAT_EVERY;
    return direction;
  }

  private pickPad(): Gamepad | null {
    const pads = Array.from(navigator.getGamepads?.() ?? []).filter((p) => p?.connected);
    return pads.find((p) => p!.mapping === 'standard') ?? pads[0] ?? null;
  }
}
