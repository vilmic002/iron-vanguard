export interface FrameSummary {
  fps: number;
  /** Frame rate during the slowest 1 % of frames. */
  low: number;
  seconds: number;
}

/** Frame times over a sliding time window. */
export class FrameStats {
  private frames: number[] = [];
  private total = 0;

  constructor(private readonly windowMs = 10_000) {}

  add(ms: number): void {
    this.frames.push(ms);
    this.total += ms;
    while (this.total > this.windowMs && this.frames.length > 1) this.total -= this.frames.shift()!;
  }

  reset(): void {
    this.frames = [];
    this.total = 0;
  }

  summary(): FrameSummary {
    const n = this.frames.length;
    if (n === 0) return { fps: 0, low: 0, seconds: 0 };
    const count = Math.max(1, Math.ceil(n / 100));
    const slowest = [...this.frames].sort((a, b) => b - a).slice(0, count);
    const slowMean = slowest.reduce((a, b) => a + b, 0) / count;
    return { fps: (1000 * n) / this.total, low: 1000 / slowMean, seconds: this.total / 1000 };
  }
}
