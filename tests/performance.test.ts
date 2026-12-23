import { BoxGeometry, Matrix4, MeshBasicMaterial } from 'three';
import { describe, expect, it } from 'vitest';
import { Detail, isNear, type Item } from '../src/gfx/Detail';
import { SLOVAK } from '../src/i18n';
import { populate, sustain } from '../src/sim/crowd';
import { Battle, NO_INPUT } from '../src/sim/battle';
import { defaultLoadout } from '../src/sim/loadout';
import { MISSIONS, createArena } from '../src/sim/missions';
import { alive } from '../src/sim/unit';
import { Benchmark, LOADS, verdicts, type Load } from '../src/ui/Benchmark';
import { LOWEST, Resolution } from '../src/ui/Resolution';
import { DT, idle } from './helpers';

/** Play for some seconds on a device that needs `cost(scale)` milliseconds for a frame; the screen shows at most 60. */
function play(r: Resolution, seconds: number, cost: (scale: number) => number): void {
  for (let t = 0; t < seconds * 1000;) {
    const ms = Math.max(1000 / 60, cost(r.scale));
    r.add(ms);
    t += ms;
  }
}

describe('resolution', () => {
  it('stays full on a fast device', () => {
    const r = new Resolution();
    play(r, 120, () => 9);
    expect([r.scale, r.lowest, r.helped]).toEqual([1, 1, null]);
  });

  it('goes down when pixels are the limit, and up again when the load is over', () => {
    const r = new Resolution();
    const pixels = (scale: number) => 26 * scale * scale;
    play(r, 40, pixels);
    expect(r.scale).toBeLessThan(0.95);
    expect(pixels(r.scale)).toBeLessThan(19.1);
    expect(r.helped).toBe(true);
    play(r, 200, () => 8);
    expect(r.scale).toBe(1);
  });

  it('keeps the sharp picture when fewer pixels do not help', () => {
    const r = new Resolution();
    let low = 0;
    let n = 0;
    for (let i = 0; i < 300 * 40; i++) {
      r.add(25);
      n++;
      if (r.scale < 1) low++;
    }
    expect(r.helped).toBe(false);
    expect(r.scale).toBe(1);
    expect(low / n).toBeLessThan(0.05);
  });

  it('begins the next battle with what worked in the last one', () => {
    const r = new Resolution();
    play(r, 40, (scale) => 26 * scale * scale);
    const { scale } = r;
    r.reset();
    expect([r.scale, r.lowest]).toEqual([scale, scale]);
    r.reset(1);
    expect(r.scale).toBe(1);
  });

  it('ignores single hitches and never leaves its limits', () => {
    const r = new Resolution();
    for (let i = 0; i < 6000; i++) r.add(i % 400 === 0 ? 300 : 1000 / 60);
    expect(r.lowest).toBe(1);
    play(r, 200, (scale) => 200 * scale);
    expect(r.scale).toBeGreaterThanOrEqual(LOWEST);
  });
});

