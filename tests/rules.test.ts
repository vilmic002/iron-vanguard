import { WEAPONS } from '../src/sim/weapons';
import { describe, expect, it } from 'vitest';
import { applyDeadzone, isDown } from '../src/input/gamepad';
import { Arena } from '../src/sim/arena';
import { Battle, NO_INPUT, type PlayerInput } from '../src/sim/battle';
import { cameraPose, type CameraMode } from '../src/sim/camera';
import { buy, newSave, parseSave, settle } from '../src/sim/campaign';
import { CHASSIS, CHASSIS_IDS } from '../src/sim/chassis';
import { defaultLoadout, fits, freeTons, mechStats, problems, weaponsFor, type Loadout } from '../src/sim/loadout';
import { MISSIONS } from '../src/sim/missions';
import { createMech, NO_CONTROLS, type MechControls } from '../src/sim/mech';
import { Terrain } from '../src/sim/terrain';
import { alive, condition, sectionAlive, type Unit } from '../src/sim/unit';
import { direction } from '../src/sim/vec';
import { FrameStats } from '../src/ui/FrameStats';
import { DT, idle, run } from './helpers';

const flat = () => new Arena(new Terrain('city', 1, [{ x: 0, z: 0, radius: 400, level: 4 }]));
const control = (c: Partial<MechControls>): PlayerInput => ({ ...NO_INPUT, controls: { ...NO_CONTROLS, ...c } });
const trigger = (group: number): PlayerInput => ({ ...NO_INPUT, fire: [1, 2, 3, 4].map((g) => g === group) as unknown as PlayerInput['fire'] });
const battle = (loadout: Loadout, arena = flat()) =>
  new Battle({ arena, loadout, start: { x: 0, z: 200 }, heading: 0, script: idle, enemyPower: 0.5, seed: 1 });

function only(chassis: Loadout['chassis'], slot: string, weapon: Loadout['weapons'][string]): Loadout {
  const l = defaultLoadout(chassis);
  for (const k of Object.keys(l.weapons)) l.weapons[k] = null;
  l.weapons[slot] = weapon;
  l.sets = [{ 1: slot, 2: null, 3: null, 4: null }, { 1: slot, 2: null, 3: null, 4: null }];
  return l;
}

/** A passive enemy with the reticle resting on it. */
function duel(l: Loadout, mode: CameraMode = 'cockpit', distance = 80): { b: Battle; enemy: Unit } {
  const b = battle(l);
  b.cameraMode = mode;
  const enemy = b.addMech(1, defaultLoadout('kolos'), { x: 0, z: -300 });
  enemy.shutdown = true;
  enemy.heat = 1e9;
  const pose = cameraPose(b.player.mech, b.player.chassis, mode, b.arena);
  const d = direction(pose.yaw, 0);
  Object.assign(enemy.mech, createMech(b.arena, pose.x + d.x * distance, pose.z + d.z * distance));
  for (let i = 0; i < 200 && b.aimed !== enemy; i++) b.step(control({ torsoPitch: -0.2 }), DT);
  expect(b.aimed).toBe(enemy);
  return { b, enemy };
}

describe('gamepad', () => {
  it('ignores drift, reaches full output, stays in the unit circle', () => {
    expect(applyDeadzone(0.1, -0.08)).toEqual([0, 0]);
    expect(applyDeadzone(NaN, 0)).toEqual([0, 0]);
    expect(applyDeadzone(0, -1)[1]).toBe(-1);
    expect(Math.hypot(...applyDeadzone(1, 1))).toBeCloseTo(1);
  });
  it('treats a half-pulled trigger as pressed and a missing button as released', () => {
    const pad = { axes: [], buttons: [{ pressed: false, value: 0.5 }] };
    expect([isDown(pad, 0), isDown(pad, 9)]).toEqual([true, false]);
  });
});

describe('loadouts', () => {
  it.each(CHASSIS_IDS)('%s leaves the factory ready for battle', (id) => {
    const l = defaultLoadout(id);
    expect(problems(l)).toEqual([]);
    expect(freeTons(l)).toBeGreaterThanOrEqual(0);
    expect(freeTons(l)).toBeLessThan(3);
    for (const h of CHASSIS[id].hardpoints) expect(weaponsFor(h).length).toBeGreaterThan(0);
  });
  it('rejects overweight, unarmed and mismatched mechs', () => {
    const l = defaultLoadout('rys');
    l.sinks = 15;
    expect(problems(l)[0]).toContain('Overweight');
    expect(problems(only('rys', 'ra1', null))).toContain('No weapons');
    expect(fits(CHASSIS.rys.hardpoints[0]!, 'gauss')).toBe(false);
  });
  it('trades engine weight for speed', () => {
    const slow = { ...defaultLoadout('sakal'), engine: 0 };
    const fast = { ...defaultLoadout('sakal'), engine: 4 };
    expect(mechStats(fast).speed).toBeGreaterThan(mechStats(slow).speed * 1.3);
    expect(freeTons(fast)).toBeLessThan(freeTons(slow));
  });
});

