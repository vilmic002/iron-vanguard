import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import LINES from '../src/audio/radio.json';
import { SLOVAK, setLanguage, t } from '../src/i18n';
import { CHASSIS, SECTION_NAMES, VEHICLES } from '../src/sim/chassis';
import { MODULES } from '../src/sim/loadout';
import { MISSIONS } from '../src/sim/missions';
import { WEAPONS } from '../src/sim/weapons';

describe('texts', () => {
  it('fills in values and falls back to English', () => {
    expect(t('Wave {0}. Armor partly repaired.', 3)).toBe('Wave 3. Armor partly repaired.');
    setLanguage('sk');
    expect(t('Wave {0}. Armor partly repaired.', 3)).toBe('Vlna 3. Pancier čiastočne opravený.');
    expect(t('something new')).toBe('something new');
    setLanguage('en');
  });

  it('everything with a name has a Slovak one', () => {
    const same = new Set(['Tank']);
    const names = [
      ...[...Object.values(CHASSIS), ...Object.values(VEHICLES)].flatMap((c) => [c.name, c.role]), ...Object.values(SECTION_NAMES),
      ...Object.values(MODULES).flatMap((m) => [m.name, m.text]), ...Object.values(WEAPONS).map((w) => w.name),
      ...Object.values(MISSIONS).flatMap((m) => [m.name, m.place, m.type, m.brief, ...m.goals]),
    ];
    expect(names.filter((n) => !same.has(n) && !(n in SLOVAK))).toEqual([]);
  });

  it('every radio message is recorded and translated', () => {
    const source = readFileSync('src/sim/missions.ts', 'utf8') + readFileSync('src/sim/battle.ts', 'utf8');
    const said = [...source.matchAll(/(?:radio\(|say: )'((?:[^'\\]|\\.)+)'/g)].map((m) => m[1]!.replace("\\'", "'"));
    expect(said.length).toBeGreaterThan(15);
    // New texts are English only, and these wait for the next run of scripts/voice.py.
    const waiting = [
      'You carry two sets of weapons, for close combat and for long range. Each has its own weapons on the buttons.',
      'Sneaking is only one of your tools. Hold the button, point at another one and let go. D-pad down uses it.',
    ];
    expect(said.filter((s) => !waiting.includes(s) && (!(s in LINES) || !(s in SLOVAK)))).toEqual([]);
  });
});
