import { describe, expect, it } from 'vitest';
import { NO_INPUT, type Battle } from '../src/sim/battle';
import { defaultLoadout } from '../src/sim/loadout';
import { alive } from '../src/sim/unit';
import { DT, missionBattle } from './helpers';

const start = () => missionBattle('deadair', defaultLoadout('kondor'), 1);
/** Go on without anybody shooting at the player. */
const wait = (b: Battle, seconds: number, each?: () => void) => {
  for (let i = 0; i < seconds * 60 && b.phase === 'fighting'; i++) {
    if (i % 30 === 0) each?.();
    b.step(NO_INPUT, DT);
    b.takeEvents();
  }
};
const finish = (b: Battle, ...ids: string[]) => ids.forEach((id) => Object.assign(b.site(id), { worked: b.site(id).time, done: true }));
const stage = (b: Battle) => b.objectives.filter((o) => o.step).at(-1)!;
const remove = (b: Battle, tag?: string) => {
  for (const u of b.hostiles(tag)) if (alive(u)) b.hurt(u, 'ct', 1e5, b.player);
  for (const s of b.infantry.of(1, tag)) for (const p of s.soldiers) p.down ??= 0;
};
/** Everything up to the reactor under the tower, with nobody left */
const toTheCrater = () => {
  const b = start();
  remove(b);
  finish(b, 'town', 'crest', 'field');
  wait(b, 3);
  finish(b, 'battery', 'steam', 'fuel', 'yard', 'reactor');
  wait(b, 6);
  finish(b, 'codes');
  wait(b, 12);
  expect(stage(b).text).toContain('Hold the crater');
  return b;
};

describe('Dead Air', () => {
  it('after a defeat in the crater it goes on from there', () => {
    const b = toTheCrater();
    const c = b.checkpoint!;
    expect(c.stage).toBe(4);
    b.player.sections.la!.core = 0;
    const again = missionBattle('deadair', defaultLoadout('kondor'), 2, undefined, {}, JSON.parse(JSON.stringify(c)));
    expect(stage(again).text).toContain('Hold the crater');
    expect(again.player.mech.x).toBeCloseTo(c.x);
    // Whoever was dead stays dead, and nothing that was cut has power until the reactor starts.
    expect(again.hostiles().length).toBe(0);
    expect(again.sites.every((s) => s.done)).toBe(true);
    expect(again.objective('unheard').state).toBe(b.objective('unheard').state);
    expect(again.player.sections.la!.core).toBeGreaterThan(0);
    expect(again.checkpoint).toEqual(c);
    // The attacks begin anew.
    wait(again, 25);
    expect(again.hostiles('relief').length).toBeGreaterThan(3);
  });

  it('the first checkpoint keeps what lives, what is broken and what the armor was', () => {
    const b = start();
    b.damageBuilding(b.arena.buildings.find((x) => x.tag === 'net:town')!, 1e5);
    finish(b, 'crest', 'field');
    remove(b, 'picket');
    for (const s of Object.values(b.player.sections)) s.armor = 0;
    wait(b, 3);
    const c = b.checkpoint!;
    expect(c.stage).toBe(1);
    const again = missionBattle('deadair', defaultLoadout('kondor'), 1, undefined, {}, c);
    expect(stage(again).text).toContain('ridge');
    expect(again.hostiles('picket').length).toBe(0);
    expect(again.hostiles('yard').length).toBe(b.hostiles('yard').length);
    expect(again.arena.buildings.find((x) => x.tag === 'net:town')!.dead).toBe(true);
    const { ct } = again.player.sections;
    expect(ct!.armor / ct!.maxArmor).toBeCloseTo(0.6);
    expect(again.alarmReach).toBe(b.alarmReach);
    // No hunting party for an alarm that is long over
    const before = again.hostiles().length;
    wait(again, 2);
    expect(again.hostiles().length).toBeLessThanOrEqual(before);
  });

  it('a defeat before the relays are silent starts again from the landing', () => expect(start().checkpoint).toBeNull());

  it('names the relay or station above the marker', () => {
    const b = start();
    remove(b);
    wait(b, 0.2);
    expect(stage(b).label).toBeTruthy();
    finish(b, 'town', 'crest', 'field');
    wait(b, 3);
    finish(b, 'battery', 'steam', 'fuel', 'yard');
    wait(b, 4);
    expect(stage(b)).toMatchObject({ text: 'Cut the power of all five stations', progress: '4/5' });
    expect(stage(b).label!.toLowerCase()).toContain('reactor');
  });

  it('every silent relay makes the outposts deafer', () => {
    const b = start();
    const reach = [[b.alarmReach, b.wordReach]];
    for (const id of ['town', 'crest', 'field']) {
      finish(b, id);
      wait(b, 0.2);
      reach.push([b.alarmReach, b.wordReach]);
    }
    for (let i = 1; i < 4; i++) for (const k of [0, 1]) expect(reach[i]![k]).toBeLessThan(reach[i - 1]![k]!);
    expect(b.objective('unheard').state).toBe('done');
  });

  it('a transmitter stops only when all of its lines are cut', () => {
    const b = start();
    remove(b);
    const wheel = (id: string) => b.arena.buildings.find((x) => x.tag === `mast:${id}`)!;
    finish(b, 'battery');
    wait(b, 0.2);
    expect(wheel('west').idle).toBe(false);
    finish(b, 'steam', 'reactor');
    wait(b, 0.2);
    expect([wheel('west').idle, wheel('north').idle, wheel('east').idle]).toEqual([true, true, false]);
    // One pylon is as good as the station.
    b.damageBuilding(b.arena.buildings.find((x) => x.kind === 'pylon' && x.tag === 'line:yard')!, 1e5);
    finish(b, 'fuel');
    wait(b, 0.2);
    expect(wheel('east').idle).toBe(true);
  });

  it('the crater can be held, and three attacks come', () => {
    const b = toTheCrater();
    let most = 0;
    wait(b, 420, () => {
      most = Math.max(most, b.hostiles('relief').length);
      if (b.time % 20 < 0.5) remove(b, 'relief');
    });
    expect(most).toBeGreaterThan(6);
    expect(b.objective('ear').state).toBe('done');
    expect(stage(b).text).toContain('extraction');
  });

  it('bringing down the masts ends the attacks', () => {
    const b = toTheCrater();
    b.arena.buildings.filter((x) => x.kind === 'transmitter').forEach((x) => b.damageBuilding(x, 1e5));
    wait(b, 6);
    expect(b.objective('ear').state).toBe('failed');
    expect(stage(b).text).toContain('extraction');
  });
});
