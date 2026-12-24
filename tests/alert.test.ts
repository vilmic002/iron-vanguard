import { describe, expect, it } from 'vitest';
import { ALERT } from '../src/sim/alert';
import { NO_INPUT, type Battle } from '../src/sim/battle';
import { defaultLoadout } from '../src/sim/loadout';
import { footfall } from '../src/sim/stealth';
import { alive, cloaked, type Unit } from '../src/sim/unit';
import { bearing, distance2d, wrapAngle } from '../src/sim/vec';
import { WEAPONS } from '../src/sim/weapons';
import { FLOOR, field, go } from './field';
import { run } from './helpers';

/** The player far away at the edge, out of sight of everybody. */
function guarded(chassis: 'lelek' | 'kondor' = 'kondor', z = 400): Battle {
  const b = field([], { loadout: defaultLoadout(chassis), start: { x: 0, z } });
  b.guarded = true;
  return b;
}
const guard = (b: Battle, x: number, z: number, kind: 'mech' | 'turret' | 'tank' = 'mech', heading = 0): Unit => {
  const u = kind === 'mech' ? b.addMech(1, defaultLoadout('sakal'), { x, z }, { sight: 250 }) : b.addVehicle(1, kind, { x, z }, { sight: 250 });
  Object.assign(u.mech, { heading, torsoYaw: 0 });
  return u;
};
const facing = (u: Unit, to: { x: number; z: number }) => Math.abs(wrapAngle(bearing(u.mech, to) - u.mech.heading - u.mech.torsoYaw));

describe('guards and explosions', () => {
  it.each([14, 27, 50])('a friend that blows up %s m away startles a guard, which looks there, then searches where the shot came from', (away) => {
    const b = guarded();
    const u = guard(b, 0, 0);
    const truck = b.addVehicle(1, 'apc', { x: away, z: 0 }, { sight: 0 });
    run(b, NO_INPUT, 1);
    const start = { x: u.mech.x, z: u.mech.z };
    b.hurt(truck, 'ct', 999, b.player);
    expect(alive(truck)).toBe(false);
    run(b, NO_INPUT, 1.2);
    expect(facing(u, truck.mech)).toBeLessThan(0.7);
    let far = 0;
    let turned = 9;
    for (let i = 0; i < 120; i++) {
      run(b, NO_INPUT, 0.1);
      far = Math.max(far, distance2d(u.mech, start));
      turned = Math.min(turned, facing(u, b.player.mech));
    }
    expect(turned).toBeLessThan(0.6);
    expect(far).toBeGreaterThan(20);
    expect(b.alarms).toBe(0);
  });

  it('a witness warns the others, unless it is stopped before', () => {
    for (const stopped of [false, true]) {
      const b = guarded();
      const u = guard(b, 0, 0);
      const other = guard(b, 150, 0, 'mech', Math.PI);
      const truck = b.addVehicle(1, 'apc', { x: -40, z: 0 }, { sight: 0 });
      b.hurt(truck, 'ct', 999, b.player);
      run(b, NO_INPUT, 9);
      expect(other.ai!.shock).toBe(0);
      if (stopped) {
        Object.assign(other.ai!, { search: 0, notice: 0 });
        // Out of the sight of the other one, so that only the radio could tell
        Object.assign(other.mech, { x: 150, z: 0 });
        b.hurt(u, 'ct', 9999, b.player);
        other.ai!.shock = 0;
      }
      const heard = run(b, NO_INPUT, ALERT.word - 8).some((e) => e.type === 'warned' && e.unit === u);
      expect(heard).toBe(!stopped);
      if (!stopped) expect(other.ai!.shock).toBeGreaterThan(0);
    }
  });

  it('a wreck that nobody saw fall starts a search when it is found', () => {
    const b = guarded();
    const truck = b.addVehicle(1, 'apc', { x: 0, z: 0 }, { sight: 0 });
    b.hurt(truck, 'ct', 999, b.player);
    run(b, NO_INPUT, 1);
    const u = guard(b, 30, 30);
    run(b, NO_INPUT, 1);
    expect(u.ai!.shock).toBeGreaterThan(40);
    expect(truck.noted).toBe(true);
  });
});

