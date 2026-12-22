import { expect, it } from 'vitest';
import { NO_INPUT } from '../src/sim/battle';
import { newSave, parseSave } from '../src/sim/campaign';
import { CHASSIS, CHASSIS_IDS } from '../src/sim/chassis';
import { GEAR_IDS, defaultLoadout, freeTons, problems } from '../src/sim/loadout';
import { supportsOf, toolState, toolsOf } from '../src/sim/tools';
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

it('saves from before the wheel keep their equipment and their weight', () => {
  const s = newSave();
  s.credits = 77;
  // The Jackal as it was, filled to the last half ton, with a device among its modules
  const l = s.loadouts.sakal;
  l.tools = ['strike', 'mines', 'emp'];
  l.modules = ['radar'];
  l.armor = 1;
  l.armor += freeTons(l);
  const old = JSON.parse(JSON.stringify(s));
  for (const o of Object.values(old.loadouts) as Record<string, unknown>[]) delete o.tools;
  old.loadouts.sakal.modules = ['radar', 'emp'];
  old.loadouts.lelek.modules = ['cloak'];
  const read = parseSave(JSON.stringify(old));
  expect(read).toEqual(s);
  expect(freeTons(read.loadouts.sakal)).toBe(0);
  expect(problems(read.loadouts.sakal)).toEqual([]);
  // Read again, nothing changes; tools that were taken out stay out.
  read.loadouts.sakal.tools = [];
  expect(parseSave(JSON.stringify(read))).toEqual(read);
});

it('taking the air strike out frees its weight and takes it off the wheel', () => {
  const l = defaultLoadout('sakal');
  const free = freeTons(l);
  l.tools = ['mines'];
  expect(freeTons(l)).toBe(free + 1);
  const b = missionBattle('range', l, 1);
  expect(supportsOf(b.player)).toEqual(['mines']);
});

it('never more than six on the wheel', () => {
  for (const id of CHASSIS_IDS) {
    const l = defaultLoadout(id);
    l.tools = GEAR_IDS.slice(0, CHASSIS[id].toolSlots);
    expect(toolsOf(missionBattle('range', l, 1).player).length).toBeLessThanOrEqual(6);
  }
});
