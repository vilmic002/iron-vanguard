import { describe, expect, it } from 'vitest';
import type { BuildingSpec } from '../src/sim/arena';
import { NO_INPUT, type Battle, type PlayerInput } from '../src/sim/battle';
import type { ChassisId } from '../src/sim/chassis';
import { defaultLoadout } from '../src/sim/loadout';
import type { Works } from '../src/sim/works';
import { FLOOR, field, go, shoot, texts } from './field';
import { run } from './helpers';

const WALL: BuildingSpec[] = [{ kind: 'rampart', x: 0, z: -40 }];
const on = (id: ChassisId, buildings: BuildingSpec[] = [], shape?: Works['shape'], jets = 0) => field(buildings, { loadout: { ...defaultLoadout(id), jets }, ...(shape && { shape }) });
const jump: PlayerInput = { ...NO_INPUT, controls: { ...NO_INPUT.controls, jets: true } };
const running = (input: PlayerInput): PlayerInput => ({ ...input, controls: { ...input.controls, throttle: 1 } });

/** Press for a moment and measure the flight. */
function leap(b: Battle, input: PlayerInput, hold = 0.1): { high: number; far: number } {
  const from = { ...b.player.mech };
  let [high, time] = [0, 0];
  run(b, input, hold);
  for (; b.player.mech.airborne && time < 12; time += 1 / 60) {
    b.step({ ...input, controls: { ...input.controls, jets: false } }, 1 / 60);
    high = Math.max(high, b.player.mech.y - from.y);
  }
  return { high, far: Math.hypot(b.player.mech.x - from.x, b.player.mech.z - from.z) };
}

describe('jumping', () => {
  it.each([['lelek', 7, 50], ['rys', 5.5, 45]] as const)('%s jumps %s m high and at most about %s m far', (id, high, far) => {
    const b = on(id);
    expect(leap(b, jump).high).toBeCloseTo(high, 0);
    run(b, go(1), 5);
    const run1 = leap(b, running(jump));
    expect(run1.far).toBeGreaterThan(far * 0.8);
    expect(run1.far).toBeLessThan(far * 1.12);
  });

  it('heavier mechs keep to their jets', () => {
    for (const id of ['sakal', 'kondor', 'kolos'] as const) {
      const b = on(id);
      run(b, jump, 0.3);
      expect(b.player.mech.airborne).toBe(false);
    }
  });

  it('a short press burns no fuel, a longer one lights the jets', () => {
    const b = on('rys', [], undefined, 3);
    run(b, jump, 0.2);
    expect(b.player.mech.fuel).toBe(1);
    const short = leap(on('rys', [], undefined, 3), jump, 0.2).high;
    expect(leap(on('rys', [], undefined, 3), jump, 1.4).high).toBeGreaterThan(short + 4);
  });

  it('holding the button does not make it hop for ever', () => {
    const b = on('lelek');
    run(b, jump, 2.4);
    expect(b.player.mech.airborne).toBe(false);
    run(b, jump, 1);
    expect(b.player.mech.airborne).toBe(false);
  });

  it('landing on somebody hurts more from higher up, jump or not', () => {
    const drop = (id: ChassisId, height: number) => {
      const b = on(id);
      const u = b.addMech(1, defaultLoadout('kolos'), { x: 0, z: -4 });
      Object.assign(u, { shutdown: true, heat: 1e6 });
      const sum = () => (['lt', 'rt'] as const).reduce((n, s) => n + u.sections[s]!.armor + u.sections[s]!.core, 0);
      u.mech.x = 0;
      const full = sum();
      Object.assign(b.player.mech, { airborne: true, y: FLOOR + height });
      run(b, NO_INPUT, 3);
      return full - sum();
    };
    const [low, high] = [drop('lelek', 7), drop('lelek', 14)];
    expect(low).toBeGreaterThan(15);
    expect(high).toBeGreaterThan(low * 1.4);
    expect(drop('rys', 7)).toBeCloseTo(low * (1 + 10 / 150), 0);
    expect(drop('lelek', 1)).toBe(0);
  });
});