describe('movement', () => {
  it('reaches the speed of its class with inertia', () => {
    const b = battle(defaultLoadout('sakal'));
    run(b, control({ throttle: 1 }), 0.5);
    expect(b.player.mech.speed).toBeLessThan(10);
    run(b, control({ throttle: 1 }), 3);
    expect(b.player.mech.speed * 3.6).toBeCloseTo(90, 0);
  });
  it('turns the torso independently and re-centres it', () => {
    const b = battle(defaultLoadout('rys'));
    run(b, control({ torsoYaw: 1 }), 2);
    expect(b.player.mech.heading).toBeCloseTo(0);
    expect(b.player.mech.torsoYaw).toBeCloseTo(-CHASSIS.rys.yawLimit);
    run(b, control({ centerTorso: true }), 2);
    expect(b.player.mech.torsoYaw).toBe(0);
  });
  it('jumps onto a roof, stands there, and falls when the building collapses', () => {
    const arena = new Arena(flat().terrain, [{ kind: 'blockB', x: 0, z: 160 }]);
    const b = battle(defaultLoadout('rys'), arena);
    run(b, control({ jets: true }), 1.9);
    expect(b.player.mech.y).toBeGreaterThan(arena.buildings[0]!.y + 8);
    b.player.mech.z = 160;
    run(b, control({}), 4);
    expect(b.player.mech.airborne).toBe(false);
    const roof = arena.buildings[0]!.y + arena.buildings[0]!.h;
    expect(b.player.mech.y).toBeCloseTo(roof);
    b.damageBuilding(arena.buildings[0]!, 1e4);
    run(b, control({}), 4);
    expect(b.player.mech.y).toBeCloseTo(arena.terrain.height(b.player.mech.x, b.player.mech.z), 1);
  });
  it('runs out of jet fuel, lands and refuels', () => {
    const b = battle(defaultLoadout('sakal'));
    run(b, control({ jets: true }), 6);
    expect(b.player.mech.fuel).toBeLessThan(0.3);
    run(b, control({}), 12);
    expect(b.player.mech.airborne).toBe(false);
    expect(b.player.mech.fuel).toBe(1);
  });
  it('cannot walk through a building', () => {
    const arena = new Arena(new Terrain('city', 1), [{ kind: 'towerA', x: 0, z: -60 }]);
    const b = battle(defaultLoadout('sakal'), arena);
    run(b, control({ throttle: 1 }), 6);
    expect(b.player.mech.z).toBeGreaterThan(-60 + 13);
  });
});

