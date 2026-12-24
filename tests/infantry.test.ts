import { describe, expect, it } from 'vitest';
import { ALERT } from '../src/sim/alert';
import { NO_INPUT, type Battle } from '../src/sim/battle';
import { standing } from '../src/sim/infantry';
import { defaultLoadout } from '../src/sim/loadout';
import { alive } from '../src/sim/unit';
import { distance2d, towards } from '../src/sim/vec';
import { FLOOR, field, go } from './field';
import { run } from './helpers';

const wall = { kind: 'blockA', x: 0, z: 0, w: 40, d: 4, h: 14 } as const;

describe('eyes', () => {
  const near = (b: Battle, d: number) => {
    b.guarded = true;
    return b.addSquad(1, { x: 0, z: b.player.mech.z - d });
  };
  it('people on foot notice a mech that runs past, not one that stands still or creeps far away', () => {
    const still = field();
    const s = near(still, 110);
    run(still, NO_INPUT, 12);
    expect(s.target).toBeNull();
    const runs = field([], { start: { x: 0, z: 260 } });
    const w = runs.addSquad(1, { x: 0, z: 40 });
    runs.guarded = true;
    let spotted = Infinity;
    for (let i = 0; i < 100 && spotted === Infinity; i++) {
      run(runs, go(1), 0.1);
      if (w.target) spotted = distance2d(w, runs.player.mech);
    }
    expect(spotted).toBeGreaterThan(60);
    expect(spotted).toBeLessThan(170);
  });

  it('a cloak and a wall hide it', () => {
    const b = field([], { loadout: defaultLoadout('lelek') });
    const s = near(b, 45);
    b.player.devices.cloak = { charge: 1, active: 18 };
    run(b, NO_INPUT, 6);
    expect(s.target).toBeNull();
    const c = field([{ ...wall, z: 40 }], { start: { x: 0, z: 70 } });
    const t = c.addSquad(1, { x: 0, z: 10 });
    c.guarded = true;
    run(c, NO_INPUT, 6);
    expect(t.target).toBeNull();
  });

  it('they tell the others by radio after a while', () => {
    const b = field();
    const s = near(b, 50);
    const guard = b.addVehicle(1, 'tank', { x: 60, z: -150 }, { sight: 60 });
    guard.mech.heading = 0;
    b.alarm = 0;
    let told = false;
    for (let i = 0; i < 40 && !told; i++) told = run(b, NO_INPUT, 1).some((e) => e.type === 'warned');
    expect(told).toBe(true);
    expect(b.time).toBeGreaterThan(ALERT.word);
    expect(guard.ai!.shock).toBeGreaterThan(0);
    expect(standing(s)).toBe(8);
  });
});

describe('teeth', () => {
  it('two of them take aim in plain view before they fire, and stepping aside avoids the rockets', () => {
    const b = field();
    b.addSquad(1, { x: 0, z: -90 });
    let aimed = -1;
    let fired = -1;
    for (let i = 0; i < 300 && fired < 0; i++) {
      if (run(b, NO_INPUT, 0.05).some((e) => e.type === 'aiming' && e.first)) aimed = b.time;
      if (b.projectiles.length) fired = b.time;
    }
    expect(b.projectiles.length).toBe(2);
    expect(fired - aimed).toBeGreaterThan(0.9);
    const before = b.record.damageTaken;
    run(b, NO_INPUT, 2);
    expect(b.record.damageTaken).toBeGreaterThan(before);
  });
});

describe('head', () => {
  it('under fire they run behind a wall that the enemy cannot see through', () => {
    const b = field([{ ...wall, x: 25, z: -70 }]);
    const s = b.addSquad(1, { x: 0, z: -60 });
    run(b, NO_INPUT, 1);
    b.infantry.hit(b, { x: s.x + 12, y: FLOOR, z: s.z + 12 }, { ...b.player.mounts[0]!.spec, blast: 1 }, b.player);
    expect(s.panic).toBeGreaterThan(3);
    s.panic = 9;
    run(b, NO_INPUT, 7);
    const eye = { x: 0, y: FLOOR + 9, z: 0 };
    const hidden = s.soldiers.filter((p) => !b.arena.clear(eye, { x: p.x, y: p.y + 1, z: p.z })).length;
    expect(hidden).toBeGreaterThan(4);
  });

  it('they keep away from a mech that walks up to them', () => {
    const b = field();
    const s = b.addSquad(1, { x: 0, z: -40 });
    run(b, go(0.35), 5);
    expect(distance2d(s, b.player.mech)).toBeGreaterThan(18);
  });
});

describe('flamethrower', () => {
  it('sweeps a squad away in about a second, also beside the middle of the jet, and stops at walls', () => {
    const b = field();
    const s = b.addSquad(1, { x: 0, z: -50 });
    const from = { x: 0, y: FLOOR + 7, z: 0 };
    const { dir } = towards(from, { x: s.x, y: FLOOR + 1, z: s.z });
    for (let i = 0; i < 8; i++) b.infantry.scorch(b, from, dir, 75, b.player);
    expect(standing(s)).toBeLessThanOrEqual(1);
    const c = field([{ ...wall, z: -30 }]);
    const t = c.addSquad(1, { x: 0, z: -50 });
    for (let i = 0; i < 8; i++) c.infantry.scorch(c, from, dir, 75, c.player);
    expect(standing(t)).toBe(8);
    expect(alive(c.player)).toBe(true);
  });
});
