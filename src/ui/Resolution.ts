/** Time over which the pace is judged, in milliseconds */
const WINDOW = 2000;
/** Longer frames are single hitches, for example while something is being loaded. */
const HITCH = 50;
/** Milliseconds per frame from which the picture is too slow, and up to which it is as fast as the screen */
const SLOW = 19;
const FAST = 17.4;
const STEP = 0.1;
export const LOWEST = 0.6;
/** Seconds without a new attempt after a lower resolution did not help, and of a good pace before a higher one is tried */
const HOLD = 60;
const PATIENCE = 12;

/**
 * Finds the share of the full resolution that the device can draw. It goes down when the pace is too slow and up
 * again when there is room. Whatever does not help is taken back: then something other than the pixels is slow.
 */
export class Resolution {
  scale = 1;
  lowest = 1;
  /** Whether fewer pixels have made the picture faster: null until it has been tried */
  helped: boolean | null = null;
  private frames = 0;
  private total = 0;
  private good = 0;
  private hold = 0;
  private wait = HOLD;
  private patience = PATIENCE;
  private trial: { from: number; pace: number; up: boolean } | null = null;

  /** Start over, for a new battle with what has worked in the last one. */
  reset(scale = this.scale): void {
    this.scale = this.lowest = scale;
    this.frames = this.total = this.good = this.hold = 0;
    this.wait = HOLD;
    this.patience = PATIENCE;
    this.trial = null;
  }

  /** Count a frame. Returns whether the resolution has changed. */
  add(ms: number): boolean {
    this.frames++;
    this.total += Math.min(ms, HITCH);
    if (this.total < WINDOW) return false;
    const pace = this.total / this.frames;
    const seconds = this.total / 1000;
    this.frames = this.total = 0;
    this.hold = Math.max(0, this.hold - seconds);
    const { trial } = this;
    this.trial = null;
    if (trial?.up && pace > SLOW) {
      this.patience = Math.min(240, this.patience * 2);
      return this.set(trial.from);
    }
    if (trial && !trial.up) {
      this.helped = pace < trial.pace * 0.95;
      if (!this.helped) {
        this.hold = this.wait;
        this.wait = Math.min(480, this.wait * 2);
        return this.set(trial.from);
      }
    }
    this.good = pace < FAST ? this.good + seconds : 0;
    if (pace > SLOW && this.hold === 0 && this.scale > LOWEST) {
      this.trial = { from: this.scale, pace, up: false };
      return this.set(Math.max(LOWEST, this.scale - STEP));
    }
    if (this.good >= this.patience && this.scale < 1) {
      this.good = 0;
      this.trial = { from: this.scale, pace, up: true };
      return this.set(Math.min(1, this.scale + STEP));
    }
    return false;
  }

  private set(scale: number): true {
    this.scale = Math.round(scale * 100) / 100;
    this.lowest = Math.min(this.lowest, this.scale);
    return true;
  }
}
