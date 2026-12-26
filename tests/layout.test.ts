import { afterEach, expect, it, vi } from 'vitest';
import { InputManager } from '../src/input/InputManager';
import { Btn } from '../src/input/gamepad';
import { GROUP_ORDER, groupLabel, setPad, setRightBumper } from '../src/input/layout';
import { newSave, parseSave } from '../src/sim/campaign';
import { CHASSIS_IDS } from '../src/sim/chassis';
import { defaultLoadout, playerLoadout } from '../src/sim/loadout';
import { assign, defaultSets, place, unused } from '../src/sim/sets';
import { NO_INPUT } from '../src/sim/battle';
import { pointed, spoke } from '../src/ui/wheel';
import { parseSettings } from '../src/ui/settings';
import { t } from '../src/i18n';
import { missionBattle, run } from './helpers';

afterEach(() => {
  setRightBumper(false);
  setPad(0);
  vi.unstubAllGlobals();
});

function controller(count = 17) {
  const down = new Set<number>();
  vi.stubGlobal('navigator', { getGamepads: () => [{ index: 0, connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: count }, (_, i) => ({ pressed: down.has(i), value: 0 })) }] });
  const input = new InputManager({ addEventListener() {} } as unknown as Window);
  input.poll(0);
  return { down, input };
}

it('all four buttons fire from other buttons', () => {
  const { down, input } = controller();
  [Btn.RT, Btn.LT, Btn.LB, Btn.B].forEach((b, group) => {
    down.clear();
    down.add(b);
    const { fire, flush } = input.poll(10).player;
    expect(fire.map(Number)).toEqual([0, 1, 2, 3].map((g) => Number(g === group)));
    expect(flush).toBe(false);
  });
  down.clear();
  down.add(Btn.RB);
  expect(input.poll(20).player.fire).toEqual([0, 0, 0, 0]);
  expect(([1, 2, 3, 4] as const).map(groupLabel)).toEqual(['RT', 'LT', 'LB', 'B']);
});

it('D-pad left gives an order on a tap and coolant while held', () => {
  const { down, input } = controller();
  down.add(Btn.Left);
  expect(input.poll(100).player.flush).toBe(false);
  down.clear();
  const tap = input.poll(200);
  expect(tap.tapped.has(Btn.Left)).toBe(true);
  expect(tap.player.flush).toBe(false);
  down.add(Btn.Left);
  input.poll(300);
  expect(input.poll(800).player.flush).toBe(true);
  expect(input.poll(900).player.flush).toBe(true);
  down.clear();
  const end = input.poll(1000);
  expect(end.player.flush).toBe(false);
  expect(end.tapped.has(Btn.Left)).toBe(false);
});

it.each([[true, Btn.RB, Btn.Y], [false, Btn.Y, Btn.RB]])('the weapon wheel, right bumper %s', (works, button, other) => {
  setRightBumper(works);
  const { down, input } = controller();
  down.add(button);
  expect(input.poll(100).wheel).toBe(false);
  down.clear();
  expect(input.poll(200).tapped.has(button)).toBe(true);
  down.add(button);
  input.poll(300);
  const open = input.poll(600);
  expect([open.held.has(button), open.wheel]).toEqual([true, true]);
  expect(input.poll(900).wheel).toBe(true);
  down.clear();
  const end = input.poll(1000);
  expect([end.wheel, end.tapped.has(button)]).toEqual([false, false]);
  down.add(other);
  input.poll(1100);
  expect(input.poll(1700).wheel).toBe(false);
  expect(GROUP_ORDER.map(groupLabel)).toEqual(['LT', 'LB', 'RT', 'B']);
});

it('the stick points at the item that is drawn there', () => {
  for (let n = 1; n <= 8; n++) for (let i = 0; i < n; i++) expect(pointed(...spoke(i, n), n)).toBe(i);
});

const by = (l: ReturnType<typeof defaultLoadout>) => l.sets.map((s) => ([1, 2, 3, 4] as const).map((g) => (s[g] ? l.weapons[s[g]] : null)));

it('default sets: the longest reach on RT, guided missiles on B, nothing left out', () => {
  for (const id of CHASSIS_IDS) {
    const l = defaultLoadout(id);
    expect(unused(l.sets, l.weapons)).toEqual([]);
    expect(l.sets[0][1]).toBe(l.sets[1][1]);
  }
  expect(by(defaultLoadout('kondor'))).toEqual([['laserL', 'rockets6', 'laserM', 'guided10'], ['laserL', 'laserL', null, 'guided10']]);
  expect(by(defaultLoadout('kolos'))).toEqual([['plasma', 'cannonH', 'laserM', 'guided10'], ['plasma', 'cannonH', 'laserM', 'guided10']]);
  expect(by(defaultLoadout('sakal'))).toEqual([['laserL', 'gunH', 'rockets6', 'laserM'], ['laserL', 'laserM', null, null]]);
});

