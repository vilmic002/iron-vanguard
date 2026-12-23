import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import LINES from '../src/audio/radio.json';
import { SLOVAK, setLanguage, t } from '../src/i18n';
import { parseSettings } from '../src/ui/settings';

describe('texts', () => {
  it('fills in values and falls back to English', () => {
    expect(t('Wave {0}. Armor partly repaired.', 3)).toBe('Wave 3. Armor partly repaired.');
    setLanguage('sk');
    expect(t('Wave {0}. Armor partly repaired.', 3)).toBe('Vlna 3. Pancier čiastočne opravený.');
    expect(t('something new')).toBe('something new');
    setLanguage('en');
  });

  it('Slovak is on hold: saved settings that chose it open in English', () => {
    expect(Object.keys(SLOVAK).length).toBeGreaterThan(100);
    expect(parseSettings('{"language":"sk","crt":true}')).toMatchObject({ language: 'en', crt: true });
  });

  it('every radio message is recorded', () => {
    const source = readFileSync('src/sim/missions.ts', 'utf8') + readFileSync('src/sim/battle.ts', 'utf8');
    const said = [...source.matchAll(/(?:radio\(|say: )'((?:[^'\\]|\\.)+)'/g)].map((m) => m[1]!.replace("\\'", "'"));
    expect(said.length).toBeGreaterThan(15);
    // New texts are English only, and these wait for the next run of scripts/voice.py.
    const waiting = [
      'You carry two sets of weapons, for close combat and for long range. Each has its own weapons on the buttons.',
      'Sneaking is only one of your tools. Hold the button, point at another one and let go. D-pad down uses it.',
    ];
    expect(said.filter((s) => !waiting.includes(s) && !(s in LINES))).toEqual([]);
  });
});
