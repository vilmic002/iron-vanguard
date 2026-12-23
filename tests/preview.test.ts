import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { expect, test } from 'vitest';
import { CHASSIS_IDS } from '../src/sim/chassis';
import { newSave, ownAll, parseSave } from '../src/sim/campaign';
import { defaultLoadout, mechStats, playerLoadout, problems, usedTons } from '../src/sim/loadout';

const script = readFileSync('scripts/preview-isolate.js', 'utf8');

/** What a page at this address sees as its storage; `real` is the storage shared by the whole origin. */
function storageAt(pathname: string, real: Record<string, string>): Storage {
  const shared = Object.create({
    getItem: (key: string) => real[key] ?? null,
    setItem: (key: string, value: string) => void (real[key] = shared[key] = value),
    removeItem: (key: string) => void (delete real[key], delete shared[key]),
  });
  Object.assign(shared, real);
  const window = { localStorage: shared };
  runInNewContext(script, { window, location: { pathname } });
  return window.localStorage;
}

test('a test version cannot see or change the saves of the published game or of another test version', () => {
  const real: Record<string, string> = { save: 'published' };
  const a = storageAt('/iron-vanguard/preview/a/', real);
  expect(a.getItem('save')).toBeNull();
  a.setItem('save', 'a');
  const b = storageAt('/iron-vanguard/preview/b/index.html', real);
  b.setItem('save', 'b');
  expect([a.getItem('save'), b.getItem('save'), b.length, b.key(0)]).toEqual(['a', 'b', 1, 'save']);
  b.clear();
  expect(real).toEqual({ save: 'published', '/iron-vanguard/preview/a/save': 'a' });
});

test('the published game keeps using its saves directly', () => {
  expect(storageAt('/iron-vanguard/', { save: 'published' }).getItem('save')).toBe('published');
});

test('a new game has every mech and the prepared Condor', () => {
  const save = parseSave(null);
  ownAll(save);
  expect([save.owned, save.current, save.bought]).toEqual([CHASSIS_IDS, 'kondor', ['rys', 'sakal']]);
  const l = save.loadouts.kondor;
  const { speed, cooling, hps, jetTime } = mechStats(l);
  expect([problems(l), usedTons(l), Math.round(speed * 3.6), Math.round((cooling / hps) * 100), jetTime.toFixed(1)]).toEqual([[], 69.5, 74, 27, '3.0']);
  expect(l.sets.map((s) => ([2, 3, 1, 4] as const).map((g) => l.weapons[s[g]!]))).toEqual([['gun', 'flame', 'gun', 'rockets6'], ['rockets6', 'rockets6', 'laserL', 'pulse']]);
  expect(parseSave(JSON.stringify(save))).toEqual(save);
});

test('a game in progress gets every mech and keeps its money, progress and loadouts', () => {
  const old = newSave();
  Object.assign(old, { credits: 123, completed: { canyon: 2 } });
  old.loadouts.sakal.armor = 5;
  // An untouched Condor that was never bought becomes the prepared one, a changed one stays.
  old.loadouts.kondor = { ...defaultLoadout('kondor'), paint: 2 };
  const save = parseSave(JSON.stringify(old));
  ownAll(save);
  expect(save).toEqual({ ...old, owned: CHASSIS_IDS, bought: ['rys', 'sakal'], current: 'kondor', loadouts: { ...old.loadouts, kondor: { ...playerLoadout('kondor'), paint: 2 } } });
  old.loadouts.kondor.armor = 9;
  const changed = parseSave(JSON.stringify(old));
  ownAll(changed);
  expect(changed.loadouts).toEqual(old.loadouts);
});

test('whoever has the Condor keeps the chosen mech and every loadout', () => {
  const old = newSave();
  old.owned = ['rys', 'sakal', 'kondor'];
  old.loadouts.kondor = defaultLoadout('kondor');
  const save = parseSave(JSON.stringify(old));
  ownAll(save);
  expect(save).toEqual({ ...old, owned: CHASSIS_IDS, bought: old.owned });
  save.current = 'kolos';
  const again = structuredClone(save);
  ownAll(again);
  expect(again).toEqual(save);
});
