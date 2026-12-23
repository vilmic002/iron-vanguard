import { describe, expect, it } from 'vitest';
import { Battle, NO_INPUT } from '../src/sim/battle';
import { cameraPose } from '../src/sim/camera';
import { defaultLoadout } from '../src/sim/loadout';
import { MISSIONS, createArena } from '../src/sim/missions';
import { variant } from '../src/sim/stages';
import { bearing, distance2d, type Vec3 } from '../src/sim/vec';
import { openCommand, pressCommand } from '../src/ui/command';
import { Btn } from '../src/input/gamepad';
import { DT, idle, run } from './helpers';

/** The headquarters in the forest, 150 m before the player, who has one mech with him */
function base() {
  const b = new Battle({ arena: createArena(MISSIONS.timber), loadout: defaultLoadout('sakal'), start: MISSIONS.timber.start, heading: 0, script: idle, enemyPower: 0.4, seed: 3 });
  const house = b.arena.buildings.find((x) => x.tag === 'hq' && x.kind === 'comms')!;
  const spot = [150, 120, 180].flatMap((r) => Array.from({ length: 24 }, (_, i) => ({ x: house.x + Math.sin(i * 0.26) * r, z: house.z + Math.cos(i * 0.26) * r })))
    .find((p) => !b.arena.obstacle(p.x, p.z, b.arena.footing(p.x, p.z), 12) && b.arena.clear({ ...p, y: b.arena.footing(p.x, p.z) + 10 }, { x: house.x, y: house.y + house.h * 0.8, z: house.z + (p.z > house.z ? house.d : -house.d) }))!;
  Object.assign(b.player.mech, { ...spot, y: b.arena.footing(spot.x, spot.z) });
  const mate = b.addMech(0, variant('kondor'), { x: spot.x + 25, z: spot.z }, { skill: 0.5, name: 'ONE' });
  mate.ai!.leader = b.player;
  return { b, house, mate };
}
function look(b: Battle, at: Vec3) {
  const { mech, chassis } = b.player;
  mech.heading = bearing(mech, at);
  mech.torsoYaw = 0;
  const eye = cameraPose(mech, chassis, 'cockpit', b.arena);
  mech.torsoPitch = Math.atan2(at.y - eye.y, distance2d(at, eye));
  b.step(NO_INPUT, DT);
}
const roof = (h: Vec3 & { h: number }) => ({ x: h.x, y: h.y + h.h * 0.8, z: h.z });

describe('marked buildings', () => {
  it('holding X marks the building in the reticle, and the same again takes the mark away', () => {
    const { b, house } = base();
    look(b, roof(house));
    b.selectAimed();
    expect(b.structure).toBe(house);
    expect(b.player.target).toBeNull();
    b.selectAimed();
    expect(b.structure).toBeNull();
  });

  it('an enemy in front of it comes first', () => {
    const { b, house } = base();
    const { mech } = b.player;
    const foe = b.addVehicle(1, 'tank', { x: mech.x + (house.x - mech.x) * 0.4, z: mech.z + (house.z - mech.z) * 0.4 }, { sight: 0 });
    look(b, { x: foe.mech.x, y: foe.mech.y + 2, z: foe.mech.z });
    b.selectAimed();
    expect(b.player.target).toBe(foe);
    expect(b.structure).toBeNull();
  });

  it('the view from above opens over it, one press sends the others, and they bring it down', () => {
    const { b, house, mate } = base();
    look(b, roof(house));
    b.selectAimed();
    const v = openCommand(b)!;
    expect([v.x, v.z]).toEqual([house.x, house.z]);
    expect(pressCommand(v, b, new Set([Btn.A]), new Set())).toBe('ok');
    expect(b.lance.steps(mate)[0]).toMatchObject({ kind: 'attack', building: house });
    for (let i = 0; i < 90 && !house.dead; i++) run(b, NO_INPUT, 1);
    expect(house.dead).toBe(true);
    run(b, NO_INPUT, 0.5);
    expect(b.structure).toBeNull();
    expect(b.lance.doing(mate)).toBe('guard');
  });
});

it('the reticle knows friends, but an enemy behind them counts more', () => {
  const { b, house, mate } = base();
  const { mech } = b.player;
  const between = (k: number) => ({ x: mech.x + (house.x - mech.x) * k, z: mech.z + (house.z - mech.z) * k });
  Object.assign(mate.mech, { ...between(0.3), y: b.arena.footing(between(0.3).x, between(0.3).z) });
  const chest = { x: mate.mech.x, y: mate.mech.y + 5, z: mate.mech.z };
  look(b, chest);
  expect([b.aimed, b.aimedFriend]).toEqual([null, mate]);
  // Shots pass through one's own side, so red wins.
  const foe = b.addMech(1, variant('kolos'), between(0.45), { sight: 0 });
  look(b, { x: foe.mech.x, y: foe.mech.y + 9, z: foe.mech.z });
  expect([b.aimed, b.aimedFriend]).toEqual([foe, null]);
});
