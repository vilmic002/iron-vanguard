import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import LINES from '../src/audio/radio.json';
import WAITING from './unrecorded.json';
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

  it('every radio message is recorded or waits for its recording', () => {
    const source = ['missions', 'battle', 'highwater', 'dustline', 'crucible', 'undertow', 'divided', 'deadair', 'longhaul', 'candles', 'lastlight', 'lance', 'proving', 'threshing'].map((f) => readFileSync(`src/sim/${f}.ts`, 'utf8')).join('');
    const said = [...source.matchAll(/(?:radio\(|say: |gives: |confirm\(b, |settle\(b, units, '\w+', |(?:move|push|attack): )'((?:[^'\\]|\\.)+)'/g)].map((m) => m[1]!.replace("\\'", "'"));
    // Lines chosen by a condition: `radio(x ? 'a' : 'b')` and `say: (b) => (x ? 'a' : 'b')`, also over several lines
    for (const l of source.split('\n')) {
      if (!/radio\(|once\(|say: |^\s+[?:] '/.test(l)) continue;
      const rest = l.replace(/(?:how|text): '(?:[^'\\]|\\.)*'/g, '');
      said.push(...[...rest.matchAll(/'((?:[^'\\]|\\.)+)'/g)].map((m) => m[1]!.replace(/\\'/g, "'")).filter((s) => !s.includes('{') && /^[A-Z].* .*[.!?]$/.test(s)));
    }
    expect(said.length).toBeGreaterThan(15);
    // unrecorded.json lists the lines that wait for the next run of scripts/voice.py; until then they are only shown.
    expect(said.filter((s) => !WAITING.includes(s) && !(s in LINES))).toEqual([]);
  });
});
