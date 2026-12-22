/** What the device has to draw and to work out during one part of the test. */
export interface Load {
  name: string;
  /** Share of the usual full resolution, which is two pixels per point */
  scale: number;
  shadows: boolean;
  /** How many times as many trees */
  trees: number;
  /** Machines that fight around the player */
  units: number;
}

export interface Measured extends Load {
  fps: number;
  /** Time in milliseconds of a frame that only one in twenty exceeds */
  worst: number;
  /** Milliseconds of our own code per frame, without what the browser and the graphics chip do afterwards */
  code: number;
  calls: number;
  triangles: number;
}

const PLAIN = { scale: 1, shadows: true, trees: 1, units: 0 };
/** The first and the last part are the same, which shows whether the device slows down when it gets warm. */
export const LOADS: readonly Load[] = [
  { ...PLAIN, name: 'Forest now' },
  { ...PLAIN, name: 'Resolution 60 %', scale: 0.6 },
  { ...PLAIN, name: 'Resolution 150 %', scale: 1.5 },
  { ...PLAIN, name: 'Without shadows', shadows: false },
  { ...PLAIN, name: 'Trees 2×', trees: 2 },
  { ...PLAIN, name: 'Trees 4×', trees: 4 },
  { ...PLAIN, name: 'Trees 8×', trees: 8 },
  { ...PLAIN, name: '20 machines', units: 20 },
  { ...PLAIN, name: '40 machines', units: 40 },
  { ...PLAIN, name: '80 machines', units: 80 },
  { ...PLAIN, name: 'Trees 4×, 40 machines', trees: 4, units: 40 },
  { ...PLAIN, name: 'Forest again' },
];

/** Milliseconds and frames before measuring begins, since every change of the load makes the picture stall for a moment */
const SETTLE = 1200;
const SETTLE_FRAMES = 20;
const MEASURE = 4000;

/** Goes through all loads one after another and measures the pace. */
export class Benchmark {
  readonly results: Measured[] = [];
  index = 0;
  private settled = 0;
  private skipped = 0;
  private frames: number[] = [];
  private total = 0;
  private code = 0;

  get load(): Load | null {
    return LOADS[this.index] ?? null;
  }

  /** Share of the present part that is over, 0..1 */
  get part(): number {
    return Math.min(1, this.total / MEASURE);
  }

  /** Count a frame. Returns whether the next load begins. */
  add(ms: number, code: number, drawn: { calls: number; triangles: number }): boolean {
    const { load } = this;
    if (!load) return false;
    if (this.settled < SETTLE || this.skipped < SETTLE_FRAMES) {
      this.settled += ms;
      this.skipped++;
      return false;
    }
    this.frames.push(ms);
    this.total += ms;
    this.code += code;
    if (this.total < MEASURE) return false;
    const n = this.frames.length;
    const sorted = [...this.frames].sort((a, b) => a - b);
    this.results.push({ ...load, fps: (1000 * n) / this.total, worst: sorted[Math.floor(n * 0.95)]!, code: this.code / n, calls: drawn.calls, triangles: drawn.triangles });
    this.index++;
    this.frames = [];
    this.settled = this.skipped = this.total = this.code = 0;
    return true;
  }
}

/** Fewer frames per second than this no longer feel smooth. */
export const SMOOTH = 50;

export type Verdict = readonly [text: string, ...values: (string | number)[]];

/** What the results mean, in plain words. */
export function verdicts(results: readonly Measured[]): Verdict[] {
  const at = (name: string) => results.find((r) => r.name === name);
  const list: Verdict[] = [];
  const base = at('Forest now');
  if (!base) return list;
  const [small, large, dark, again] = ['Resolution 60 %', 'Resolution 150 %', 'Without shadows', 'Forest again'].map(at);
  if (base.fps >= 57) list.push(['The forest runs at the full pace of the screen.']);
  else if (small && small.fps > base.fps * 1.08) list.push(['The graphics chip is the limit: fewer pixels are faster.']);
  else if (small) list.push(base.code > 9 ? ['The game code is the limit, not the graphics chip.'] : ['The number of pixels is not the limit; drawing commands or the browser are.']);
  if (large && large.fps >= 57) list.push(['There is room for a sharper picture.']);
  if (dark && dark.fps > base.fps * 1.08) list.push(['Shadows cost {0} fps.', Math.round(dark.fps - base.fps)]);
  const most = (kind: 'trees' | 'units') => {
    const fine = results.filter((r) => r.fps >= SMOOTH && r.scale === 1 && r.shadows && (kind === 'trees' ? r.units === 0 : r.trees === 1));
    const best = Math.max(0, ...fine.map((r) => r[kind]));
    // Whatever the device can do beyond the heaviest load has not been measured.
    return best === Math.max(...LOADS.map((l) => l[kind])) ? `${best}+` : best;
  };
  if (at('Trees 8×')) list.push(most('trees') !== 0 ? ['Trees at a smooth pace: {0}× as many as now.', most('trees')] : ['Even the present forest is not smooth.']);
  if (at('80 machines')) list.push(['Machines in one battle at a smooth pace: {0}.', most('units')]);
  if (again && again.fps < base.fps * 0.92) list.push(['The device slows down as it gets warm: {0} fps at the end.', Math.round(again.fps)]);
  return list;
}

export const lines = (results: readonly Measured[]): string[] => results.map((r) =>
  `  ${r.name}: ${r.fps.toFixed(1)} fps, 95 % of frames within ${r.worst.toFixed(0)} ms, code ${r.code.toFixed(1)} ms, ${r.calls} calls, ${Math.round(r.triangles / 1000)}k triangles`);