describe('climbing', () => {
  const up = (id: ChassisId, seconds: number) => {
    const b = on(id, WALL);
    const said = texts(run(b, go(1), seconds));
    return { b, said };
  };
  it('the light ones walk up a wall without sneaking', () => {
    for (const id of ['lelek', 'rys'] as const) {
      const { b, said } = up(id, 7);
      expect(said).toContain('CLIMBING');
      expect(b.player.mech.z).toBeLessThan(-34);
    }
  });

  it('a medium one needs much longer and gets hot', () => {
    const { b } = up('sakal', 8);
    expect(b.player.mech.cling).not.toBeNull();
    expect(b.player.heat).toBeGreaterThan(5);
    run(b, go(1), 9);
    expect(b.player.mech.z).toBeLessThan(-34);
  });

  it('heavy ones do not climb at all', () => {
    for (const id of ['kondor', 'kolos'] as const) {
      const { b, said } = up(id, 12);
      expect(said).not.toContain('CLIMBING');
      expect(b.player.mech.y).toBeCloseTo(FLOOR, 0);
    }
  });

  it('only the light ones move along the wall', () => {
    const aside = (id: ChassisId) => {
      const { b } = up(id, 0);
      for (let i = 0; i < 100 && !b.player.mech.cling; i++) run(b, go(1), 0.1);
      run(b, go(1), 0.6);
      const { x } = b.player.mech;
      run(b, go(0, 1), 1.5);
      return b.player.mech.x - x;
    };
    expect(aside('lelek')).toBeGreaterThan(5);
    expect(aside('sakal')).toBeCloseTo(0, 1);
  });

  it('it swings over the edge without a leap in the picture', () => {
    const b = on('lelek', WALL);
    let last = { ...b.player.mech };
    for (let i = 0; i < 60 * 7; i++) {
      b.step(go(1), 1 / 60);
      const m = b.player.mech;
      expect(Math.hypot(m.x - last.x, m.y - last.y, m.z - last.z)).toBeLessThan(0.85);
      last = { ...m };
    }
  });

  it('A pushes it off the wall, without jets', () => {
    const { b } = up('lelek', 0);
    for (let i = 0; i < 100 && !b.player.mech.cling; i++) run(b, go(1), 0.1);
    run(b, go(1), 0.8);
    const { z } = b.player.mech;
    run(b, jump, 0.6);
    expect(b.player.mech.cling).toBeNull();
    expect(b.player.mech.z).toBeGreaterThan(z + 3);
  });

  it('a jump at a wall goes on as a climb', () => {
    const b = on('lelek', WALL, undefined);
    Object.assign(b.player.mech, { z: -32, y: FLOOR });
    run(b, running(jump), 0.1);
    run(b, go(1), 1.1);
    expect(b.player.mech.cling).not.toBeNull();
    expect(b.player.mech.y).toBeGreaterThan(FLOOR + 4);
  });

  it('arms that hold a wall do not shoot', () => {
    const { b } = up('lelek', 0);
    for (let i = 0; i < 100 && !b.player.mech.cling; i++) run(b, go(1), 0.1);
    run(b, { ...go(0.5), fire: [true, true, true, true, true] }, 0.4);
    expect(b.record.shots.rifle ?? 0).toBe(0);
    expect(b.record.shots.laserS ?? 0).toBeGreaterThan(0);
  });

  const cliff: Works['shape'] = (_x, z, h) => (z < -40 ? h + Math.min(24, (-40 - z) * 2.2) : h);
  it.each([['lelek', true], ['sakal', true], ['kondor', false], ['kolos', false]] as const)('%s gets up a slope that is too steep for walking: %s', (id, can) => {
    const b = on(id, [], cliff);
    b.player.mech.z = -32;
    let claws = false;
    for (let i = 0; i < 30; i++) {
      run(b, go(1), 0.6);
      claws ||= b.player.mech.claws;
    }
    expect(claws).toBe(can);
    expect(b.player.mech.y > FLOOR + 18).toBe(can);
  });
});

