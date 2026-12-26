import type { PlayerInput } from '../sim/battle';
import type { MechControls } from '../sim/mech';
import { Btn, aimCurve, applyDeadzone, depth, isDown } from './gamepad';
import { TRIGGERS, setButton, usesEdge } from './layout';

export type Direction = 'up' | 'down' | 'left' | 'right';

const TRIGGER_KEYS = ['KeyJ', 'KeyK', 'KeyL', 'KeyU'] as const;
/** Keys that act as controller buttons. */
const KEY_BUTTONS: Record<string, number> = {
  Enter: Btn.A, Backspace: Btn.B, KeyT: Btn.X, KeyC: Btn.Y, KeyZ: Btn.L3, Escape: Btn.Menu,
  KeyN: Btn.View, Digit1: Btn.Up, Digit2: Btn.Down, Digit3: Btn.Left, Digit4: Btn.Right, KeyQ: Btn.LB, KeyE: Btn.RB,
};
/** Keys that act as a long press. */
const KEY_HOLDS: Record<string, number> = { KeyG: Btn.X, KeyV: Btn.L3, KeyP: Btn.View, KeyB: Btn.Y, KeyR: Btn.Up, KeyH: Btn.Right, KeyY: Btn.R3 };
const HOLD = 420;
/** X is held to catch a moving target and the tool wheel is needed in a hurry, so they take less. */
const holdTime = (button: number) => (button === Btn.X ? 230 : button === setButton() ? 260 : HOLD);
/** Holds the tool wheel open on the keyboard */
const WHEEL_KEY = 'KeyI';
const ARROWS: Record<string, Direction> = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' };
const PAD_ARROWS: readonly [number, Direction][] = [[Btn.Up, 'up'], [Btn.Down, 'down'], [Btn.Left, 'left'], [Btn.Right, 'right']];
const REPEAT_DELAY = 380;
const REPEAT_EVERY = 110;

export interface InputFrame {
  player: PlayerInput;
  /** Buttons pressed since the last frame, as indices from `Btn`. */
  pressed: Set<number>;
  /** Short presses (on release) and long ones (while still held). */
  tapped: Set<number>;
  held: Set<number>;
  /** The button of the tool wheel is being held. */
  wheel: boolean;
  /** Menu movement, repeating while held. */
  move: Direction | null;
  /** Right stick, for turning the mech in the hangar */
  look: readonly [x: number, y: number];
}

const clamp1 = (v: number) => Math.max(-1, Math.min(1, v));

export class InputManager {
  private keys = new Set<string>();
  private queue: number[] = [];
  private previous = new Set<number>();
  private padIndex: number | null = null;
  private repeating: { direction: Direction; next: number } | null = null;
  private holds: number[] = [];
  /** Time when each button went down; negative once it counted as a long press. */
  private since = new Map<number, number>();
  /** Every button that has worked so far, for the report */
  readonly seen = new Set<number>();
  pad: Gamepad | null = null;
  /** Settings */
  sensitivity = 1;
  invert = false;
  vibration = true;

  constructor(target: Window = window) {
    target.addEventListener('keydown', (e) => {
      if (e.code in ARROWS || e.code === 'Space' || e.code === 'Enter' || e.code === 'Backspace') e.preventDefault();
      if (e.repeat) return;
      this.keys.add(e.code);
      const button = KEY_BUTTONS[e.code];
      if (button !== undefined) this.queue.push(button);
      const hold = KEY_HOLDS[e.code];
      if (hold !== undefined) this.holds.push(hold);
    });
    target.addEventListener('keyup', (e) => this.keys.delete(e.code));
    target.addEventListener('blur', () => this.keys.clear());
  }