describe('performance test', () => {
  const measure = (cost: (l: Load) => number, code = 4) => {
    const b = new Benchmark();
    for (let i = 0; b.load && i < 1e6; i++) b.add(Math.max(1000 / 60, cost(b.load)), code, { calls: 1, triangles: 1 });
    return b;
  };
  const says = (b: Benchmark) => verdicts(b).map(([text, ...v]) => v.reduce<string>((s, x, i) => s.replace(`{${i}}`, String(x)), text));

  it('measures every load once on a device that is fast enough', () => {
    const b = measure(() => 10);
    expect(b.results.map((r) => r.name)).toEqual(LOADS.map((l) => l.name));
    expect(b.results[0]!.fps).toBeCloseTo(60, 0);
    expect(b.add(16, 1, { calls: 1, triangles: 1 })).toBe(false);
    expect(says(b)).toEqual(expect.arrayContaining(['Smooth up to 400+ machines.', 'Smooth up to 3000+ soldiers.', 'Smooth up to 16+× as many trees.', 'The phone kept its pace: the empty forest was as fast after the heavy loads.']));
  });

  it('leaves out what would be heavier still', () => {
    const b = measure((l) => 10 + l.units / 20);
    const names = b.results.map((r) => r.name);
    expect(names).toContain('300 machines');
    expect(names).not.toContain('400 machines');
    expect(names).toContain('3000 soldiers');
    expect(says(b)).toContain('Smooth up to 200 machines.');
  });

  it('finds out what holds a battle back', () => {
    const battle = (cost: (l: Load) => number) => (l: Load) => (l.units && l.soldiers ? cost(l) : 10);
    expect(says(measure(battle((l) => 20 * l.scale)))).toContain('Forest battle, small: the graphics chip is the limit, fewer pixels help.');
    expect(says(measure(battle((l) => (l.shadows ? 30 : 15))))).toContain('Forest battle, small: shadows are the limit.');
    expect(says(measure(battle(() => 30), 25))).toContain('City battle, small: the game code is the limit.');
    expect(says(measure(battle(() => 30), 5))).toContain('City battle, small: drawing commands or the browser are the limit.');
  });

  it('keeps the results when the device closes the game', () => {
    const b = new Benchmark();
    while (b.load!.name !== '300 machines') b.add(16, 4, { calls: 1, triangles: 1 });
    const again = Benchmark.parse(b.toString())!;
    expect(again.results).toEqual(b.results);
    expect(says(again)[0]).toContain('The game was closed during: 300 machines.');
    b.running = false;
    expect(Benchmark.parse(b.toString())!.closed).toBe(null);
    expect([null, '', '{', '{}', '3'].map((x) => Benchmark.parse(x))).toEqual([null, null, null, null, null]);
    expect(verdicts({ results: [], closed: null })).toEqual([]);
  });

  it('tells a phone that slows down from a load that is too heavy', () => {
    const b = new Benchmark();
    let heat = 0;
    while (b.load) {
      heat += b.load.units / 1e5;
      b.add(1000 / 60 + heat, 4, { calls: 1, triangles: 1 });
    }
    expect(says(b).join()).toMatch(/The phone itself slows down under a heavy load: the empty forest fell from 5\d to 4\d fps/);
    expect(says(b).join()).toMatch(/A minute with 60 machines and 300 soldiers: \d+ fps at first, \d+ at the end/);
  });

  it('is translated', () => {
    const all = [measure((l) => (l.units ? 40 * l.scale : 30)), measure(() => 10), measure((l) => (l.shadows ? 30 : 15)), measure(() => 30, 25), measure(() => 30)];
    const texts = [...LOADS.map((l) => l.name), ...all.flatMap((b) => [...b.results.map((r) => r.name), ...verdicts(b).map((v) => v[0])]), verdicts({ results: [], closed: 'x' })[0]![0]];
    expect(texts.filter((s) => !(s in SLOVAK))).toEqual([]);
  });

  it('keeps the crowd the same while it fights', () => {
    const b = new Battle({ arena: createArena(MISSIONS.timber), loadout: defaultLoadout('kondor'), start: { x: 60, z: -20 }, heading: 0, script: idle, enemyPower: 0.4, seed: 1 });
    populate(b, { x: 60, z: -20 }, 100, 400);
    let shots = 0;
    for (let i = 0; i < 12 * 60; i++) {
      sustain(b);
      b.step(NO_INPUT, DT);
      shots += b.takeEvents().filter((e) => e.type === 'fire').length;
    }
    expect(b.phase).toBe('fighting');
    expect(b.units.filter((u) => !u.player && alive(u)).length).toBe(100);
    // Carriers let soldiers out.
    const soldiers = b.infantry.squads.flatMap((s) => s.soldiers).length;
    expect(soldiers).toBeGreaterThanOrEqual(400);
    expect(soldiers).toBeLessThan(520);
    expect(shots).toBeGreaterThan(200);
    populate(b, { x: 60, z: -20 }, 0, 0);
    expect([b.units, b.infantry.squads]).toEqual([[b.player], []]);
  });
});

