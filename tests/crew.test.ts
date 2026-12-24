import { expect, it } from 'vitest';
import { NO_INPUT } from '../src/sim/battle';
import { labour } from '../src/sim/stages';
import { alive, centre } from '../src/sim/unit';
import { bearing, towards } from '../src/sim/vec';
import { FLOOR, field, texts } from './field';
import { run } from './helpers';

it('engineers run to the mech, and nobody of them stays behind once they are aboard', () => {
  const b = field();
  const crew = b.addCrew();
  expect(crew.squad.soldiers.every((p) => !p.inside)).toBe(true);
  run(b, NO_INPUT, 3);
  expect(crew.squad.soldiers.every((p) => p.inside)).toBe(true);
  b.addSite('a', 'CODES', { x: 30, z: -40 }, 3);
  b.orderNext();
  expect(crew.squad.soldiers.some((p) => p.inside)).toBe(false);
  for (let i = 0; i < 60 && !crew.aboard; i++) run(b, NO_INPUT, 1);
  expect(crew.aboard).toBe(true);
  run(b, NO_INPUT, 3);
  expect(crew.squad.soldiers.every((p) => p.inside)).toBe(true);
});

it('the mech does the work of its team as well, only slower', () => {
  const b = field();
  const crew = b.addCrew();
  const site = b.addSite('a', 'CODES', { x: 0, z: -20 }, 9);
  expect(b.crewFirst).toBe(true);
  let t = 0;
  for (; !site.done && t < 60; t += 0.1) labour(b, 0.1);
  expect(t).toBeGreaterThan(18);
  expect(t).toBeLessThan(22);
  expect(crew.aboard).toBe(true);
});

it('orders go to the tanks unless the engineers have work or are on foot', () => {
  const b = field();
  b.addCrew();
  expect(b.crewFirst).toBe(true);
  b.addVehicle(0, 'tank', { x: 40, z: 40 }).ai!.leader = b.player;
  expect(b.crewFirst).toBe(false);
  b.addSite('a', 'CODES', { x: 30, z: -40 }, 9);
  expect(b.crewFirst).toBe(true);
});

const scope = (off: number) => {
  const b = field();
  const u = b.addVehicle(1, 'turret', { x: 0, z: -300 });
  Object.assign(u, { shutdown: true, heat: 1e6 });
  b.setTarget(u);
  b.contacts.mark(u);
  b.precise = true;
  b.tracking = false;
  const { mech, chassis } = b.player;
  mech.torsoYaw = bearing(mech, u.mech) - mech.heading + (off * Math.PI) / 180;
  mech.torsoPitch = Math.asin(towards({ x: mech.x, y: mech.y + chassis.hip + chassis.eye.y, z: mech.z }, centre(u)).dir.y);
  run(b, NO_INPUT, 0.3);
  return { b, u };
};

it.each([[0, true], [2, true], [4, true], [15, false]])('switched on again %s° beside its target, the sniper mode follows it: %s', (off, follows) => {
  const { b, u } = scope(off);
  expect(b.followed).toBeNull();
  b.tracking = true;
  run(b, NO_INPUT, 1);
  expect(b.followed === u).toBe(follows);
  expect(b.aimed === u).toBe(follows);
});

it('the sniper mode takes hold again of somebody who was hidden for a moment', () => {
  const { b, u } = scope(1);
  b.tracking = true;
  run(b, NO_INPUT, 1);
  expect(b.followed).toBe(u);
  const { clear } = b.arena;
  b.arena.clear = () => false;
  run(b, NO_INPUT, 1);
  expect(b.followed).toBeNull();
  b.arena.clear = clear;
  run(b, NO_INPUT, 0.2);
  expect(b.followed).toBe(u);
});

it('the report lists what mines and bombs did', () => {
  const b = field();
  const u = b.addVehicle(1, 'tank', { x: 0, z: -90 });
  u.shutdown = true;
  u.heat = 1e6;
  b.callSupport('strike', { x: 0, z: -90 }, 0);
  run(b, NO_INPUT, 6);
  const [line] = b.weaponReport();
  expect(line).toMatchObject({ id: 'strike', shots: 8 });
  expect(line!.damage).toBeGreaterThan(20);
  expect(b.accuracy()).toContain('strike');
});

it('the wreck of a drone comes to rest', () => {
  const b = field();
  const u = b.addVehicle(1, 'heli', { x: 0, z: -90 });
  run(b, NO_INPUT, 1);
  b.hurt(u, 'ct', 999, b.player);
  expect(alive(u)).toBe(false);
  expect(u.crashed).toBeNull();
  const said = run(b, NO_INPUT, 5);
  expect(u.crashed).not.toBeNull();
  expect(u.mech.y).toBeCloseTo(FLOOR, 0);
  expect(said.filter((e) => e.type === 'thud')).toHaveLength(1);
  expect(texts(said)).toEqual([]);
});
