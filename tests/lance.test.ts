import { describe, expect, it } from 'vitest';
import { Battle, NO_INPUT } from '../src/sim/battle';
import { defaultLoadout } from '../src/sim/loadout';
import { MISSIONS, createArena, type MissionId } from '../src/sim/missions';
import { variant } from '../src/sim/stages';
import { alive } from '../src/sim/unit';
import { bearing, distance2d, wrapAngle, type Vec2 } from '../src/sim/vec';
import { idle, run } from './helpers';

/** Three mechs beside the player on a map without anybody else */
function lance(id: MissionId = 'range', start: Vec2 = MISSIONS[id].start) {
  const b = new Battle({ arena: createArena(MISSIONS[id]), loadout: defaultLoadout('sakal'), start, heading: 0, script: idle, enemyPower: 0.4, seed: 3 });
  const units = (['rys', 'sakal', 'kondor'] as const).map((id, i) => {
    const u = b.addMech(0, variant(id), { x: start.x + (i - 1) * 30, z: start.z + 20 }, { skill: 0.5, name: ['ONE', 'TWO', 'THREE'][i]! });
    u.ai!.leader = b.player;
    return u;
  });
  return { b, units };
}
const off = (a: number, b: number) => Math.abs(wrapAngle(a - b));
/** An enemy that does nothing */
const dummy = (b: Battle, at: Vec2, kind: 'tank' | 'turret' = 'tank') => b.addVehicle(1, kind, at, { sight: 0 });

describe('orders to the lance', () => {
  it('groups: everybody, each mech, the vehicles', () => {
    const { b } = lance();
    expect(b.lance.groups(b).map((g) => g.name)).toEqual(['EVERYBODY', 'ONE', 'TWO', 'THREE']);
    b.addVehicle(0, 'tank', { x: 40, z: 600 });
    b.addVehicle(0, 'turret', { x: 90, z: 600 });
    expect(b.lance.groups(b).at(-1)).toMatchObject({ name: 'VEHICLES', units: { length: 1 } });
    b.lance.choose(b, -1);
    expect(b.lance.chosen(b)!.name).toBe('VEHICLES');
  });

  it('walk to a place together, form a line there and watch the direction', () => {
    const { b, units } = lance();
    expect(b.lance.give(b, units, 'move', { at: { x: 0, z: 300 }, face: Math.PI / 2 })).toBe(true);
    expect(units.map((u) => b.lance.doing(u))).toEqual(['move', 'move', 'move']);
    run(b, NO_INPUT, 12);
    // The fast one does not run ahead.
    expect(Math.max(...units.map((u) => u.mech.z)) - Math.min(...units.map((u) => u.mech.z))).toBeLessThan(75);
    run(b, NO_INPUT, 35);
    expect(units.map((u) => b.lance.doing(u))).toEqual(['hold', 'hold', 'hold']);
    for (const u of units) {
      expect(distance2d(u.mech, { x: 0, z: 300 })).toBeLessThan(45);
      expect(off(u.mech.heading, Math.PI / 2)).toBeLessThan(0.1);
    }
    for (const [i, u] of units.entries()) for (const v of units.slice(i + 1)) expect(distance2d(u.mech, v.mech)).toBeGreaterThan(14);
  });

  it('on a move nobody stops for an enemy, on a push they do and destroy it first', () => {
    for (const kind of ['move', 'push'] as const) {
      const { b, units } = lance();
      const foe = dummy(b, { x: 60, z: 330 });
      b.lance.give(b, units, kind, { at: { x: 0, z: 60 } });
      let passed: number | null = null;
      for (let i = 0; i < 90 && passed === null; i++) {
        run(b, NO_INPUT, 1);
        if (units.some((u) => u.mech.z < 250)) passed = i;
      }
      expect(passed).not.toBeNull();
      if (kind === 'push') expect(alive(foe)).toBe(false);
      run(b, NO_INPUT, 40);
      for (const u of units) expect(distance2d(u.mech, { x: 0, z: 60 })).toBeLessThan(60);
      expect(b.lance.doing(units[0]!)).toBe(kind === 'push' ? 'guard' : 'hold');
    }
  });

  it('attack from a chosen side: they go round the enemy first', () => {
    const { b, units } = lance();
    const foe = dummy(b, { x: 0, z: 200 }, 'turret');
    for (const s of Object.values(foe.sections)) s.core = s.maxCore = 1e5;
    // Strike towards the south, so that they come from behind.
    b.lance.give(b, [units[1]!], 'attack', { at: foe.mech, target: foe, face: Math.PI });
    let nearest = Infinity;
    for (let i = 0; i < 60 && b.lance.steps(units[1]!)[0]!.via.length; i++) {
      run(b, NO_INPUT, 1);
      nearest = Math.min(nearest, distance2d(units[1]!.mech, foe.mech));
    }
    expect(b.lance.steps(units[1]!)[0]!.via.length).toBe(0);
    expect(off(bearing(foe.mech, units[1]!.mech), 0)).toBeLessThan(0.6);
    expect(nearest).toBeGreaterThan(80);
    foe.deadFor = 0;
    run(b, NO_INPUT, 0.1);
    expect(b.lance.doing(units[1]!)).toBe('guard');
  });

  it('orders can be lined up, and a new one replaces them', () => {
    const { b, units: [, u] } = lance();
    b.lance.give(b, [u!], 'move', { at: { x: 0, z: 520 } });
    b.lance.give(b, [u!], 'push', { at: { x: 80, z: 460 } }, true);
    expect(b.lance.steps(u!).map((s) => s.kind)).toEqual(['move', 'push']);
    run(b, NO_INPUT, 40);
    expect(distance2d(u!.mech, { x: 80, z: 460 })).toBeLessThan(20);
    b.lance.give(b, [u!], 'move', { at: { x: 0, z: 520 } });
    expect(b.lance.steps(u!)).toHaveLength(1);
    b.lance.follow(b, [u!]);
    expect(b.lance.doing(u!)).toBe('follow');
    run(b, NO_INPUT, 30);
    expect(distance2d(u!.mech, b.player.mech)).toBeLessThan(45);
  });

  it('whoever holds its fire does not shoot until it is told to attack', () => {
    const { b, units } = lance();
    const foe = dummy(b, { x: 0, z: 480 });
    b.lance.hold(b, units);
    b.lance.hush(b, units);
    const shots = (s: number) => run(b, NO_INPUT, s).filter((e) => e.type === 'fire' && !e.unit.player).length;
    expect(shots(8)).toBe(0);
    b.lance.give(b, units, 'attack', { at: foe.mech, target: foe });
    expect(shots(12)).toBeGreaterThan(0);
  });

  it('a place without a way is refused, and the same words are said only once', () => {
    const { b, units } = lance();
    b.takeEvents();
    expect(b.lance.give(b, units, 'move', { at: { x: 99999, z: 0 } })).toBe(false);
    expect(b.takeEvents().map((e) => e.type)).toEqual(['denied']);
    b.lance.hold(b, units);
    b.lance.hold(b, units);
    expect(b.takeEvents().filter((e) => e.type === 'radio')).toHaveLength(1);
  });

  it('they find their way through the forest over long distances', () => {
    const { b, units } = lance('timber');
    expect(b.lance.give(b, units, 'move', { at: { x: -420, z: -110 } })).toBe(true);
    run(b, NO_INPUT, 110);
    for (const u of units) expect(distance2d(u.mech, { x: -420, z: -110 }), u.name).toBeLessThan(50);
  });
});
