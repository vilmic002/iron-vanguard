/** What the device has to draw and to work out during one part of the test. */
export interface Load {
  name: string;
  /** Loads of one series grow; when one is not smooth, the rest of the series is left out. */
  series: 'base' | 'again' | 'machines' | 'soldiers' | 'trees' | 'forest' | 'city' | 'wild' | 'long' | 'why';
  map: 'forest' | 'city' | 'wild';
  /** Share of the usual full resolution, which is two pixels per point; 1.5 is every pixel of an iPhone */
  scale: number;
  shadows: boolean;
  /** How many times as many trees */
  trees: number;
  /** Machines and soldiers that fight around the player */
  units: number;
  soldiers: number;
  /** Places of a forest fire that burn at once */
  fires?: number;
  /** Milliseconds of measuring, if not the usual */
  time?: number;
}

export interface Measured extends Load {
  fps: number;
  /** Time in milliseconds of a frame that only one in twenty exceeds */
  worst: number;
  /** Longest frame just after the load has changed */
  hitch: number;
  /** Milliseconds of our own code per frame, without what the browser and the graphics chip do afterwards */
  code: number;
  calls: number;
  triangles: number;
}

const FOREST = { map: 'forest', scale: 1, shadows: true, trees: 1, units: 0, soldiers: 0 } as const;
const CITY = { ...FOREST, map: 'city' } as const;
const WILD = { ...FOREST, map: 'wild', series: 'wild' } as const;
/** The empty forest between heavy loads shows whether the phone itself has slowed down. */
const emptyForest = (n: number): Load => ({ ...FOREST, series: 'again', name: `Empty forest ${n}` });
/** All of one map stand together, since changing the map takes a while. */
export const LOADS: readonly Load[] = [
  { ...CITY, series: 'base', name: 'City at night' },
  { ...CITY, series: 'city', name: 'City battle, small', scale: 1.5, units: 100, soldiers: 500 },
  { ...CITY, series: 'city', name: 'City battle, large', scale: 1.5, units: 200, soldiers: 1000 },
  // Before the heavy loads, which slow the phone down; measured to the end, since each part asks something else
  { ...WILD, name: 'Living forest' },
  ...[20, 60].map((fires): Load => ({ ...WILD, name: `Forest fire, ${fires} places`, fires })),
  { ...WILD, name: 'Battle in a burning forest', fires: 40, units: 40, soldiers: 200 },
  { ...FOREST, series: 'base', name: 'Map 4× as large' },
  ...[100, 200, 300, 400].map((units): Load => ({ ...FOREST, series: 'machines', name: `${units} machines`, units })),
  emptyForest(1),
  ...[1000, 3000].map((soldiers): Load => ({ ...FOREST, series: 'soldiers', name: `${soldiers} soldiers`, soldiers })),
  ...[8, 16].map((trees): Load => ({ ...FOREST, series: 'trees', name: `Trees ${trees}×`, trees })),
  emptyForest(2),
  { ...FOREST, series: 'forest', name: 'Forest battle, small', scale: 1.5, trees: 4, units: 100, soldiers: 500 },
  { ...FOREST, series: 'forest', name: 'Forest battle, large', scale: 1.5, trees: 4, units: 200, soldiers: 1000 },
  { ...FOREST, series: 'forest', name: 'Forest battle, huge', scale: 1.5, trees: 8, units: 400, soldiers: 2000 },
  emptyForest(3),
  // As large as a mission could be, for a whole minute
  ...[1, 2, 3, 4].map((n): Load => ({ ...FOREST, series: 'long', name: `Long battle ${n}/4`, units: 60, soldiers: 300, time: 14_000 })),
];

/** Fewer frames per second than this no longer feel smooth. */
export const SMOOTH = 50;
/** Milliseconds and frames before measuring begins, since every change of the load makes the picture stall for a moment */
const SETTLE = 1200;
const SETTLE_FRAMES = 20;
const MEASURE = 4000;

/** Goes through the loads one after another and measures the pace. */
export class Benchmark {
  results: Measured[] = [];
  /** Still set after a restart if the device has closed the game during the test */
  running = true;
  private queue: Load[] = [...LOADS];
  private settled = 0;
  private skipped = 0;
  private hitch = 0;
  private frames: number[] = [];
  private total = 0;
  private code = 0;

  get load(): Load | null {
    return this.queue[0] ?? null;
  }

  get index(): number {
    return this.results.length;
  }

  /** Share of the present part that is over, 0..1 */
  get part(): number {
    return Math.min(1, this.total / (this.load?.time ?? MEASURE));
  }

  /** Count a frame. Returns whether the next load begins. */
  add(ms: number, code: number, drawn: { calls: number; triangles: number }): boolean {
    const { load } = this;
    if (!load) return false;
    if (this.settled < SETTLE || this.skipped < SETTLE_FRAMES) {
      this.settled += ms;
      this.skipped++;
      this.hitch = Math.max(this.hitch, ms);
      return false;
    }
    this.frames.push(ms);
    this.total += ms;
    this.code += code;
    if (this.total < (load.time ?? MEASURE)) return false;
    const n = this.frames.length;
    const sorted = [...this.frames].sort((a, b) => a - b);
    const fps = (1000 * n) / this.total;
    this.results.push({ ...load, fps, worst: sorted[Math.floor(n * 0.95)]!, hitch: this.hitch, code: this.code / n, calls: drawn.calls, triangles: drawn.triangles });
    this.queue.shift();
    if (fps < SMOOTH && !['base', 'again', 'long', 'why'].includes(load.series)) {
      if (load.series !== 'wild') this.queue = this.queue.filter((l) => l.series !== load.series);
      // Find out what holds a battle back.
      if (load.series === load.map && !this.queue.some((l) => l.series === load.series)) {
        this.queue.unshift({ ...load, series: 'why', name: 'The same at 60 % resolution', scale: 0.6 }, { ...load, series: 'why', name: 'The same without shadows', shadows: false });
      }
    }
    this.frames = [];
    this.settled = this.skipped = this.hitch = this.total = this.code = 0;
    return true;
  }

