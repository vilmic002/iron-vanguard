import { expect, it } from 'vitest';
import { newSave, parseSave } from '../src/sim/campaign';
import { defaultLoadout, playerLoadout } from '../src/sim/loadout';
import { MAX_PRESETS, NAME_LENGTH, freeName, fromPreset, presetNamed, presetsOf, storePreset, type Preset } from '../src/sim/presets';

it('keeps a copy that later changes do not touch', () => {
  const list: Preset[] = [];
  const l = playerLoadout('kondor');
  expect(storePreset(list, '  Dust   Line ', l)).toBe(true);
  l.weapons.ra1 = null;
  expect(list[0]!.name).toBe('Dust Line');
  const used = fromPreset(list[0]!, { ...l, paint: 2 }, false);
  expect(used).toEqual({ ...playerLoadout('kondor'), paint: 2 });
  used.weapons.ra1 = null;
  expect(list[0]!.loadout.weapons.ra1).toBe('pulse');
});

it('replaces the preset of the same name, and only that of the same mech', () => {
  const list: Preset[] = [];
  storePreset(list, 'Sniper', defaultLoadout('kondor'));
  storePreset(list, 'Sniper', defaultLoadout('kolos'));
  storePreset(list, 'SNIPER', playerLoadout('kondor'));
  expect(list.length).toBe(2);
  expect(presetNamed(list, 'kondor', 'sniper')!.loadout).toEqual(playerLoadout('kondor'));
});

it('has room for a few of each mech and proposes free names', () => {
  const list: Preset[] = [];
  for (let i = 0; i < MAX_PRESETS; i++) expect(storePreset(list, freeName(list, 'rys'), defaultLoadout('rys'))).toBe(true);
  expect(presetsOf(list, 'rys').map((p) => p.name)[1]).toBe('Lynx 2');
  expect(storePreset(list, 'One more', defaultLoadout('rys'))).toBe(false);
  expect(storePreset(list, 'Lynx 3', defaultLoadout('rys'))).toBe(true);
  expect(storePreset(list, 'Another mech', defaultLoadout('sakal'))).toBe(true);
  expect(storePreset(list, '   ', defaultLoadout('lelek'))).toBe(false);
});

it('leaves out what a pilot of the squad cannot use', () => {
  const list: Preset[] = [];
  storePreset(list, 'Quiet', { ...defaultLoadout('kondor'), tools: ['strike', 'smoke'], modules: ['radar', 'jammer'] });
  expect(fromPreset(list[0]!, defaultLoadout('kondor'), true)).toMatchObject({ tools: ['smoke'], modules: ['jammer'] });
});

it('survives saving, old saves and broken entries', () => {
  const s = newSave();
  storePreset(s.presets, 'x'.repeat(50), playerLoadout('kondor'));
  expect(parseSave(JSON.stringify(s))).toEqual(s);
  expect(s.presets[0]!.name.length).toBe(NAME_LENGTH);
  const { presets: _, ...old } = newSave();
  expect(parseSave(JSON.stringify(old)).presets).toEqual([]);
  const broken = { ...s, presets: [null, {}, { name: 'a' }, { name: 'b', loadout: { chassis: 'nothing' } }, { name: 'c', loadout: { ...playerLoadout('kondor'), weapons: { ra1: 'cannonH' } } }, ...s.presets] };
  expect(parseSave(JSON.stringify(broken))).toEqual(s);
});
