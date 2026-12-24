import { awake, challenge } from '../src/sim/sparring';
import { describe, expect, it } from 'vitest';
import { NO_INPUT, type Battle } from '../src/sim/battle';
import type { ChassisId } from '../src/sim/chassis';
import { defaultLoadout } from '../src/sim/loadout';
import { footfall, radarContact, signature, visibility } from '../src/sim/stealth';
import { alive, centre } from '../src/sim/unit';
import { bearing, clamp, distance2d, wrapAngle, type Vec2 } from '../src/sim/vec';
import { DT, missionBattle, run } from './helpers';

const valley = (chassis: ChassisId, seed = 1) => missionBattle('valley', defaultLoadout(chassis), seed);

/** Walk from place to place, shoot lone guards with the first weapon group that is quiet, and report whether the alarm was raised on the way. */
function walk(b: Battle, way: readonly Vec2[], throttle: number, limit = 400, alarms = 0): boolean {
  let i = 0;
  while (i < way.length && b.time < limit && b.phase === 'fighting' && b.alarms <= alarms) {
    const m = b.player.mech;
    const to = way[i]!;
    if (distance2d(m, to) < 22) {
      i++;
      continue;
    }
    // Stop and shoot a guard that comes into view, before it is sure of anything.
    const eye = { x: m.x, y: m.y + 5, z: m.z };
    const prey = b.player.chassis.id === 'lelek' ? b.hostiles().find((u) => u.chassis.id === 'scout' && distance2d(m, u.mech) < 420 && b.arena.clear(eye, centre(u))) : undefined;
    if (prey) {
      const at = b.leadPoint(eye, prey, 1200);
      const yaw = wrapAngle(bearing(m, at) - m.heading - m.torsoYaw);
      const pitch = Math.atan2(at.y - m.y - 4.5, distance2d(m, at)) - m.torsoPitch;
      const aimed = Math.abs(yaw) < 0.01 && Math.abs(pitch) < 0.015;
      b.step({ ...NO_INPUT, controls: { ...NO_INPUT.controls, torsoYaw: clamp(-yaw * 6, -1, 1), torsoPitch: clamp(pitch * 6, -1, 1) }, fire: [aimed, false, false, false] }, DT);
      b.takeEvents();
      continue;
    }
    const course = b.arena.pathHeading('walk', m, to, b.time) ?? bearing(m, to);
    const off = wrapAngle(course - m.heading);
    b.step({ ...NO_INPUT, controls: { ...NO_INPUT.controls, turn: clamp(-off * 3, -1, 1), throttle: Math.abs(off) > 0.8 ? 0.2 : throttle } }, DT);
    b.takeEvents();
  }
  return i === way.length;
}

describe('stealth', () => {
  it('small, slow and quiet mechs are harder to notice', () => {
    const small = valley('lelek').player;
    const big = valley('kolos').player;
    small.mech.speed = big.mech.speed = 14;
    expect(signature(small)).toBeLessThan(signature(big) * 0.5);
    expect(footfall(small)).toBeLessThan(footfall(big) * 0.3);
    const loud = signature(small);
    small.silent = true;
    expect(signature(small)).toBeLessThan(loud * 0.7);
  });

  it('a guard sees ahead of itself, not behind it and not through a hill', () => {
    const b = valley('sakal');
    const { mech } = b.player;
    const guard = b.addVehicle(1, 'turret', { x: mech.x, z: mech.z - 110 }, { sight: 400 });
    guard.mech.heading = Math.PI;
    guard.mech.torsoYaw = 0;
    expect(visibility(guard, b.player, 400, b.arena)).toBeGreaterThan(0);
    guard.mech.heading = 0;
    expect(visibility(guard, b.player, 180, b.arena)).toBe(0);
    const far = b.units.find((u) => u.name === 'Command vehicle')!;
    far.mech.heading = Math.PI;
    expect(visibility(far, b.player, 9000, b.arena)).toBe(0);
  });

  it('running at low power is slow', () => {
    const b = valley('lelek');
    run(b, { ...NO_INPUT, controls: { ...NO_INPUT.controls, throttle: 1 } }, 3);
    const fast = b.player.mech.speed;
    b.toggleSilent();
    run(b, { ...NO_INPUT, controls: { ...NO_INPUT.controls, throttle: 1 } }, 3);
    expect(b.player.mech.speed).toBeLessThan(fast * 0.6);
  });
});