  /** Read devices once per rendered frame. Gamepad objects must not be cached between frames. */
  poll(now: number): InputFrame {
    const pressed = new Set(this.queue);
    const tapped = new Set(this.queue);
    const held = new Set(this.holds);
    this.queue = [];
    this.holds = [];
    const key = (code: string) => this.keys.has(code);
    const axis = (minus: string, plus: string) => (key(plus) ? 1 : 0) - (key(minus) ? 1 : 0);
    const controls: MechControls = {
      throttle: axis('KeyS', 'KeyW'), turn: axis('KeyA', 'KeyD'), torsoYaw: axis('ArrowLeft', 'ArrowRight'),
      torsoPitch: axis('ArrowDown', 'ArrowUp'), centerTorso: key('KeyX'), jets: key('Space'),
    };
    let direction = (Object.keys(ARROWS).find(key) ?? null) as string | null;
    let move: Direction | null = direction ? ARROWS[direction]! : null;
    direction = null;

    let look: readonly [number, number] = [0, 0];
    const pad = this.pickPad();
    // Buttons held while a controller connects do not count as pressed.
    const fresh = pad !== null && pad.index !== this.padIndex;
    this.padIndex = pad?.index ?? null;
    this.pad = pad;
    if (pad) {
      const [lx, ly] = applyDeadzone(pad.axes[0] ?? 0, pad.axes[1] ?? 0);
      const [rx, ry] = applyDeadzone(pad.axes[2] ?? 0, pad.axes[3] ?? 0);
      look = [rx, ry];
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
      for (const i of down) {
        const start = this.since.get(i);
        if (start === undefined) this.since.set(i, fresh ? -1 : now);
        else if (start >= 0 && now - start > holdTime(i)) {
          held.add(i);
          this.since.set(i, -1);
        }
      }
      for (const [i, start] of this.since) {
        if (down.has(i)) continue;
        if (start >= 0) tapped.add(i);
        this.since.delete(i);
      }
      // The touchpad opens and closes the map at once, without the long press on Create.
      if (usesEdge() && pressed.has(Btn.Pad)) {
        pressed.add(Btn.View);
        held.add(Btn.View);
      }
      this.previous = down;
      for (const b of down) this.seen.add(b);
      move ??= PAD_ARROWS.find(([b]) => down.has(b))?.[1] ?? null;
      if (!move && Math.hypot(lx, ly) > 0.55) move = Math.abs(lx) > Math.abs(ly) ? (lx > 0 ? 'right' : 'left') : ly > 0 ? 'down' : 'up';
    } else {
      this.previous.clear();
      this.since.clear();
    }

    const fire = TRIGGER_KEYS.map((k, i) => (key(k) ? 1 : pad ? depth(pad, TRIGGERS[i]!) : 0));
    const wheel = key(WHEEL_KEY) || this.since.get(setButton()) === -1;
    // Coolant flows once D-pad left counts as a long press.
    const cooling = this.since.get(Btn.Left) === -1;
    const flush = key('KeyF') || cooling;
    return { player: { controls, fire, flush }, pressed, tapped, held, wheel, move: this.repeat(move, now), look };
  }

  private repeat(direction: Direction | null, now: number): Direction | null {
    if (!direction) {
      this.repeating = null;
      return null;
    }
    if (this.repeating?.direction !== direction) {
      this.repeating = { direction, next: now + REPEAT_DELAY };
      return direction;
    }
    if (now < this.repeating.next) return null;
    this.repeating.next = now + REPEAT_EVERY;
    return direction;
  }

  /** How deep both triggers are pulled right now. */
  get triggers(): readonly [left: number, right: number] {
    return this.pad ? [depth(this.pad, Btn.LT), depth(this.pad, Btn.RT)] : [0, 0];
  }

  /** Buttons that are down right now, for the picture of the controller. */
  get down(): ReadonlySet<number> {
    return this.previous;
  }

  private rumbled = 0;
  /** Vibration, where the browser and the controller support it. */
  rumble(strength: number, ms: number): void {
    const now = performance.now();
    if (!this.vibration || now < this.rumbled || strength < 0.05) return;
    this.rumbled = now + Math.min(90, ms);
    const { vibrationActuator } = this.pad ?? {};
    vibrationActuator?.playEffect?.('dual-rumble', { duration: ms, strongMagnitude: Math.min(1, strength), weakMagnitude: Math.min(1, strength * 0.6) }).catch(() => {});
  }

  private pickPad(): Gamepad | null {
    const pads = Array.from(navigator.getGamepads?.() ?? []).filter((p) => p?.connected);
    return pads.find((p) => p!.mapping === 'standard') ?? pads[0] ?? null;
  }
}
