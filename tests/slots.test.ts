import { expect, it } from 'vitest';
import { newSave, parseSave } from '../src/sim/campaign';
import { CHASSIS, CHASSIS_IDS } from '../src/sim/chassis';
import { defaultLoadout, install, playerLoadout, problems, roomAt, sameKit, usedTons, weaponsFor, type Loadout } from '../src/sim/loadout';
import { Battle, NO_INPUT } from '../src/sim/battle';
import { MISSIONS, createArena } from '../src/sim/missions';
import { assign, buttonOf, defaultSets, inside, unused } from '../src/sim/sets';
import { WEAPONS } from '../src/sim/weapons';
import { DT, idle } from './helpers';

const condor = (weapons: Loadout['weapons']): Loadout => {
  const l = { ...playerLoadout('kondor'), modules: [], tools: [], armor: 6, weapons };
  return { ...l, sets: defaultSets(weapons) };
};
const slot = (id: string) => CHASSIS.kondor.hardpoints.find((h) => h.id === id)!;
const battle = (l: Loadout) => new Battle({ arena: createArena(MISSIONS.arena), loadout: l, start: { x: 0, z: 0 }, heading: 0, script: idle, enemyPower: 1, seed: 1 });

it('a slot takes weapons until its cells are full', () => {
  let l = condor({ ra1: 'laserM' });
  expect(roomAt(slot('ra1'), l.weapons, 'ra1.2')).toBe(2);
  expect(weaponsFor(slot('ra1'), 2)).toContain('pulse');
  expect(weaponsFor(slot('ra1'), 2)).not.toContain('prism');
  l = install(l, 'ra1.2', 'pulse');
  expect(inside(l.weapons, 'ra1')).toEqual(['laserM', 'pulse']);
  expect(roomAt(slot('ra1'), l.weapons, 'ra1.3')).toBe(0);
  expect(roomAt(slot('ra1'), l.weapons, 'ra1.2')).toBe(2);
  expect(problems(l)).toEqual([]);
  expect(problems(condor({ ra1: 'pulse', 'ra1.2': 'pulse' }))).toContain('Invalid loadout');
  expect(problems(condor({ ra1: 'laserM', 'ra1.2': 'gun' }))).toContain('Invalid loadout');
  expect(problems(condor({ ra1: 'laserM', 'ra1.2': 'laserM', 'ra1.3': 'laserM' }))).toEqual([]);
});

it('weighs every weapon', () => {
  const one = condor({ ra1: 'laserM' });
  expect(usedTons(install(install(one, 'ra1.2', 'laserM'), 'ra1.3', 'laserS')) - usedTons(one)).toBe(WEAPONS.laserM.tons + WEAPONS.laserS.tons);
});

it('weapons of the same kind share a button, others have their own', () => {
  let l = condor({ ra1: 'laserM' });
  const button = buttonOf(l.sets[0], 'ra1');
  l = install(l, 'ra1.2', 'laserM');
  expect(unused(l.sets, l.weapons)).toEqual([]);
  expect(l.sets.flatMap((s) => Object.values(s)).filter(Boolean).every((p) => p === 'ra1')).toBe(true);
  l = install(l, 'ra1.3', 'flame');
  expect(buttonOf(l.sets[0], 'ra1')).toBe(button);
  expect(l.sets.some((s) => buttonOf(s, 'ra1.3'))).toBe(true);
  // The one in front goes; the rest moves up and keeps its buttons.
  l = install(l, 'ra1', null);
  expect(inside(l.weapons, 'ra1')).toEqual(['laserM', 'flame']);
  expect(buttonOf(l.sets[0], 'ra1')).toBe(button);
  expect(l.sets.some((s) => buttonOf(s, 'ra1.2'))).toBe(true);
  // A changed weapon hands its button on.
  l = install(l, 'ra1', 'laserS');
  expect(buttonOf(l.sets[0], 'ra1')).toBe(button);
});

it('one of two alike can be exchanged without taking the button from the other', () => {
  let l = condor({ ra1: 'laserM', 'ra1.2': 'laserM' });
  const button = buttonOf(l.sets[0], 'ra1')!;
  l = install(l, 'ra1', 'laserS');
  expect(l.weapons[l.sets[0][button]!]).toBe('laserM');
  expect(unused(l.sets, l.weapons)).toEqual([]);
});

it('removing everything leaves an empty slot as before', () => {
  let l = condor({ ra1: 'laserM', 'ra1.2': 'laserM', la1: 'laserL' });
  l = install(install(l, 'ra1.2', null), 'ra1', null);
  expect(l.weapons.ra1).toBeNull();
  expect(Object.keys(l.weapons)).not.toContain('ra1.2');
  expect(problems(l)).toEqual([]);
});

it('one pull fires all of the same kind, each from its own barrel, with the heat of all', () => {
  const shot = (weapons: Loadout['weapons']) => {
    const l = condor(weapons);
    l.sets = [{ 1: 'ra1', 2: null, 3: null, 4: null }, { 1: null, 2: null, 3: null, 4: null }];
    const b = battle(l);
    b.step({ ...NO_INPUT, fire: [true, false, false, false] }, DT);
    b.step(NO_INPUT, DT);
    const from = b.takeEvents().flatMap((e) => (e.type === 'fire' && e.unit === b.player ? [e.from] : []));
    return { from, heat: b.player.heat, shots: b.weaponReport()[0]?.shots, mounts: b.player.mounts.length };
  };
  const one = shot({ ra1: 'laserM' });
  const three = shot({ ra1: 'laserM', 'ra1.2': 'laserM', 'ra1.3': 'laserM' });
  const mixed = shot({ ra1: 'laserM', 'ra1.2': 'laserS', 'ra1.3': 'laserM' });
  expect([one.from.length, three.from.length, mixed.from.length]).toEqual([1, 3, 2]);
  expect([one.mounts, three.mounts, mixed.mounts]).toEqual([1, 1, 2]);
  expect(three.shots).toBe(3);
  expect(three.heat - 2 * WEAPONS.laserM.heat).toBeCloseTo(one.heat, 0);
  expect(new Set(three.from.map((p) => p.x.toFixed(2))).size).toBe(3);
});

it('saves from before stay as they were, full slots survive a save', () => {
  for (const id of CHASSIS_IDS) {
    expect(problems(defaultLoadout(id))).toEqual([]);
    expect(problems(playerLoadout(id))).toEqual([]);
  }
  const s = newSave();
  const old = structuredClone(s.loadouts);
  expect(parseSave(JSON.stringify(s)).loadouts).toEqual(old);
  const l = install(install(condor({ ra1: 'laserM', la1: 'laserL' }), 'ra1.2', 'laserM'), 'ra1.3', 'flame');
  assign(l.sets[0], 'ra1.3', 3);
  s.loadouts.kondor = structuredClone(l);
  const read = parseSave(JSON.stringify(s)).loadouts.kondor;
  expect(read).toEqual(l);
  expect(sameKit(read, l)).toBe(true);
  expect(sameKit(read, install(l, 'ra1.3', null))).toBe(false);
  s.loadouts.kondor.weapons['ra1.3'] = 'nonsense' as never;
  expect(parseSave(JSON.stringify(s)).loadouts.kondor).toEqual(playerLoadout('kondor'));
});