describe('the cable lifts by weight', () => {
  const at = (y: number) => ({ x: 0, y: FLOOR + y, z: -35 });
  const hang = (id: ChassisId) => {
    const b = on(id, [{ kind: 'rampart', x: 0, z: -40, tall: 2 }]);
    shoot(b, at(16));
    return b;
  };
  it.each(['lelek', 'rys', 'sakal', 'kondor'] as const)('%s is drawn to the place that was hit and hangs there', (id) => {
    const b = hang(id);
    expect(b.hook.work).toBe('out');
    let time = 0;
    for (; b.hook.work !== 'hang' && time < 12; time += 0.1) run(b, go(1), 0.1);
    expect(b.hook.work).toBe('hang');
    const { mech, chassis } = b.player;
    for (let i = 0; i < 40 && mech.y < FLOOR + 15.6 - chassis.hip * 1.35; i++) run(b, go(0.35), 0.1);
    expect(mech.y).toBeCloseTo(FLOOR + 16 - chassis.hip * 1.35, 0);
    run(b, NO_INPUT, 2);
    expect(mech.y).toBeCloseTo(FLOOR + 16 - chassis.hip * 1.35, 0);
    run(b, go(-1), 1);
    expect(mech.y).toBeLessThan(FLOOR + 15 - chassis.hip * 1.35);
    b.hook.use(b);
    run(b, NO_INPUT, 3);
    expect(mech.y).toBeCloseTo(FLOOR, 0);
    expect(mech.hang).toBeNull();
  });

  it('nothing lifts a Colossus', () => {
    const b = hang('kolos');
    expect(b.hook.work).toBeNull();
    run(b, NO_INPUT, 3);
    expect(b.player.mech.y).toBeCloseTo(FLOOR, 0);
  });

  it('a hit just below the edge takes the mech over it', () => {
    const b = on('kondor', WALL);
    shoot(b, at(14));
    for (let i = 0; i < 80 && b.player.mech.y < FLOOR + 16.9; i++) run(b, go(1), 0.1);
    run(b, NO_INPUT, 1);
    expect(b.player.mech.y).toBeCloseTo(FLOOR + 17, 0);
  });

  it('whoever has claws climbs on from the end of the cable', () => {
    const b = hang('lelek');
    run(b, go(1), 7);
    expect(b.player.mech.y).toBeGreaterThan(FLOOR + 30);
  });

  it('it hangs on rock as well', () => {
    const b = on('kondor', [], (_x, z, h) => (z < -40 ? h + Math.min(60, (-40 - z) * 5) : h));
    shoot(b, { x: 0, y: FLOOR + 30, z: -46 });
    run(b, go(1), 9);
    expect(b.hook.work).toBe('hang');
    expect(b.player.mech.y).toBeGreaterThan(FLOOR + 18);
    expect(b.player.mech.y).toBeLessThan(FLOOR + 26);
  });

  it('the heavier the mech, the better it drags a block', () => {
    const drag = (id: ChassisId) => {
      const b = on(id, [{ kind: 'block', x: 0, z: -50 }]);
      const [block] = b.arena.buildings;
      shoot(b, { x: 0, y: FLOOR + 5, z: -44 });
      run(b, NO_INPUT, 1);
      run(b, go(-1), 6);
      expect(b.hook.work).toBe('drag');
      return block!.z + 50;
    };
    const [light, heavy] = [drag('lelek'), drag('kolos')];
    expect(light).toBeGreaterThan(13);
    expect(heavy).toBeGreaterThan(light * 1.3);
  });
});