it('a weapon that takes a button swaps with the one there, a new one takes a free button', () => {
  const l = defaultLoadout('kondor');
  assign(l.sets[0], l.sets[0][3]!, 1);
  expect(by(l)[0]).toEqual(['laserM', 'rockets6', 'laserL', 'guided10']);
  const second = l.sets[1][2]!;
  assign(l.sets[0], second, 4);
  expect(by(l)[0]).toEqual(['laserM', 'rockets6', 'laserL', 'laserL']);
  expect(by(l)[1]![3]).toBe('guided10');
  l.weapons.x = 'cannonL';
  place(l.sets, 'x', 'cannonL');
  expect(l.sets[1][3]).toBe('x');
  l.weapons.y = 'cannonL';
  place(l.sets, 'y', 'cannonL');
  expect(unused(l.sets, l.weapons)).toEqual(['y']);
});

it('a save with weapon groups gets sets and keeps the rest', () => {
  const s = newSave();
  s.credits = 123;
  const old = s.loadouts.kondor as unknown as Record<string, unknown>;
  delete old.sets;
  Object.assign(old, { groups: { ra1: 5 }, chain: [1] });
  assign(s.loadouts.kolos.sets[0], s.loadouts.kolos.sets[0][4]!, 1);
  const kept = structuredClone(s.loadouts.kolos.sets);
  const read = parseSave(JSON.stringify(s));
  expect(read.credits).toBe(123);
  const kondor = playerLoadout('kondor');
  expect(read.loadouts.kondor).toEqual({ ...kondor, sets: defaultSets(kondor.weapons) });
  expect(read.loadouts.kolos.sets).toEqual(kept);
  expect(defaultSets({})).toEqual([{ 1: null, 2: null, 3: null, 4: null }, { 1: null, 2: null, 3: null, 4: null }]);
});

it('the Colossus gets its cannon into both sets, unless its sets were changed', () => {
  const s = newSave();
  const old = [{ 1: 'la1', 2: 'ra2', 3: 'la2', 4: 'lt1' }, { 1: 'la1', 2: 'ra1', 3: null, 4: 'lt1' }];
  s.loadouts.kolos.sets = structuredClone(old) as typeof s.loadouts.kolos.sets;
  expect(parseSave(JSON.stringify(s)).loadouts.kolos).toEqual(defaultLoadout('kolos'));
  s.loadouts.kolos.sets[0][3] = null;
  expect(parseSave(JSON.stringify(s)).loadouts.kolos.sets[0]).toEqual({ ...old[0], 3: null });
});

it('a button fires only its weapon of the present set', () => {
  const b = missionBattle('range', defaultLoadout('kondor'), 1);
  const fired = () => run(b, { ...NO_INPUT, fire: [false, true, false, false] }, 0.1).flatMap((e) => (e.type === 'fire' && e.unit === b.player ? [e.spec.short] : []));
  expect(new Set(fired())).toEqual(new Set(['ROCKETS 6']));
  run(b, NO_INPUT, 1);
  b.switchSet();
  expect(fired()).toEqual(['LASER L']);
  expect(b.player.mounts.filter((m) => m.cooldown > 0).length).toBe(2);
});

it('a DualSense Edge has its own button names, and ordinary words stay', () => {
  setPad(1);
  expect(t('Press RT, LT, LB or B for {0}', 'X')).toBe('Press R2, L2, L1 or ○ for X');
  expect(['A', 'View', 'MENU', 'LB RB', 'X: select a target', 'Press A again to buy it', 'A / tap: skip', 'The battle waits. View or B closes the map', 'Hold View for the list'].map((s) => t(s)))
    .toEqual(['✕', 'Create', 'OPTIONS', 'L1 R1', '□: select a target', 'Press ✕ again to buy it', '✕ / tap: skip', 'The battle waits. Create or ○ closes the map', 'Hold Create for the list']);
  for (const s of ['A Colossus guards it.', 'View from above', 'D-PAD ↓', 'A STORM IS COMING', 'LASER L', 'R3 · MANUAL']) expect(t(s)).toBe(s);
  setPad(0);
  expect(t('Press RT, LT, LB or B for {0}', 'X')).toBe('Press RT, LT, LB or B for X');
});

it('the touchpad opens the map at once, only with a DualSense Edge', () => {
  const { down, input } = controller(18);
  down.add(Btn.Pad);
  expect(input.poll(10).held.has(Btn.View)).toBe(false);
  down.clear();
  input.poll(20);
  setPad(1);
  down.add(Btn.Pad);
  expect(input.poll(30).held.has(Btn.View)).toBe(true);
  expect(input.poll(40).held.has(Btn.View)).toBe(false);
});

it('the chosen controller is kept, a broken choice is not', () => {
  expect(parseSettings('{"pad":1}').pad).toBe(1);
  expect(parseSettings('{"pad":7}').pad).toBe(0);
  expect(parseSettings(null).pad).toBe(0);
});