describe('levels of detail', () => {
  const eye = { x: 0, z: 0, yaw: 0, zoom: 0 };
  const items = () => Array.from({ length: 400 }, (_, i): Item => {
    const [x, z] = [(i % 20) * 60 - 570, Math.floor(i / 20) * 60 - 570];
    return { matrix: new Matrix4().setPosition(x, 0, z), x, z, variant: i % 2, mesh: null, index: 0 };
  });
  const make = (list: Item[], coarse = true) => new Detail([new BoxGeometry(), new BoxGeometry()], coarse ? new BoxGeometry() : null, new MeshBasicMaterial(), list, { reach: 150 });
  /** Each thing is drawn exactly once, at its own place. */
  const check = (d: Detail, list: Item[]) => {
    expect(d.meshes.reduce((n, m) => n + m.count, 0)).toBe(list.length);
    const m = new Matrix4();
    const places = new Set(list.map((i) => {
      i.mesh!.getMatrixAt(i.index, m);
      expect([m.elements[12], m.elements[14]]).toEqual([i.x, i.z]);
      expect(i.index).toBeLessThan(i.mesh!.count);
      return `${i.mesh!.uuid} ${i.index}`;
    }));
    expect(places.size).toBe(list.length);
  };

  it('draws each thing once wherever the player goes', () => {
    const list = items();
    const d = make(list);
    for (const [x, z, zoom] of [[0, 0, 0], [300, -200, 0], [305, -200, 0], [-560, 560, 4], [-560, 560, 0], [2000, 0, 0]] as const) {
      d.update({ x, z, yaw: 0.4, zoom });
      check(d, list);
    }
  });

  it('keeps a fallen tree fallen when the model changes', () => {
    const list = items();
    const d = make(list);
    d.update(eye);
    const tree = list.find((i) => isNear(i, eye, 150))!;
    const fallen = new Matrix4().makeRotationX(1.4).setPosition(tree.x, 0, tree.z);
    d.move(tree, fallen);
    const seen = new Matrix4();
    for (const x of [0, 900, 0]) {
      d.update({ ...eye, x });
      tree.mesh!.getMatrixAt(tree.index, seen);
      seen.elements.forEach((e, i) => expect(e).toBeCloseTo(fallen.elements[i]!, 5));
    }
  });

  it('lets only close trees throw shadows, and sends only the one that moved', () => {
    const list = items();
    const d = new Detail([new BoxGeometry(), new BoxGeometry()], new BoxGeometry(), new MeshBasicMaterial(), list, { reach: 150, shade: 100 });
    d.update(eye);
    check(d, list);
    for (const i of list) expect(i.mesh!.castShadow).toBe(Math.hypot(i.x, i.z) < 100);
    const tree = list.find((i) => i.mesh!.castShadow)!;
    const { instanceMatrix } = tree.mesh!;
    // Everything that was sorted has to be sent, also when one of them moves before that.
    d.move(tree, tree.matrix.clone());
    expect(instanceMatrix.updateRanges).toEqual([{ start: 0, count: tree.mesh!.count * 16 }, { start: tree.index * 16, count: 16 }]);
  });

  it('shows distant things finely only in the zoom window', () => {
    const ahead = { x: 0, z: -400 };
    expect(isNear(ahead, eye, 150)).toBe(false);
    expect(isNear(ahead, { ...eye, zoom: 4 }, 150)).toBe(true);
    expect(isNear({ x: 400, z: 0 }, { ...eye, zoom: 4 }, 150)).toBe(false);
  });

  it('leaves out distant things without a simple model', () => {
    const list = items();
    const d = make(list, false);
    d.update(eye);
    expect(d.meshes.reduce((n, m) => n + m.count, 0)).toBe(list.filter((i) => isNear(i, eye, 150)).length);
  });
});
