import { BoxGeometry, Matrix4, MeshBasicMaterial } from 'three';
import { describe, expect, it } from 'vitest';
import { Detail, isNear, type Item } from '../src/gfx/Detail';
import { SLOVAK } from '../src/i18n';
import { populate, sustain } from '../src/sim/crowd';
import { NO_INPUT } from '../src/sim/battle';
import { defaultLoadout } from '../src/sim/loadout';
import { alive } from '../src/sim/unit';
import { Benchmark, LOADS, verdicts, type Load } from '../src/ui/Benchmark';
import { LOWEST, Resolution } from '../src/ui/Resolution';
import { DT, missionBattle } from './helpers';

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
  const measure = (cost: (l: Load) => number) => {
    const b = new Benchmark();
    for (let i = 0; b.load && i < 1e6; i++) b.add(Math.max(1000 / 60, cost(b.load)), 4, { calls: 1, triangles: 1 });
    return b;
  };
  const says = (b: Benchmark) => verdicts(b.results).map(([text, ...v]) => text.replace('{0}', String(v[0])));

  it('measures every load once and ends', () => {
    const b = measure(() => 10);
    expect(b.results.map((r) => r.name)).toEqual(LOADS.map((l) => l.name));
    expect(b.results[0]!.fps).toBeCloseTo(60, 0);
    expect(b.add(16, 1, { calls: 1, triangles: 1 })).toBe(false);
    expect(says(b)).toContain('Trees at a smooth pace: 8+× as many as now.');
    expect(says(b)).toContain('Machines in one battle at a smooth pace: 80+.');
  });

  it('names the limit', () => {
    expect(says(measure((l) => 30 * l.scale ** 2))).toContain('The graphics chip is the limit: fewer pixels are faster.');
    const slow = says(measure((l) => 17 + l.units / 10 + (l.trees > 2 ? 9 : 0)));
    expect(slow).toContain('Machines in one battle at a smooth pace: 20.');
    expect(slow).toContain('Trees at a smooth pace: 2× as many as now.');
    expect(says(measure(() => 30))).toContain('The number of pixels is not the limit; drawing commands or the browser are.');
  });

  it('says nothing after it was stopped at once', () => {
    expect(verdicts([])).toEqual([]);
  });

  it('is translated', () => {
    const texts = [...LOADS.map((l) => l.name), ...[(l: Load) => 30 * l.scale ** 2, () => 10, () => 30].flatMap((c) => verdicts(measure(c).results).map((v) => v[0]))];
    expect(texts.filter((s) => !(s in SLOVAK))).toEqual([]);
  });

  it('keeps the number of machines the same while they fight', () => {
    const b = missionBattle('timber', defaultLoadout('kondor'), 1);
    populate(b, { x: 60, z: -20 }, 40);
    let shots = 0;
    for (let i = 0; i < 20 * 60; i++) {
      sustain(b);
      b.step(NO_INPUT, DT);
      shots += b.takeEvents().filter((e) => e.type === 'fire').length;
    }
    expect(b.phase).toBe('fighting');
    expect(b.units.filter((u) => !u.player && alive(u)).length).toBeGreaterThanOrEqual(38);
    expect(shots).toBeGreaterThan(200);
    populate(b, { x: 60, z: -20 }, 0);
    expect(b.units).toEqual([b.player]);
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