describe('Silent Valley', () => {
  it('a careful Nightjar reaches the ridge unnoticed, a Colossus in the middle does not', () => {
    const rows = [1, 2, 3, 4, 5, 6].map((seed) => {
      const b = valley('lelek', seed);
      const there = walk(b, [{ x: 600, z: 430 }, { x: 680, z: -140 }, { x: 430, z: -230 }], 0.5);
      const c = valley('kolos', seed);
      walk(c, [{ x: 0, z: 430 }, { x: -60, z: -180 }, { x: 0, z: -520 }], 1);
      return { seed, there, time: Math.round(b.time), quiet: b.alarms, state: b.watch.state, loud: c.alarms, lost: c.phase };
    });
    if (process.env.SHOW) process.stderr.write(rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
    expect(rows.filter((r) => r.there && r.quiet === 0).length).toBeGreaterThanOrEqual(3);
    expect(rows.every((r) => r.loud > 0 || r.lost === 'lost')).toBe(true);
  }, 60_000);

  it('the command vehicle can be shot from the ridge', () => {
    const b = valley('lelek');
    Object.assign(b.player.mech, { x: 430, z: -230, y: b.arena.terrain.height(430, -230) });
    const officer = b.hostiles('officer')[0]!;
    const { mech } = b.player;
    let time = 0;
    for (; time < 60 && alive(officer); time += DT) {
      const to = b.leadPoint({ x: mech.x, y: mech.y + 5, z: mech.z }, officer, 1200);
      mech.heading = bearing(mech, to);
      mech.torsoYaw = 0;
      mech.torsoPitch = Math.atan2(to.y - mech.y - 5, distance2d(mech, to));
      b.step({ ...NO_INPUT, fire: [b.arena.clear({ x: mech.x, y: mech.y + 5, z: mech.z }, centre(officer)), false, false, false] }, DT);
      b.takeEvents();
    }
    expect(alive(officer)).toBe(false);
    run(b, NO_INPUT, 0.1);
    expect(b.objective('kill').state).toBe('done');
  });

  it('can be played from the start to the extraction point', () => {
    const rows = [1, 2, 3, 4].map((seed) => {
      const b = valley('lelek', seed);
      walk(b, [{ x: 600, z: 430 }, { x: 680, z: -140 }, { x: 430, z: -230 }], 0.5, 400, 9);
      const officer = b.hostiles('officer')[0]!;
      const m = b.player.mech;
      const until = b.time + 90;
      while (alive(officer) && b.time < until && b.phase === 'fighting') {
        const eye = { x: m.x, y: m.y + 5, z: m.z };
        const at = b.leadPoint(eye, officer, 1200);
        const yaw = wrapAngle(bearing(m, at) - m.heading - m.torsoYaw);
        const pitch = Math.atan2(at.y - m.y - 4.5, distance2d(m, at)) - m.torsoPitch;
        const aimed = Math.abs(yaw) < 0.006 && Math.abs(pitch) < 0.01 && b.arena.clear(eye, centre(officer));
        const turn = Math.abs(yaw) > 1 ? clamp(-yaw, -1, 1) : 0;
        b.step({ ...NO_INPUT, controls: { ...NO_INPUT.controls, turn, torsoYaw: clamp(-yaw * 6, -1, 1), torsoPitch: clamp(pitch * 6, -1, 1) }, fire: [aimed, false, false, false] }, DT);
        b.takeEvents();
      }
      const killed = !alive(officer);
      walk(b, [{ x: 680, z: -140 }, { x: 600, z: 430 }, { x: 0, z: 900 }, { x: -560, z: 430 }, { x: -860, z: 640 }], 1, 900, 9);
      return { seed, killed, phase: b.phase, time: Math.round(b.time), alarms: b.alarms, taken: Math.round(b.record.damageTaken) };
    });
    if (process.env.SHOW) process.stderr.write(rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
    expect(rows.filter((r) => r.phase === 'won').length).toBeGreaterThanOrEqual(2);
  }, 60_000);

  it('a cloaked Nightjar can sneak to the bunker, copy the data and get away', () => {
    const rows = [1, 2, 3, 4, 5, 6].map((seed) => {
      const b = valley('lelek', seed);
      const { player } = b;
      const m = player.mech;
      const way = [{ x: -560, z: 430 }, { x: -490, z: 30 }, { x: -600, z: -240 }, { x: -300, z: -480 }, { x: -72, z: -602 }, { x: -300, z: -480 }];
      const patrol = b.hostiles().find((u) => u.ai?.patrol?.[0]?.x === -590)!;
      let i = 0;
      while (i < way.length && b.time < 500 && b.phase === 'fighting') {
        const to = way[i]!;
        // The valley is narrow, so the patrol on its road is let past where there is room beside it.
        const passing = i === 1 && distance2d(m, to) < 14 && alive(patrol) && patrol.mech.z < 130;
        const copying = i === 4 && b.objective('data').state === 'active' && distance2d(m, to) < 14;
        if (distance2d(m, to) < 14 && !copying && !passing) i++;
        // Cloak only while somebody could see the mech without it.
        const cloak = player.devices.cloak!;
        const { active } = cloak;
        cloak.active = 0;
        const danger = b.hostiles().some((u) => u.ai && visibility(u, player, u.ai.sight * 1.15, b.arena) > 0) || b.radars.some((r) => radarContact(r, player, b.arena));
        cloak.active = active;
        if (danger !== active > 0) b.activate();
        const near = b.hostiles().some((u) => distance2d(u.mech, m) < 260);
        if (near !== player.silent) b.toggleSilent();
        // Wait under cover for the battery before the last stretch.
        const wait = !danger && cloak.charge < 0.98 && i === 4;
        const course = b.arena.pathHeading('sneak', m, to, b.time) ?? bearing(m, to);
        const off = wrapAngle(course - m.heading);
        b.step({ ...NO_INPUT, controls: { ...NO_INPUT.controls, turn: clamp(-off * 3, -1, 1), throttle: copying || wait || passing ? 0 : Math.abs(off) > 0.8 ? 0.2 : 1 } }, DT);
        b.takeEvents();
      }
      return { seed, leg: i, data: b.objective('data').state, time: Math.round(b.time), alarms: b.alarms, state: b.watch.state, taken: Math.round(b.record.damageTaken), x: Math.round(m.x), z: Math.round(m.z) };
    });
    if (process.env.SHOW) process.stderr.write(rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
    expect(rows.filter((r) => r.data === 'done' && r.alarms === 0).length).toBeGreaterThanOrEqual(3);
  }, 60_000);

  it('ends at the extraction point', () => {
    const b = valley('lelek');
    b.hostiles('officer')[0]!.deadFor = 0;
    run(b, NO_INPUT, 0.1);
    Object.assign(b.player.mech, { x: -860, z: 640, y: b.arena.terrain.height(-860, 640) });
    run(b, NO_INPUT, 0.1);
    expect(b.phase).toBe('won');
    expect(b.objective('ghost').state).toBe('done');
  });

  it('an alarm brings reinforcements and ends when nobody finds anything', () => {
    const b = valley('lelek');
    const before = b.hostiles().length;
    b.alarm = 35;
    b.alarms = 1;
    run(b, NO_INPUT, 0.1);
    expect(b.hostiles().length).toBe(before + 2);
    expect(b.objective('ghost').state).toBe('failed');
  });
});

describe('test range', () => {
  it('targets come back and nobody shoots of his own accord', () => {
    const b = missionBattle('range', defaultLoadout('kolos'), 1);
    const count = b.hostiles().length;
    run(b, NO_INPUT, 5);
    expect(b.record.damageTaken).toBe(0);
    expect(b.watched).toBe(false);
    for (const u of b.hostiles().slice(0, 5)) u.deadFor = 0;
    run(b, NO_INPUT, 4);
    expect(b.hostiles().length).toBe(count);
    expect(b.phase).toBe('fighting');
  });
  it('the selected target can be called to a fight and calmed down again', () => {
    const b = missionBattle('range', defaultLoadout('kolos'), 1);
    expect(challenge(b)).toBeNull();
    const foe = b.hostiles().find((u) => u.chassis.id === 'sakal')!;
    b.setTarget(foe);
    expect(challenge(b)).toBe(true);
    run(b, NO_INPUT, 20);
    expect(b.record.damageTaken).toBeGreaterThan(0);
    expect(b.hostiles().filter((u) => u.target).length).toBe(1);
    b.setTarget(foe);
    expect(challenge(b)).toBe(false);
    run(b, NO_INPUT, 3);
    const { damageTaken } = b.record;
    run(b, NO_INPUT, 10);
    expect(b.record.damageTaken).toBe(damageTaken);
  });
  it('a fighter that was destroyed comes back fighting, the others come back calm', () => {
    const b = missionBattle('range', defaultLoadout('kolos'), 1);
    const [foe, other] = [b.hostiles().find((u) => u.chassis.id === 'sakal')!, b.hostiles().find((u) => u.chassis.id === 'kondor')!];
    b.setTarget(foe);
    challenge(b);
    foe.deadFor = other.deadFor = 0;
    run(b, NO_INPUT, 6);
    expect(b.hostiles().filter(awake).map((u) => u.chassis.id)).toEqual(['sakal']);
    expect(b.hostiles().filter(awake)[0]).not.toBe(foe);
    expect(b.hostiles().some((u) => u.chassis.id === 'kondor')).toBe(true);
  });
});
