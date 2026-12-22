import { describe, expect, it } from 'vitest';
import { Arena } from '../src/sim/arena';
import { Battle, NO_INPUT } from '../src/sim/battle';
import type { SectionId } from '../src/sim/chassis';
import { defaultLoadout } from '../src/sim/loadout';
import { Terrain } from '../src/sim/terrain';
import { alive, centre, hitSection, muzzle, rayUnit, type Unit } from '../src/sim/unit';
import { distance2d } from '../src/sim/vec';
import { WEAPONS } from '../src/sim/weapons';
import { idle, run } from './helpers';

const start = (seed = 1) => new Battle({
  arena: new Arena(new Terrain('city', 1, [{ x: 0, z: 0, radius: 400, level: 4 }])), loadout: defaultLoadout('kolos'), start: { x: 0, z: 100 }, heading: 0, script: idle, enemyPower: 0.5, seed,
});
const lose = (b: Battle, u: Unit, ...ids: SectionId[]) => {
  for (const id of ids) (b as never as { damageUnit(...a: unknown[]): void }).damageUnit(u, id, 1e4, b.player, 'laserL');
};
const strike = (b: Battle, u: Unit) => (b as never as { impact(...a: unknown[]): void }).impact('laserL', WEAPONS.laserL, centre(u), b.player, u, null);