describe('combat', () => {
  for (const mode of ['cockpit', 'chase'] as const) {
    for (const [chassis, slot, id] of [['kolos', 'la1', 'laserL'], ['kolos', 'ra1', 'cannonH'], ['kondor', 'la1', 'plasma']] as const) {
      it(`${id} hits what the reticle marks in ${mode} view`, () => {
        const { b, enemy } = duel(only(chassis, slot, id), mode);
        b.step(trigger(1), DT);
        run(b, NO_INPUT, 1);
        expect(b.record.hits[id]).toBe(1);
        expect(condition(enemy)).toBeLessThan(1);
      });
    }
  }
  it('guided missiles home in after a lock, and a jammer slows the lock', () => {
    const { b, enemy } = duel(only('sakal', 'lt1', 'guided10'), 'cockpit', 200);
    b.selectTarget();
    run(b, NO_INPUT, 1.7);
    expect(b.player.lock).toBe(1);
    Object.assign(enemy.mech, createMech(b.arena, enemy.mech.x + 18, enemy.mech.z));
    b.step(trigger(1), DT);
    run(b, NO_INPUT, 4);
    expect(b.record.hits.guided10).toBeGreaterThanOrEqual(8);
    enemy.modules = ['jammer'];
    b.player.lock = 0;
    run(b, NO_INPUT, 1.7);
    expect(b.player.lock).toBeLessThan(1);
  });
  it('the interceptor thins out missiles', () => {
    const { b, enemy } = duel(only('sakal', 'lt1', 'guided10'), 'cockpit', 200);
    enemy.modules = ['interceptor'];
    b.selectTarget();
    run(b, NO_INPUT, 1.7);
    b.step(trigger(1), DT);
    run(b, NO_INPUT, 4);
    expect(b.record.hits.guided10 ?? 0).toBeLessThan(8);
  });
  it('enemy buildings count as hits, others do not, and the end of the mech is explained', () => {
    const { b, enemy } = duel(only('kolos', 'la1', 'laserL'));
    const strike = (team: 0 | 1 | null) => (b as never as { impact(...a: unknown[]): void }).impact('laserL', WEAPONS.laserL, { x: 0, y: 5, z: 0 }, b.player, null, { team, dead: false, hp: 1e6 });
    strike(1);
    expect([b.record.hits.laserL, b.record.damage.laserL]).toEqual([1, 14]);
    strike(null);
    expect([b.record.hits.laserL, b.record.damage.laserL]).toEqual([1, 14]);
    (b as never as { impact(...a: unknown[]): void }).impact('cannonH', { ...WEAPONS.cannonH, damage: 1e4 }, { ...b.player.mech, y: b.player.mech.y + 7 }, enemy, b.player, null);
    for (const id of ['ll', 'rl', 'ct'] as const) (b as never as { damageUnit(...a: unknown[]): void }).damageUnit(b.player, id, 1e4, enemy, 'cannonH');
    expect(b.phase).toBe('lost');
    expect(b.record.fatal).toMatchObject({ by: 'Colossus', weapon: 'Heavy autocannon' });
  });
  it('losing a side of the torso takes the arm and its weapons', () => {
    const { b, enemy } = duel(only('kolos', 'la1', 'laserL'));
    enemy.shutdown = false;
    enemy.sections.rt!.armor = 0;
    enemy.sections.rt!.core = 0.1;
    // Hit the right side: the enemy faces us, so its right is on our left.
    const hit = () => (b as unknown as { damageUnit(u: Unit, s: string, d: number, by: Unit): void }).damageUnit(enemy, 'rt', 5, b.player);
    hit();
    expect(sectionAlive(enemy, 'ra')).toBe(false);
    expect(alive(enemy)).toBe(true);
  });
  it('overheats, shuts down, restarts; coolant prevents it', () => {
    const l = only('rys', 'ra1', 'pulse');
    Object.assign(l.weapons, { la1: 'pulse' });
    l.sets[0][2] = 'la1';
    l.sinks = 0;
    const b = battle(l);
    let t = 0;
    while (!b.player.shutdown && t < 60) {
      b.step({ ...NO_INPUT, fire: [true, true, false, false] }, DT);
      t += DT;
    }
    expect(t).toBeGreaterThan(8);
    expect(t).toBeLessThan(59);
    expect(run(b, NO_INPUT, 8).some((e) => e.type === 'restart')).toBe(true);
    b.player.heat = b.player.heatCap * 0.9;
    run(b, { ...NO_INPUT, flush: true }, 1);
    expect(b.player.heat).toBeLessThan(b.player.heatCap * 0.5);
    expect(b.player.coolant).toBeLessThan(0.75);
  });
});

describe('campaign', () => {
  it('sells chassis for credits, once', () => {
    const s = newSave();
    expect(buy(s, 'kolos')).toBe(false);
    s.credits = 20_000_000;
    expect(buy(s, 'kolos')).toBe(true);
    expect(buy(s, 'kolos')).toBe(false);
    expect(s.credits).toBe(20_000_000 - CHASSIS.kolos.price);
  });
  it('survives a damaged or outdated save', () => {
    expect(parseSave('{broken').credits).toBe(newSave().credits);
    expect(parseSave('{"version":1}').owned).toEqual(newSave().owned);
    const s = newSave();
    s.loadouts.rys.weapons.ra1 = 'gauss';
    expect(parseSave(JSON.stringify(s)).loadouts.rys).toEqual(defaultLoadout('rys'));
    const good = newSave();
    good.credits = 123;
    expect(parseSave(JSON.stringify(good))).toEqual(good);
  });
  it('pays for a win, never charges more than was earned', () => {
    const s = newSave();
    const b = battle(defaultLoadout('sakal'));
    b.phase = 'won';
    expect(settle(s, MISSIONS.canyon, b).total).toBe(MISSIONS.canyon.pay);
    b.phase = 'lost';
    for (const x of Object.values(b.player.sections)) x.armor = x.core = 0;
    expect(settle(s, MISSIONS.canyon, b).total).toBe(0);
  });
});

it('frame stats expose stutter', () => {
  const s = new FrameStats();
  for (let i = 0; i < 99; i++) s.add(10);
  s.add(100);
  expect(s.summary().fps).toBeCloseTo(100_000 / 1090);
  expect(s.summary().low).toBeCloseTo(10);
});
