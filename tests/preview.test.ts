import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { expect, test } from 'vitest';
import { CHASSIS_IDS } from '../src/sim/chassis';
import { newSave, ownAll, parseSave } from '../src/sim/campaign';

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

test('test versions have every mech; a new published game still starts with two', () => {
  const save = newSave();
  expect(save.owned).toHaveLength(2);
  ownAll(save);
  expect(parseSave(JSON.stringify(save)).owned).toEqual(CHASSIS_IDS);
  expect(newSave().owned).toHaveLength(2);
});
