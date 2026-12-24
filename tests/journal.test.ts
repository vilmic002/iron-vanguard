import { expect, it } from 'vitest';
import { NO_INPUT } from '../src/sim/battle';
import { chapters, current, lasts } from '../src/sim/journal';
import { defaultLoadout } from '../src/sim/loadout';
import { MISSIONS, MISSION_IDS } from '../src/sim/missions';
import { openLog, pressLog } from '../src/ui/MissionLog';
import { missionBattle, run } from './helpers';

it('the mission log keeps every goal with what was said about it, and gives nothing away', () => {
  const b = missionBattle('dustline', defaultLoadout('kondor'), 1);
  run(b, NO_INPUT, 1);
  let list = chapters(b);
  const main = list.filter((c) => !c.bonus);
  expect(main.map((c) => c.state)).toEqual(['active', ...Array(8).fill('ahead')]);
  expect(main[0]!.said[0]!.text).toContain('listening post');
  expect(main[0]!.how).toContain('CODES');
  expect(main.slice(1).map((c) => c.title).join('')).toBe('');
  // The first goal is done: its order can still be read, and the order for the next one is not in it.
  b.site('codes').done = true;
  run(b, NO_INPUT, 6);
  list = chapters(b);
  expect(list[0]).toMatchObject({ state: 'done' });
  expect(list[0]!.to).toBeGreaterThan(0);
  expect(current(list)).toBe(1);
  expect(list[1]!.said.map((e) => e.text).join()).toContain('Five outposts');
  expect(list[0]!.said.map((e) => e.text).join()).not.toContain('Five outposts');
  expect(list[0]!.said.some((e) => e.from === 'note')).toBe(true);
});

it('the D-pad moves in the log and stops at both ends, the shoulder buttons change what is shown', () => {
  const b = missionBattle('dustline', defaultLoadout('kondor'), 1);
  run(b, NO_INPUT, 1);
  const v = openLog();
  expect(pressLog(v, b, 'up', false)).toBe(false);
  for (let i = 0; i < 40; i++) pressLog(v, b, 'down', false);
  expect(v.goal).toBe(chapters(b).length - 1);
  expect(pressLog(v, b, null, true)).toBe(true);
  expect(v.tab).toBe('radio');
  for (let i = 0; i < 40; i++) pressLog(v, b, 'up', false);
  expect(v.back).toBe(b.journal.length - 1);
});

it('a long message stays longer', () => {
  expect(lasts('Go.')).toBe(6.5);
  expect(lasts('x'.repeat(400))).toBe(16);
});

it('every goal of the long missions says in a few words what to do', () => {
  for (const id of ['dustline', 'crucible', 'highwater', 'undertow', 'divided'] as const) {
    const b = missionBattle(id, defaultLoadout('kondor'), 1);
    expect(b.objectives.find((o) => o.step === 1)?.how, id).toBeTruthy();
  }
  for (const id of MISSION_IDS) expect(MISSIONS[id].goals.length).toBeGreaterThan(0);
});
