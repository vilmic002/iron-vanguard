import { describe, expect, it } from 'vitest';
import { NO_INPUT, type Battle } from '../src/sim/battle';
import { defaultLoadout } from '../src/sim/loadout';
import { rigOf } from '../src/sim/rigs';
import { alive } from '../src/sim/unit';
import type { Choices } from '../src/sim/choices';
import { DT, missionBattle } from './helpers';

const start = (past: Choices = {}) => missionBattle('candles', defaultLoadout('kondor'), 1, undefined, past);
/** Nobody can hurt the player here: these tests look at the course of the mission. */
const wait = (b: Battle, seconds: number, each?: () => void) => {
  for (let i = 0; i < seconds * 60 && b.phase === 'fighting'; i++) {
    for (const s of Object.values(b.player.sections)) Object.assign(s, { armor: s.maxArmor, core: s.maxCore });
    if (i % 30 === 0) each?.();
    b.step(NO_INPUT, DT);
    b.takeEvents();
  }
};
const remove = (b: Battle, tag?: string) => {
  for (const u of b.hostiles(tag)) if (alive(u)) b.hurt(u, 'ct', 1e5, b.player);
  for (const s of b.infantry.of(1, tag)) for (const p of s.soldiers) p.down ??= 0;
};
const put = (b: Battle, x: number, z: number) => Object.assign(b.player.mech, { x, z, y: b.arena.footing(x, z), airborne: false, vy: 0 });
const finish = (b: Battle, ...ids: string[]) => ids.forEach((id) => Object.assign(b.site(id), { worked: b.site(id).time, done: true }));
const stage = (b: Battle) => b.objectives.filter((o) => o.step).at(-1)!;
const strike = (b: Battle, tag: string) => b.arena.buildings.filter((x) => x.tag === tag && !x.dead).forEach((x) => b.damageBuilding(x, x.hp));
/** Tallow has burnt, and the choice is open. */
const toTheChoice = () => {
  const b = start();
  remove(b);
  put(b, 40, 560);
  wait(b, 3);
  strike(b, 'ship:tallow');
  wait(b, 8);
  expect(stage(b).text).toBe('Korrova, or the people');
  return b;
};

describe('Three Candles', () => {
  it('a ship lifts off when its clock has run out, and never comes back', () => {
    const b = start();
    remove(b);
    put(b, 40, 560);
    const r = rigOf(b.arena, 'tallow');
    const foot = r.y;
    wait(b, 200);
    expect(r.y).toBe(foot);
    wait(b, 480);
    expect(r.y).toBeGreaterThan(foot + 200);
    expect(b.objectives.find((o) => o.id === 'tallow')!.state).toBe('failed');
    expect(stage(b).text).toBe('Korrova, or the people');
    wait(b, 60);
    expect(r.gone).toBe(true);
  }, 60_000);

  it('a cut power line makes the clock crawl', () => {
    const [plain, cut] = [start(), start()].map((b, i) => {
      remove(b);
      put(b, 40, 560);
      if (i) strike(b, 'line:tallow');
      wait(b, 680);
      return rigOf(b.arena, 'tallow').y;
    });
    expect(plain).toBeGreaterThan(200);
    expect(cut).toBeLessThan(60);
  }, 60_000);

  it('Korrova comes out when her ship is held, and the other one leaves', () => {
    const b = toTheChoice();
    finish(b, 'clamps');
    wait(b, 8);
    expect(b.decided.candle).toBe('korrova');
    expect(b.hostiles('korrova').some((u) => u.name === 'Colonel Korrova')).toBe(true);
    // It is a duel: nobody else looks for the player.
    expect(b.hostiles().filter((u) => u.tag !== 'korrova' && u.ai && u.ai.sight > 0)).toEqual([]);
    wait(b, 60);
    expect(rigOf(b.arena, 'taper').y).toBeGreaterThan(150);
    expect(rigOf(b.arena, 'wick').y).toBeLessThan(30);
    remove(b);
    wait(b, 12);
    remove(b);
    wait(b, 6);
    put(b, -900, 470);
    wait(b, 4);
    expect(b.phase).toBe('won');
  }, 60_000);

  it('the people walk to the train, and it takes them to the tunnel', () => {
    const b = toTheChoice();
    finish(b, 'doors');
    put(b, 540, 40);
    wait(b, 90, () => remove(b));
    expect(b.decided.candle).toBe('people');
    expect(stage(b).text).toContain('train');
    expect(b.infantry.of(0, 'people').every((s) => s.aboard)).toBe(true);
    wait(b, 260, () => remove(b));
    expect(b.objectives.find((o) => o.id === 'people')!.state).toBe('done');
    expect(stage(b).text).toContain('extraction');
  }, 60_000);

  it('without the locomotive nobody gets home', () => {
    const b = toTheChoice();
    finish(b, 'doors');
    wait(b, 6, () => remove(b));
    strike(b, 'engine');
    wait(b, 6, () => remove(b));
    expect(b.decided.candle).toBeUndefined();
    expect(b.objectives.find((o) => o.id === 'people')!.state).toBe('failed');
  }, 60_000);
});
