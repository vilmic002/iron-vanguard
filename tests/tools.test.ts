import { expect, it } from 'vitest';
import { NO_INPUT } from '../src/sim/battle';
import { defaultLoadout } from '../src/sim/loadout';
import { toolState, toolsOf } from '../src/sim/tools';
import { missionBattle, run } from './helpers';

const battle = (id: 'lelek' | 'sakal' | 'kondor') => missionBattle('range', defaultLoadout(id), 1);

it('the wheel holds what the mech carries, and sneaking is chosen at first', () => {
  expect(toolsOf(battle('sakal').player)).toEqual(['sneak', 'strike', 'mines']);
  expect(toolsOf(battle('kondor').player)).toEqual(['sneak', 'strike', 'mines', 'shells']);
  expect(toolsOf(battle('lelek').player)).toEqual(['sneak', 'strike', 'mines', 'cloak']);
  expect(battle('lelek').tool).toBe('sneak');
});

it('shows what is ready, working or recharging', () => {
  const b = battle('lelek');
  expect(toolState(b, 'sneak').state).toBe('ready');
  b.toggleSilent();
  expect(toolState(b, 'sneak').state).toBe('on');
  b.activate();
  run(b, NO_INPUT, 1);
  expect(toolState(b, 'cloak').state).toBe('on');
  expect(toolState(b, 'strike')).toEqual({ state: 'ready', level: 1, text: '2×' });
  for (let i = 0; i < 2; i++) b.callSupport('strike', { x: b.player.mech.x, z: b.player.mech.z - 200 }, 0);
  const waiting = toolState(b, 'mines');
  expect(waiting.state).toBe('waiting');
  expect(waiting.text).toMatch(/^\d+ s$/);
});