describe('a mech that is put out of action', () => {
  it('stands without its pilot, counts as beaten and stays on the map', () => {
    const b = start();
    const u = b.addMech(1, defaultLoadout('sakal'), { x: 0, z: 0 });
    lose(b, u, 'head');
    expect([alive(u), u.disabled, b.hostiles().length, b.record.kills]).toEqual([false, true, 0, 1]);
    const events = run(b, NO_INPUT, 60);
    expect(b.units).toContain(u);
    expect(events.some((e) => e.type === 'destroyed' || (e.type === 'fire' && e.unit === u))).toBe(false);
  });

  it('can be shot to pieces afterwards, which does not count again', () => {
    const b = start();
    const u = b.addMech(1, defaultLoadout('sakal'), { x: 0, z: 0 });
    lose(b, u, 'head');
    b.takeEvents();
    strike(b, u);
    expect([b.record.hits.laserL ?? 0, b.record.damage.laserL ?? 0]).toEqual([0, 0]);
    lose(b, u, 'ct');
    expect(b.takeEvents().filter((e) => e.type === 'destroyed').length).toBe(1);
    expect([u.disabled, b.record.kills]).toEqual([false, 1]);
    run(b, NO_INPUT, 46);
    expect(b.units).not.toContain(u);
  });

  it('is in the way of shots and of other machines', () => {
    const b = start();
    const u = b.addMech(1, defaultLoadout('kolos'), { x: 0, z: 0 });
    const behind = b.addMech(1, defaultLoadout('kolos'), { x: 0, z: -40 }, { sight: 0 });
    lose(b, u, 'head');
    const from = { x: 0, y: centre(u).y, z: 60 };
    const hit = (b as never as { trace(...a: unknown[]): { unit: Unit } | null }).trace(from, { x: 0, y: 0, z: -1 }, 300, b.player);
    expect(hit?.unit).toBe(u);
    expect(alive(behind)).toBe(true);
    const at = { ...u.mech };
    Object.assign(b.player.mech, { x: u.mech.x + 1, z: u.mech.z });
    run(b, NO_INPUT, 1);
    expect(distance2d(b.player.mech, u.mech)).toBeGreaterThan(5.5);
    expect(distance2d(u.mech, at)).toBe(0);
  });

  it('lies on the ground without legs and goes on shooting', () => {
    const b = start();
    const u = b.addMech(1, defaultLoadout('kolos'), { x: 0, z: 0 });
    const [high, gun] = [centre(u).y, muzzle(u, u.mounts[0]!).y];
    lose(b, u, 'll');
    expect(u.fallen).toBe(null);
    lose(b, u, 'rl');
    expect([alive(u), b.record.kills]).toEqual([true, 0]);
    const at = { ...u.mech };
    const events = run(b, NO_INPUT, 15);
    expect(events.some((e) => e.type === 'fire' && e.unit === u)).toBe(true);
    expect(distance2d(u.mech, at)).toBeLessThan(0.01);
    expect(centre(u).y).toBeLessThan(high - 3);
    expect(muzzle(u, u.mounts[0]!).y).toBeLessThan(gun - 3);
    // It is hit where it lies, and nowhere above; its legs cannot be hit any more.
    const ray = (y: number) => rayUnit({ x: u.mech.x, y: u.mech.y + y, z: u.mech.z + 50 }, { x: 0, y: 0, z: -1 }, 100, u);
    expect([ray(3) !== null, ray(u.chassis.height * 0.8)]).toEqual([true, null]);
    for (let y = 0; y < 7; y += 0.5) expect(['ll', 'rl']).not.toContain(hitSection(u, { x: u.mech.x, y: u.mech.y + y, z: u.mech.z }, () => 0.9));
    lose(b, u, 'head');
    expect([alive(u), u.disabled, b.record.kills]).toEqual([false, true, 1]);
  });

  it('gives up without weapons, or when it is left behind', () => {
    for (const [sight, armed, seconds] of [[420, false, 4], [0, true, 21]] as const) {
      const b = start();
      const u = b.addMech(1, defaultLoadout('sakal'), { x: 0, z: 0 }, { sight });
      if (!armed) lose(b, u, 'lt', 'rt');
      lose(b, u, 'll', 'rl');
      expect(alive(u)).toBe(true);
      const events = run(b, NO_INPUT, seconds);
      expect(events.filter((e) => e.type === 'disabled')).toMatchObject([{ cause: 'surrender' }]);
      expect([b.hostiles().length, b.record.kills]).toEqual([0, 1]);
    }
  });

  it('does not jump at anybody without legs', () => {
    const b = start();
    const l = defaultLoadout('kolos');
    const u = b.addMech(1, l, { x: 0, z: 80 });
    lose(b, u, 'll', 'rl');
    u.lunge = 0.3;
    const at = { ...u.mech };
    run(b, NO_INPUT, 1);
    expect(distance2d(u.mech, at)).toBeLessThan(0.01);
  });

  it('a tower loses its guns with the head and falls with the base', () => {
    for (const kind of ['turret', 'flak'] as const) {
      const b = start();
      const u = b.addVehicle(1, kind, { x: 0, z: 0 });
      const at = (y: number) => hitSection(u, { x: u.mech.x, y: u.mech.y + y, z: u.mech.z }, () => 0.9);
      expect([at(u.chassis.hip - 0.5), at(u.chassis.hip + 0.5)]).toEqual(['ct', 'head']);
      expect(run(b, NO_INPUT, 8).some((e) => e.type === 'fire' && e.unit === u)).toBe(true);
      lose(b, u, 'head');
      expect(b.takeEvents()).toContainEqual(expect.objectContaining({ type: 'disabled', cause: 'guns' }));
      expect([alive(u), u.disabled, b.hostiles().length, b.record.kills, at(u.chassis.hip + 0.5)]).toEqual([false, true, 0, 1, 'ct']);
      expect(run(b, NO_INPUT, 50).some((e) => e.type === 'fire' && e.unit === u)).toBe(false);
      expect(b.units).toContain(u);
      lose(b, u, 'ct');
      expect([u.disabled, b.record.kills]).toEqual([false, 1]);

      const other = b.addVehicle(1, kind, { x: 40, z: 0 });
      lose(b, other, 'ct');
      expect([alive(other), other.disabled, b.record.kills]).toEqual([false, false, 2]);
    }
  });

  it('keeps only the latest abandoned machines', () => {
    const b = start();
    const all = Array.from({ length: 8 }, (_, i) => b.addMech(1, defaultLoadout('rys'), { x: i * 25 - 90, z: -100 }, { sight: 0 }));
    for (const u of [...all].reverse()) {
      lose(b, u, 'head');
      run(b, NO_INPUT, 1);
    }
    expect(b.units.filter((u) => u.disabled).length).toBe(8);
    run(b, NO_INPUT, 45);
    expect(b.units.filter((u) => u.disabled).map((u) => u.id)).toEqual(all.slice(0, 6).map((u) => u.id));
  });

  it('ends the mission when it is the mech of the player', () => {
    for (const ids of [['head'], ['ll', 'rl']] as SectionId[][]) {
      const b = start();
      lose(b, b.player, ...ids);
      expect([b.phase, alive(b.player), b.player.disabled]).toEqual(['lost', false, false]);
    }
  });
});