describe('a hit gives a direction', () => {
  const hit = (b: Battle, u: Unit, weapon: 'laserL' | 'rifle') => {
    (b as unknown as { provoke(u: Unit, by: Unit, spec: unknown): void }).provoke(u, b.player, WEAPONS[weapon]);
  };
  it('a turret shoots back at once, and knows after the second hit from the same place', () => {
    const b = guarded('kondor', 300);
    const u = guard(b, 0, 0, 'turret', Math.PI);
    run(b, NO_INPUT, 1);
    expect(u.target).toBeNull();
    hit(b, u, 'laserL');
    const shots = run(b, NO_INPUT, 2.5).filter((e) => e.type === 'fire' && e.unit === u).length;
    expect(u.target).toBeNull();
    expect(shots).toBeGreaterThan(0);
    hit(b, u, 'laserL');
    expect(u.target).toBe(b.player);
  });

  it('whoever moves after the shot stays hidden', () => {
    const b = guarded('kondor', 300);
    const u = guard(b, 0, 0, 'turret', Math.PI);
    hit(b, u, 'laserL');
    run(b, NO_INPUT, 2);
    b.player.mech.x += 40;
    hit(b, u, 'laserL');
    expect(u.target).toBeNull();
  });

  it('a quiet weapon takes a third hit', () => {
    const b = guarded('lelek', 300);
    const u = guard(b, 0, 0, 'turret', Math.PI);
    for (const found of [false, false, true]) {
      hit(b, u, 'rifle');
      expect(u.target === b.player).toBe(found);
      run(b, NO_INPUT, 1);
    }
  });

  it('a mech that cannot shoot that far does not stand and take it', () => {
    const b = guarded('kondor', 390);
    const u = guard(b, 0, -330, 'mech', Math.PI);
    for (const m of u.mounts) m.spec = { ...m.spec, range: 200 };
    hit(b, u, 'laserL');
    expect(u.ai!.outranged).toBe(true);
    expect(u.ai!.word).toBe(ALERT.help);
    run(b, NO_INPUT, 5);
    expect(u.target).toBeNull();
  });
});

describe('cloak of an enemy', () => {
  it('hides it from the contacts and the lock, and a hit shows it for a moment', () => {
    const b = field([], { start: { x: 0, z: 200 } });
    const u = b.addMech(1, defaultLoadout('lelek'), { x: 0, z: 0 }, { sight: 0 });
    run(b, NO_INPUT, 0.5);
    b.setTarget(u);
    expect(b.contacts.live(u)).toBe(true);
    u.devices.cloak = { charge: 1, active: 30 };
    run(b, NO_INPUT, 0.6);
    expect(b.player.target).toBeNull();
    expect(b.contacts.live(u)).toBe(false);
    expect(b.aimed).toBeNull();
    (b as unknown as { provoke(u: Unit, by: Unit, spec: unknown): void }).provoke(u, b.player, WEAPONS.laserL);
    expect(cloaked(u)).toBe(false);
    run(b, NO_INPUT, 2.3);
    expect(cloaked(u)).toBe(true);
    // A scan sees through it.
    b.contacts.scanning = 5;
    run(b, NO_INPUT, 0.5);
    expect(b.contacts.live(u)).toBe(true);
  });
});

describe('steps', () => {
  it('slow walking is quiet without crouching', () => {
    const b = field();
    run(b, go(1), 5);
    const loud = footfall(b.player);
    run(b, go(0.35), 4);
    expect(footfall(b.player)).toBeLessThan(loud * 0.35);
    expect(b.player.mech.y).toBeCloseTo(FLOOR, 0);
  });
});
