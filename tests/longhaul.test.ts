import { describe, expect, it } from 'vitest';
import { NO_INPUT, type Battle } from '../src/sim/battle';
import { defaultLoadout } from '../src/sim/loadout';
import { aboard, placeOn, rigOf } from '../src/sim/rigs';
import { alive } from '../src/sim/unit';
import { distance2d } from '../src/sim/vec';
import { DT, missionBattle } from './helpers';

const start = () => missionBattle('longhaul', defaultLoadout('kondor'), 1);
const wait = (b: Battle, seconds: number, each?: () => void) => {
  for (let i = 0; i < seconds * 60 && b.phase === 'fighting'; i++) {
    each?.();
    b.step(NO_INPUT, DT);
    b.takeEvents();
  }
};
const remove = (b: Battle, tag?: string) => {
  for (const u of b.hostiles(tag)) if (alive(u)) b.hurt(u, 'ct', 1e5, b.player);
  for (const s of b.infantry.of(1, tag)) for (const p of s.soldiers) p.down ??= 0;
};
const put = (b: Battle, x: number, z: number) => Object.assign(b.player.mech, { x, z, y: b.arena.footing(x, z), airborne: false, vy: 0 });
const stage = (b: Battle) => b.objectives.filter((o) => o.step).at(-1)!;
const rig = (b: Battle) => rigOf(b.arena, 'harvester');
const strike = (b: Battle, tag: string, n = 9) => b.arena.buildings.filter((x) => x.tag === tag && !x.dead).slice(0, n).forEach((x) => b.damageBuilding(x, x.hp));
/** Keep the player alive while he stands somewhere */
const safe = (b: Battle) => () => {
  for (const s of Object.values(b.player.sections)) Object.assign(s, { armor: s.maxArmor, core: s.maxCore });
};

describe('Long Haul', () => {
  it('carries whoever stands on its deck, also around a corner', () => {
    const b = start();
    remove(b);
    wait(b, 60);
    const r = rig(b);
    const at = placeOn(r, 0, 0);
    put(b, at.x, at.z);
    b.player.mech.y = r.y + 11;
    const [from, heading, faced] = [{ x: r.x, z: r.z }, r.heading, b.player.mech.heading];
    wait(b, 90);
    expect(distance2d(from, r)).toBeGreaterThan(200);
    expect(Math.abs(r.heading - heading)).toBeGreaterThan(0.1);
    expect(aboard(r, b.player.mech)).toBe(true);
    expect(distance2d(b.player.mech, r)).toBeLessThan(2);
    expect(b.player.mech.heading - faced).toBeCloseTo(r.heading - heading, 1);
    expect(distance2d(b.site('drive'), r)).toBeCloseTo(42, 0);
  });

  it('a mech can walk up the ramp while it moves', () => {
    const b = start();
    remove(b);
    wait(b, 5);
    const r = rig(b);
    const foot = placeOn(r, 0, 118);
    put(b, foot.x, foot.z);
    let high = 0;
    for (let i = 0; i < 60 * 40 && high < 10.5; i++) {
      b.player.mech.heading = r.heading;
      b.step({ ...NO_INPUT, controls: { ...NO_INPUT.controls, throttle: 1 } }, DT);
      b.takeEvents();
      high = b.player.mech.y - r.y;
    }
    expect(high).toBeGreaterThan(10.5);
    expect(aboard(r, b.player.mech)).toBe(true);
  });

  it('stops without its tracks, and slows down with each of them', () => {
    const b = start();
    remove(b);
    put(b, rig(b).x + 200, rig(b).z + 120);
    const go = () => {
      const from = { x: rig(b).x, z: rig(b).z };
      wait(b, 10);
      return distance2d(from, rig(b));
    };
    const whole = go();
    strike(b, 'track', 2);
    wait(b, 10);
    const half = go();
    expect(half).toBeLessThan(whole * 0.75);
    expect(half).toBeGreaterThan(5);
    strike(b, 'track');
    expect(go()).toBeLessThan(1);
    wait(b, 6);
    expect(stage(b).text).toContain('Take its fuel');
  });

  it('falls with the bridge, or stops before a bridge that is gone', () => {
    const early = start();
    remove(early);
    strike(early, 'pier', 1);
    expect(early.arena.buildings.filter((x) => x.tag === 'bridge' && !x.dead)).toEqual([]);
    wait(early, 560, safe(early));
    expect(rig(early).x).toBeLessThan(260);
    expect(rig(early).pitch).toBe(0);
    expect(early.objectives.find((o) => o.id === 'mine')!.state).toBe('done');

    const late = start();
    remove(late);
    Object.assign(late.site('charges'), { worked: 9, done: true });
    wait(late, 560, safe(late));
    expect(rig(late).pitch).toBeGreaterThan(0.2);
    expect(late.decided.harvester).toBe('scrap');
  }, 60_000);

  it('the mine falls when nobody stops it, and the choice is remembered', () => {
    const b = start();
    remove(b);
    wait(b, 1000, safe(b));
    expect(b.phase).toBe('lost');
    const won = start();
    remove(won);
    Object.assign(won.site('drive'), { worked: 10, done: true });
    put(won, rig(won).x + 200, rig(won).z);
    wait(won, 8, safe(won));
    expect(stage(won).text).toContain('Take its fuel');
    Object.assign(won.site('fuel'), { worked: 46, done: true });
    wait(won, 8, safe(won));
    expect(won.decided.harvester).toBe('fuel');
    put(won, 1090, 560);
    wait(won, 5, safe(won));
    expect(won.phase).toBe('won');
  }, 60_000);

  it('knows what was decided at the transmitters', () => {
    const b = missionBattle('longhaul', defaultLoadout('kondor'), 1, undefined, { masts: 'listening' });
    expect(b.contacts.list.length).toBeGreaterThan(10);
    const quiet = missionBattle('longhaul', defaultLoadout('kondor'), 1, undefined, { masts: 'down' });
    expect(quiet.contacts.list.length).toBe(0);
    wait(quiet, 170, safe(quiet));
    expect(quiet.hostiles('air')).toEqual([]);
    wait(b, 170, safe(b));
    expect(b.hostiles('air').length + b.record.kills).toBeGreaterThan(0);
  }, 60_000);
});
