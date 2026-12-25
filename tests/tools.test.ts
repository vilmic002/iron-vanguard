import { expect, it } from 'vitest';
import { NO_INPUT } from '../src/sim/battle';
import { DECOY } from '../src/sim/abilities';
import { signature } from '../src/sim/stealth';
import { cloaked } from '../src/sim/unit';
import { distance2d } from '../src/sim/vec';
import { newSave, parseSave } from '../src/sim/campaign';
import { CHASSIS, CHASSIS_IDS } from '../src/sim/chassis';
import { GEAR_IDS, defaultLoadout, freeTons, problems } from '../src/sim/loadout';
import { assign, slotsOf, supportsOf, toolState, toolsOf } from '../src/sim/tools';
import { field, texts } from './field';
import { missionBattle, run } from './helpers';

const battle = (id: 'lelek' | 'sakal' | 'kondor') => missionBattle('range', defaultLoadout(id), 1);

it('the wheel holds what the mech carries, and sneaking is chosen at first', () => {
  expect(toolsOf(battle('sakal').player)).toEqual(['sneak', 'lamp', 'hook', 'ammo', 'strike', 'mines']);
  expect(toolsOf(battle('kondor').player)).toEqual(['sneak', 'lamp', 'hook', 'ammo', 'strike', 'mines', 'shells']);
  expect(toolsOf(battle('lelek').player)).toEqual(['sneak', 'lamp', 'hook', 'strike', 'mines', 'cloak']);
  expect(battle('lelek').slots).toEqual({ down: 'sneak', y: 'cloak' });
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

it('never more than eight on the wheel', () => {
  for (const id of CHASSIS_IDS) {
    const l = defaultLoadout(id);
    l.tools = GEAR_IDS.slice(0, CHASSIS[id].toolSlots);
    expect(toolsOf(missionBattle('range', l, 1).player).length).toBeLessThanOrEqual(8);
  }
});

it('a decoy calls guards to its place and not to the player', () => {
  const l = defaultLoadout('lelek');
  l.tools = ['decoy'];
  const b = missionBattle('valley', l, 1);
  const guard = b.hostiles().find((u) => u.chassis.id === 'scout')!;
  const { mech } = b.player;
  // Behind the guard, far enough not to be seen; the decoy goes to the side.
  const back = guard.mech.heading;
  mech.x = guard.mech.x + Math.sin(back) * 110;
  mech.z = guard.mech.z + Math.cos(back) * 110;
  mech.y = b.arena.terrain.height(mech.x, mech.z);
  b.units = [b.player, guard];
  b.radars = [];
  b.infantry.squads = [];
  guard.ai!.patrol = null;
  guard.ai!.post = { x: guard.mech.x, z: guard.mech.z };
  b.player.aim = { x: mech.x + Math.cos(back) * 400, y: mech.y, z: mech.z - Math.sin(back) * 400 };
  b.activate('decoy');
  const { to } = b.decoys[0]!;
  expect(distance2d(to, mech)).toBeCloseTo(DECOY.range, 0);
  const far = distance2d(guard.mech, to);
  expect(far).toBeLessThan(DECOY.reach);
  const calls = run(b, NO_INPUT, 14).filter((e) => e.type === 'decoy').length;
  expect(calls).toBeGreaterThan(7);
  expect(distance2d(guard.mech, to)).toBeLessThan(far * 0.5);
  expect(guard.target).toBeNull();
  expect(b.alarms).toBe(0);
  run(b, NO_INPUT, 2);
  expect(b.decoys).toEqual([]);
  // Afterwards the guard goes back to its place.
  run(b, NO_INPUT, 60);
  expect(distance2d(guard.mech, guard.ai!.post!)).toBeLessThan(40);
});

it('the headlight shows the mech from farther away and ends the cloak', () => {
  const b = battle('lelek');
  const { player } = b;
  const dark = signature(player);
  b.activate('cloak');
  expect(cloaked(player)).toBe(true);
  b.toggleLamp();
  expect([player.lamp, cloaked(player)]).toEqual([true, false]);
  expect(signature(player)).toBeCloseTo(dark * 1.6);
  run(b, NO_INPUT, 1);
  b.activate('cloak');
  expect([player.lamp, cloaked(player)]).toEqual([false, true]);
});

it('a loadout with more tools than places loses only the last ones', () => {
  const s = newSave();
  s.loadouts.kondor.tools = ['strike', 'mines', 'emp', 'smoke'];
  s.loadouts.kondor.paint = 3;
  const { kondor } = parseSave(JSON.stringify(s)).loadouts;
  expect([kondor.tools, kondor.paint]).toEqual([['strike', 'mines', 'emp'], 3]);
});

it('a tool lies on one button only, and the cable has its own', () => {
  const b = battle('lelek');
  expect(assign(b.slots, 'strike', 'down')).toEqual({ down: 'strike', y: 'cloak' });
  // What was there changes places with it.
  expect(assign(b.slots, 'cloak', 'down')).toEqual({ down: 'cloak', y: 'sneak' });
  expect(assign(b.slots, 'sneak', 'y')).toEqual({ down: 'cloak', y: 'sneak' });
  expect(assign(b.slots, 'hook', 'down')).toBeNull();
  expect(assign(b.slots, 'shells', 'y')).toBeNull();
});

it('takes from a save only what the mech still carries', () => {
  const { player } = battle('sakal');
  expect(slotsOf(player, { down: 'mines', y: 'sneak' })).toEqual({ down: 'mines', y: 'sneak' });
  expect(slotsOf(player, { down: 'cloak', y: 'hook' })).toEqual(slotsOf(player));
  const same = slotsOf(player, { down: 'strike', y: 'strike' });
  expect(same.y).not.toBe(same.down);
});

it('a shock pulse says whom it has reached, and marks them until they run again', () => {
  const loadout = { ...defaultLoadout('lelek'), tools: ['emp' as const] };
  const b = field([], { loadout });
  const said = () => {
    b.slots.y = 'emp';
    b.activate('emp');
    return texts(run(b, NO_INPUT, 0.1)).filter((s) => s.startsWith('SHOCK PULSE'));
  };
  const u = b.addVehicle(1, 'tank', { x: 0, z: -60 });
  expect(said()).toEqual(['SHOCK PULSE: 1 SHUT DOWN']);
  expect([u.shutdown, u.shocked]).toEqual([true, true]);
  run(b, NO_INPUT, 30);
  expect([u.shutdown, u.shocked]).toEqual([false, false]);
});