  toString(): string {
    return JSON.stringify({ results: this.results, during: this.running ? this.load?.name : undefined });
  }

  /** Name of the part during which the game was closed */
  closed: string | null = null;

  static parse(text: string | null): Benchmark | null {
    if (!text) return null;
    try {
      const { results, during } = JSON.parse(text) as { results: Measured[]; during?: string };
      if (!Array.isArray(results)) return null;
      const b = new Benchmark();
      b.results = results;
      b.queue = [];
      b.running = false;
      b.closed = during ?? null;
      return b;
    } catch {
      return null;
    }
  }
}

/** Texts among the values are to be translated too. */
export type Verdict = readonly [text: string, ...values: (string | number)[]];

/** What the results mean, in plain words. */
export function verdicts({ results, closed }: Pick<Benchmark, 'results' | 'closed'>): Verdict[] {
  const list: Verdict[] = [];
  const of = (series: Load['series']) => results.filter((r) => r.series === series);
  if (closed) list.push(['The game was closed during: {0}. The phone probably ran out of memory.', closed]);
  for (const r of of('base')) {
    if (r.map === 'city') list.push(['The city at night runs at {0} fps.', Math.round(r.fps)]);
    else list.push(r.fps >= 57 ? ['A map four times as large runs at the full pace.'] : ['A map four times as large runs at {0} fps.', Math.round(r.fps)]);
  }
  /** Heaviest smooth load of a series; a plus says that nothing heavier has been tried. */
  const most = (series: Load['series'], what: 'units' | 'soldiers' | 'trees') => {
    const best = of(series).filter((r) => r.fps >= SMOOTH).at(-1);
    return best ? `${best[what]}${LOADS.filter((l) => l.series === series).at(-1)!.name === best.name ? '+' : ''}` : '0';
  };
  if (of('machines').length) list.push(['Smooth up to {0} machines.', most('machines', 'units')]);
  if (of('soldiers').length) list.push(['Smooth up to {0} soldiers.', most('soldiers', 'soldiers')]);
  if (of('trees').length) list.push(['Smooth up to {0}× as many trees.', of('trees')[0]!.fps < SMOOTH ? '1–4' : most('trees', 'trees')]);
  if (of('forest').length) list.push(['Forest battle at the sharpest picture: smooth up to {0} machines with {1} soldiers.', most('forest', 'units'), most('forest', 'soldiers')]);
  if (of('city').length) list.push(['City battle at the sharpest picture: smooth up to {0} machines with {1} soldiers.', most('city', 'units'), most('city', 'soldiers')]);
  const [living, , fire, burning] = of('wild');
  if (fire && living) list.push(['The living forest runs at {0} fps, with a large fire at {1} fps.', Math.round(living.fps), Math.round(fire.fps)]);
  if (burning) list.push(['A battle in a burning forest runs at {0} fps.', Math.round(burning.fps)]);
  const empty = [...of('base').filter((r) => r.map === 'forest'), ...of('again')];
  const slowest = Math.min(...empty.map((r) => r.fps));
  if (empty.length > 1) {
    list.push(slowest < empty[0]!.fps * 0.92 ? ['The phone itself slows down under a heavy load: the empty forest fell from {0} to {1} fps.', Math.round(empty[0]!.fps), Math.round(slowest)]
      : ['The phone kept its pace: the empty forest was as fast after the heavy loads.']);
  }
  const long = of('long');
  if (long.length > 1) list.push(['A minute with 60 machines and 300 soldiers: {0} fps at first, {1} at the end.', Math.round(long[0]!.fps), Math.round(long.at(-1)!.fps)]);
  results.forEach((r, i) => {
    const [pixels, dark] = [results[i + 1], results[i + 2]];
    if (r.series !== r.map || r.fps >= SMOOTH || pixels?.series !== 'why' || dark?.series !== 'why') return;
    if (pixels.fps > r.fps * 1.12) list.push(['{0}: the graphics chip is the limit, fewer pixels help.', r.name]);
    if (dark.fps > r.fps * 1.12) list.push(['{0}: shadows are the limit.', r.name]);
    if (Math.max(pixels.fps, dark.fps) <= r.fps * 1.12) list.push([r.code > 0.7 * (1000 / r.fps) ? '{0}: the game code is the limit.' : '{0}: drawing commands or the browser are the limit.', r.name]);
  });
  return list;
}

export const lines = ({ results, closed }: Pick<Benchmark, 'results' | 'closed'>): string[] => [
  ...results.map((r) => `  ${r.name}: ${r.fps.toFixed(1)} fps, 95 % of frames within ${r.worst.toFixed(0)} ms, code ${r.code.toFixed(1)} ms, ${r.calls} calls, ${Math.round(r.triangles / 1000)}k triangles, longest at the start ${r.hitch.toFixed(0)} ms`),
  ...(closed ? [`  Closed during: ${closed}`] : []),
];
