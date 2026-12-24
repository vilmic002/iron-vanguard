import { describe, expect, it } from 'vitest';
import { NO_INPUT, type Battle } from '../src/sim/battle';
import type { Choices } from '../src/sim/choices';
import { defaultLoadout } from '../src/sim/loadout';
import { aboard, rigOf } from '../src/sim/rigs';
import { alive } from '../src/sim/unit';
import { DT, missionBattle } from './helpers';

const start = (past: Choices = {}) => missionBattle('lastlight', defaultLoadout('kondor'), 1, undefined, past);
const wait = (b: Battle, seconds: number, each?: () => void, throttle = 0) => {
  for (let i = 0; i < seconds * 60 && b.phase === 'fighting'; i++) {
    for (const s of Object.values(b.player.sections)) Object.assign(s, { armor: s.maxArmor, core: s.maxCore });
    if (i % 30 === 0) each?.();
    b.step(throttle ? { ...NO_INPUT, controls: { ...NO_INPUT.controls, throttle } } : NO_INPUT, DT);
    b.takeEvents();
  }
};
const remove = (b: Battle) => {
  for (const u of b.hostiles()) if (alive(u)) b.hurt(u, 'ct', 1e5, b.player);
  for (const s of b.infantry.of(1)) for (const p of s.soldiers) p.down ??= 0;
};
const put = (b: Battle, x: number, z: number, heading = 0) => Object.assign(b.player.mech, { x, z, y: b.arena.footing(x, z), heading, airborne: false, vy: 0 });
const stage = (b: Battle) => b.objectives.filter((o) => o.step).at(-1)!;
const percent = (b: Battle) => Number(/fuel (\d+)/.exec(stage(b).progress ?? '')?.[1] ?? NaN);
/** Until the text of the goal says something */
const until = (b: Battle, text: string, most: number) => {
  for (let i = 0; i < most && !stage(b).text.includes(text) && b.phase === 'fighting'; i++) wait(b, 1, () => remove(b));
  expect(stage(b).text).toContain(text);
};

describe('Last Light', () => {
  it('fills faster with pumps, and starts with the fuel of the harvester', () => {
    const [plain, ahead, broken] = [start(), start({ harvester: 'fuel' }), start()].map((b, i) => {
      put(b, 0, 100);
      until(b, 'Hold them off', 110);
      if (i === 2) b.arena.buildings.filter((x) => x.tag === 'pump').forEach((x) => b.damageBuilding(x, x.hp));
      wait(b, 60, () => remove(b));
      return percent(b);
    });
    expect(ahead! - plain!).toBeGreaterThan(26);
    expect(plain! - broken!).toBeGreaterThan(6);
    expect(broken!).toBeGreaterThan(10);
  }, 60_000);

  it('takes off with the player in the hold', () => {
    const b = start({ harvester: 'fuel', candle: 'korrova' });
    put(b, 0, 100);
    until(b, 'Walk up the ramp', 560);
    const r = rigOf(b.arena, 'freighter');
    const foot = r.y;
    put(b, 0, 70);
    // On his own feet, over the ramp
    wait(b, 14, () => remove(b), 1);
    expect(aboard(r, b.player.mech)).toBe(true);
    expect(stage(b).text).toBe('Last light');
    wait(b, 8, () => remove(b));
    expect(r.y).toBeGreaterThan(foot + 20);
    expect(b.player.mech.y).toBeGreaterThan(foot + 24);
    wait(b, 20, () => remove(b));
    expect(b.phase).toBe('won');
    expect(b.player.mech.y - r.y).toBeCloseTo(4, 0);
  }, 60_000);

  it('leaves without a player who does not come', () => {
    const b = start({ harvester: 'fuel' });
    put(b, 0, 100);
    until(b, 'Colonel Korrova', 500);
    expect(b.units.some((u) => u.name === 'Colonel Korrova')).toBe(true);
    until(b, 'Walk up the ramp', 90);
    wait(b, 60, () => remove(b));
    expect(b.phase).toBe('lost');
  }, 60_000);

  it('guns sleep until somebody wakes them, and the people wake one themselves', () => {
    const [b, helped] = [start(), start({ candle: 'people' })];
    const awake = (x: Battle) => x.units.filter((u) => u.tag === 'guns' && u.ai!.sight > 0).length;
    expect(awake(b)).toBe(0);
    expect(awake(helped)).toBe(2);
    expect(helped.infantry.of(0, 'ours').length).toBe(b.infantry.of(0, 'ours').length + 3);
    remove(b);
    put(b, -250, 96);
    wait(b, 24);
    expect(awake(b)).toBe(3);
  }, 60_000);
});
